import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { parseSuggestion, parseSupportQueue, parseSupportTicket, type SupportCommitPayload, type SupportView } from "@/lib/business-os/support/types";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations");
// Brain for the notes, servers for servers_org, web analytics for the physics project row, product accounts for the sender's account, then this migration.
const chain = [
  "20260929120000_identity_foundation.sql",
  "20260929150000_finance_core.sql",
  "20260929180000_project_pulls.sql",
  "20260929210000_reconciliation.sql",
  "20260929240000_documents_registry.sql",
  "20261108120000_files_folders.sql",
  "20261108130000_brain.sql",
  "20261108140000_bank.sql",
  "20261108150000_calendar.sql",
  "20261128120000_step_up.sql",
  "20261128130000_document_usage.sql",
  "20261128140000_agent_ops.sql",
  "20261202120000_servers.sql",
  "20261205120000_ask.sql",
  "20261209120000_tasks_v2.sql",
  "20261210130000_web_analytics.sql",
  "20261210140000_product_accounts.sql",
  "20261228120000_support.sql",
];

const OWNER = "00000000-0000-4000-8000-000000000001";
const READER = "00000000-0000-4000-8000-000000000003";
const OUTSIDER = "00000000-0000-4000-8000-000000000004";
const USER = "22222222-2222-4222-8222-222222222222";

let shared: Promise<PGlite> | null = null;
function database() {
  shared ??= (async () => {
    const db = new PGlite();
    await db.exec(`
      create schema if not exists auth;
      create table if not exists auth.users (id uuid primary key, email text);
      create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      do $$ begin
        if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
        if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
        if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
        if not exists (select 1 from pg_roles where rolname = 'authenticator') then create role authenticator; end if;
      end $$;
      create schema if not exists storage;
      create table if not exists storage.buckets (id text primary key, name text not null, public boolean not null default false, file_size_limit bigint, allowed_mime_types text[]);
      create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text not null, name text);
    `);
    for (const name of chain) {
      try {
        await db.exec(readFileSync(join(dir, name), "utf8"));
      } catch (error) {
        throw new Error(`${name}: ${(error as Error).message}`);
      }
    }
    await db.exec(`
      insert into auth.users (id, email) values ('${OWNER}', 'o@example.test'), ('${READER}', 'r@example.test'), ('${OUTSIDER}', 'x@example.test');
      insert into business_os.memberships (organization_id, user_id, role) select id, '${OWNER}', 'owner' from business_os.organizations where slug = 'simnetiq';
      insert into business_os.memberships (organization_id, user_id, role) select id, '${READER}', 'read_only' from business_os.organizations where slug = 'simnetiq';
    `);
    return db;
  })();
  return shared;
}

async function call<T>(db: PGlite, sql: string, params: unknown[] = []): Promise<T> {
  return Object.values((await db.query<Record<string, T>>(sql, params)).rows[0])[0];
}

const incoming = (n: number, at: string, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  number: n,
  created_at: at,
  user_id: null,
  email: `user${n}@example.test`,
  name: null,
  category: "account",
  message: `Message ${n}`,
  locale: "en",
  source: "web",
  page_url: "https://physics.it.com/en/support",
  app_version: null,
  os_version: null,
  device: null,
  plan: null,
  billing_provider: null,
  ...extra,
});
const commit = (db: PGlite, payload: Omit<SupportCommitPayload, "tickets"> & { tickets?: unknown[] }) => call<number>(db, `select business_os.support_commit($1::jsonb)`, [JSON.stringify(payload)]);
const queue = async (db: PGlite, actor: string, view: SupportView = "needs_reply", project: string | null = "physics") =>
  parseSupportQueue(await call(db, `select business_os.support_queue($1::uuid, $2, $3)`, [actor, project, view]));
const detail = async (db: PGlite, actor: string, id: string) => parseSupportTicket(await call(db, `select business_os.support_ticket($1::uuid, $2::uuid)`, [actor, id]))!;
const pending = (db: PGlite) => call<{ prepare: { id: string; messages: { id: string }[] }[]; notify: { id: string; preview: string }[] }>(db, `select business_os.support_pending(5)`);

const TICKETS = [
  incoming(1, "2026-12-27T10:00:00.123456+00:00", { email: "ada@example.test", name: "Ada", category: "billing", user_id: USER, plan: "pro", billing_provider: "apple", source: "ios", app_version: "1.4.0 (52)", message: "I was charged   twice.\nPlease help." }),
  incoming(2, "2026-12-28T09:00:00+00:00", { email: "Ada@Example.test", category: "something_new" }),
  incoming(3, "2026-12-28T11:00:00+00:00"),
];

test("a pull stores each ticket with its first message once, and moves the cursor", async () => {
  const db = await database();
  assert.equal(await commit(db, { project: "physics", ok: true, tickets: [...TICKETS, { id: "broken" }, incoming(9, "2026-12-28T11:30:00+00:00", { source: "android" })] }), 3);
  assert.equal(await commit(db, { project: "physics", ok: true, tickets: TICKETS }), 0);
  assert.equal(await call(db, `select count(*)::int from business_os.support_messages`), 3);
  assert.equal(await call(db, `select cursor from business_os.support_sources`), "2026-12-28T11:30:00+00:00");
  await assert.rejects(commit(db, { project: "nope", ok: true, tickets: [] }), /project_missing/);

  const view = await queue(db, READER);
  assert.deepEqual(view.tickets.map((ticket) => [ticket.number, ticket.category, ticket.status, ticket.unread, ticket.lastMessageDirection]), [
    [3, "account", "new", true, "in"],
    [2, "other", "new", true, "in"],
    [1, "billing", "new", true, "in"],
  ]);
  assert.equal(view.tickets[2].lastMessagePreview, "I was charged twice. Please help.");
  assert.equal(view.tickets[2].plan, "pro");
  assert.deepEqual(view.counts.views, { needs_reply: 3, answered: 0, closed: 0, spam: 0, all: 3 });
  assert.equal(view.counts.unread, 3);
  assert.deepEqual(view.counts.byProject, { physics: { open: 3, unread: 3 } });
  assert.equal(view.sources[0].lastError, null);
});

test("a failed pull keeps what is stored and records why", async () => {
  const db = await database();
  assert.equal(await commit(db, { project: "physics", ok: false, error: "unauthorized" }), 0);
  const view = await queue(db, OWNER);
  assert.equal(view.sources[0].lastError, "unauthorized");
  assert.equal(view.tickets.length, 3);
  await commit(db, { project: "physics", ok: true, tickets: [] });
  assert.equal(await call(db, `select cursor from business_os.support_sources`), "2026-12-28T11:30:00+00:00");
});

test("the tick is handed tickets without a draft and tickets nobody was told about; each once", async () => {
  const db = await database();
  const first = await pending(db);
  assert.equal(first.prepare.length, 3);
  assert.equal(first.notify.length, 3);
  assert.equal(first.notify[0].preview, "I was charged twice. Please help.");
  const ticket = first.prepare[0];

  const saved = parseSuggestion(
    await call(db, `select business_os.support_suggestion_save($1::jsonb)`, [
      JSON.stringify({
        ticket_id: ticket.id,
        based_on_message_id: ticket.messages[0].id,
        status: "ready",
        brief: { language: "English", summary: "Charged twice.", english: "", category: "billing", urgency: "high" },
        draft: "Hello,\n\nWe are looking into it.\n\nPhysics.explained",
        citations: ["Charged but still free"],
        missing_facts: ["Whether the second charge settled"],
        needs_review: true,
        model: "stub-model",
        error: null,
      }),
    ]),
  )!;
  assert.equal(saved.status, "ready");
  assert.equal(saved.brief?.urgency, "high");
  assert.deepEqual(saved.citations, ["Charged but still free"]);
  await call(db, `select business_os.support_mark_notified($1::uuid[])`, [[ticket.id]]);

  const second = await pending(db);
  assert.equal(second.prepare.length, 2);
  assert.equal(second.notify.length, 2);
  // A failed attempt is not repeated by the tick either.
  await call(db, `select business_os.support_suggestion_save($1::jsonb)`, [JSON.stringify({ ticket_id: second.prepare[0].id, based_on_message_id: second.prepare[0].messages[0].id, status: "failed", error: "ai_unavailable", model: "stub-model" })]);
  assert.equal((await pending(db)).prepare.length, 1);
  await assert.rejects(call(db, `select business_os.support_suggestion_save($1::jsonb)`, [JSON.stringify({ ticket_id: ticket.id, status: "sent" })]), /support_suggestion_invalid/);
});

test("a ticket opens with its thread, draft, the sender's other tickets and account; opening marks it seen", async () => {
  const db = await database();
  await db.exec(`
    insert into business_os.account_sources (project_id, organization_id) select p.id, p.organization_id from business_os.projects p where p.slug = 'physics' on conflict do nothing;
    insert into business_os.product_accounts (project_id, organization_id, external_id, email, provider, plan, status, billing_provider)
    select p.id, p.organization_id, '${USER}', 'ada@example.test', 'apple', 'pro', 'active', 'apple' from business_os.projects p where p.slug = 'physics';
  `);
  const id = (await queue(db, OWNER)).tickets.find((ticket) => ticket.number === 1)!.id;
  const before = await detail(db, READER, id);
  assert.equal(before.ticket.status, "new");
  assert.equal(before.ticket.accountId, USER);
  assert.deepEqual(before.ticket.context, { pageUrl: "https://physics.it.com/en/support", appVersion: "1.4.0 (52)", osVersion: null, device: null, plan: "pro", billingProvider: "apple" });
  assert.deepEqual(before.messages.map((message) => [message.direction, message.body]), [["in", "I was charged   twice.\nPlease help."]]);
  assert.equal(before.suggestion?.draft, "Hello,\n\nWe are looking into it.\n\nPhysics.explained");
  assert.deepEqual(before.others.map((other) => other.number), [2]);
  assert.deepEqual([before.account?.id, before.account?.plan], [USER, "pro"]);

  await assert.rejects(call(db, `select business_os.support_seen($1::uuid, $2::uuid)`, [READER, id]), /forbidden/);
  await call(db, `select business_os.support_seen($1::uuid, $2::uuid)`, [OWNER, id]);
  const after = await detail(db, OWNER, id);
  assert.equal(after.ticket.status, "open");
  assert.ok(after.ticket.seenAt);
  const view = await queue(db, OWNER);
  assert.equal(view.counts.unread, 2);
  assert.equal(view.tickets.find((ticket) => ticket.id === id)?.unread, false);
  await assert.rejects(call(db, `select business_os.support_ticket($1::uuid, $2::uuid)`, [OUTSIDER, id]), /forbidden|membership_missing/);
  await assert.rejects(call(db, `select business_os.support_ticket($1::uuid, gen_random_uuid())`, [OWNER]), /support_ticket_missing/);
});

test("a note stays inside; a refused reply changes nothing; a sent reply answers the ticket and uses up the draft", async () => {
  const db = await database();
  const id = (await queue(db, OWNER)).tickets.find((ticket) => ticket.number === 1)!.id;
  const suggestion = (await detail(db, OWNER, id)).suggestion!;
  const reply = (actor: string, body: string, delivery: string, suggestionId: string | null = null) =>
    call<{ delivery: string }>(db, `select business_os.support_reply_record($1::uuid, $2::uuid, $3, $4, $5, $6::uuid)`, [actor, id, body, "<px-000001.x@simnetiq.com>", delivery, suggestionId]);

  await call(db, `select business_os.support_note_add($1::uuid, $2::uuid, $3)`, [OWNER, id, "  Checked Revolut: one charge only.  "]);
  await assert.rejects(call(db, `select business_os.support_note_add($1::uuid, $2::uuid, $3)`, [READER, id, "x"]), /forbidden/);
  await assert.rejects(call(db, `select business_os.support_note_add($1::uuid, $2::uuid, '  ')`, [OWNER, id]), /support_body_invalid/);
  await assert.rejects(reply(READER, "Hello", "sent"), /forbidden/);
  await assert.rejects(reply(OWNER, "Hello", "maybe"), /support_delivery_invalid/);

  assert.equal((await reply(OWNER, "Hello, first try.", "failed", suggestion.id)).delivery, "failed");
  let now = await detail(db, OWNER, id);
  assert.equal(now.ticket.status, "open");
  assert.equal(now.suggestion?.id, suggestion.id);
  assert.equal((await queue(db, OWNER)).tickets.find((ticket) => ticket.id === id)?.lastMessageDirection, "in");

  await reply(OWNER, "Hello,\n\nOnly one charge went through.\n\nPhysics.explained", "sent", suggestion.id);
  now = await detail(db, OWNER, id);
  assert.equal(now.ticket.status, "answered");
  assert.equal(now.suggestion, null);
  assert.deepEqual(now.messages.map((message) => [message.direction, message.delivery]), [["in", null], ["note", null], ["out", "failed"], ["out", "sent"]]);
  assert.equal(now.messages[1].body, "Checked Revolut: one charge only.");
  assert.equal(await call(db, `select status from business_os.support_suggestions where id = $1`, [suggestion.id]), "sent");

  const answered = await queue(db, OWNER, "answered");
  assert.deepEqual(answered.tickets.map((ticket) => [ticket.number, ticket.lastMessageDirection, ticket.lastMessagePreview]), [[1, "out", "Hello, Only one charge went through. Physics.explained"]]);
  assert.equal((await pending(db)).prepare.some((ticket) => ticket.id === id), false);
  const audit = await call<number>(db, `select count(*)::int from business_os.identity_events where action in ('add_support_note', 'send_support_reply')`);
  assert.equal(audit, 3);
});

test("queue views follow the status a writer sets; spam is not announced", async () => {
  const db = await database();
  const all = await queue(db, OWNER, "all");
  const second = all.tickets.find((ticket) => ticket.number === 2)!.id;
  const third = all.tickets.find((ticket) => ticket.number === 3)!.id;
  const set = (actor: string, id: string, status: string) => call(db, `select business_os.support_status_save($1::uuid, $2::uuid, $3)`, [actor, id, status]);
  await set(OWNER, second, "spam");
  await set(OWNER, third, "closed");
  await assert.rejects(set(READER, third, "open"), /forbidden/);
  await assert.rejects(set(OWNER, third, "new"), /support_status_invalid/);

  const numbers = async (view: SupportView) => (await queue(db, OWNER, view)).tickets.map((ticket) => ticket.number);
  assert.deepEqual(await numbers("needs_reply"), []);
  assert.deepEqual(await numbers("answered"), [1]);
  assert.deepEqual(await numbers("closed"), [3]);
  assert.deepEqual(await numbers("spam"), [2]);
  assert.deepEqual((await numbers("all")).sort(), [1, 2, 3]);
  const counts = (await queue(db, OWNER)).counts;
  assert.deepEqual(counts.views, { needs_reply: 0, answered: 1, closed: 1, spam: 1, all: 3 });
  assert.equal(counts.unread, 0);
  assert.deepEqual((await pending(db)).notify.map((ticket) => ticket.id), [third]);

  await set(OWNER, third, "open");
  assert.deepEqual(await numbers("needs_reply"), [3]);
  assert.deepEqual((await queue(db, OWNER, "needs_reply", "doppler")).tickets, []);
  await assert.rejects(call(db, `select business_os.support_queue($1::uuid, null, 'mine')`, [OWNER]), /support_view_invalid/);
  await assert.rejects(call(db, `select business_os.support_queue($1::uuid)`, [OUTSIDER]), /forbidden|membership_missing/);
  assert.equal(await call<number>(db, `select count(*)::int from business_os.identity_events where action = 'update_support_ticket'`), 3);
});

test("the knowledge base function returns the folder and what is below it, newest first", async () => {
  const db = await database();
  const save = (title: string, folder: string) => call(db, `select business_os.save_note($1::uuid, $2::jsonb)`, [OWNER, JSON.stringify({ title, folder, body_md: `Body of ${title}`, tags: [], links: [] })]);
  await save("Plans", "Support/Physics");
  await save("Thanks", "Support/Physics/Saved replies");
  await save("Deploy", "Projects/Physics");
  await save("Lookalike", "Support/PhysicsOld");
  const notes = await call<{ title: string; folder: string; body: string }[]>(db, `select business_os.support_kb('Support/Physics')`);
  assert.deepEqual(notes.map((note) => note.title).sort(), ["Plans", "Thanks"]);
  assert.equal(notes.find((note) => note.title === "Thanks")?.folder, "Support/Physics/Saved replies");
  assert.deepEqual(await call(db, `select business_os.support_kb('')`), []);
});
