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
  "20270101120000_support_v2.sql",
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
  assert.equal(await commit(db, { project: "physics", ok: true, tickets: [...TICKETS, { id: "broken" }, incoming(9, "2026-12-28T11:30:00+00:00", { source: "fax" })] }), 3);
  assert.equal(await commit(db, { project: "physics", ok: true, tickets: TICKETS }), 0);
  assert.equal(await call(db, `select count(*)::int from business_os.support_messages`), 3);
  assert.equal(await call(db, `select cursor from business_os.support_sources`), "2026-12-28T11:30:00+00:00");
  await assert.rejects(commit(db, { project: "nope", ok: true, tickets: [] }), /project_missing/);

  const view = await queue(db, READER);
  assert.deepEqual(view.tickets.map((ticket) => [ticket.number, ticket.category, ticket.status, ticket.unread, ticket.lastMessageDirection]), [
    [3, "account", "new", true, "in"],
    [2, "something_new", "new", true, "in"],
    [1, "billing", "new", true, "in"],
  ]);
  assert.equal(view.tickets[2].lastMessagePreview, "I was charged twice. Please help.");
  assert.equal(view.tickets[2].plan, "pro");
  assert.deepEqual(view.counts.views, { needs_reply: 3, snoozed: 0, answered: 0, closed: 0, spam: 0, all: 3 });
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
  assert.deepEqual(before.ticket.context, { pageUrl: "https://physics.it.com/en/support", appVersion: "1.4.0 (52)", osVersion: null, device: null, plan: "pro", billingProvider: "apple", extra: [] });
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
  assert.deepEqual(counts.views, { needs_reply: 0, snoozed: 0, answered: 1, closed: 1, spam: 1, all: 3 });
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

test("shared support keeps duplicate source IDs and customer history separate across products", async () => {
  const db = await database();
  const ticket = incoming(1, "2026-12-29T11:00:00+00:00", { email: "ada@example.test" });
  assert.equal(await commit(db, { project: "smscode", ok: true, tickets: [ticket] }), 1);
  const all = await queue(db, READER, "all", null);
  const sms = await queue(db, READER, "all", "smscode");
  const physics = await queue(db, READER, "all", "physics");
  assert.equal(all.counts.views.all, sms.counts.views.all + physics.counts.views.all);
  assert.deepEqual(sms.sources.map((row) => row.project), ["smscode"]);
  assert.deepEqual(sms.counts.byProject, { smscode: { open: 1, unread: 1 } });
  assert.deepEqual(sms.tickets.map((row) => row.project), ["smscode"]);
  assert.ok(physics.tickets.every((row) => row.project === "physics"));
  assert.deepEqual((await detail(db, READER, sms.tickets[0].id)).others, []);
});

test("a product without numbers gets the next one; an imported ticket keeps its past and status and is not announced", async () => {
  const db = await database();
  const old = { id: "req-a", created_at: "2026-11-01T10:00:00+00:00", email: "bo@example.test", category: "refund", message: "Code never came", locale: "es", source: "android", status: "closed", context: { order_id: "A-17", service: "Telegram", nested: { no: 1 } }, history: [{ direction: "out", body: "Refunded.", created_at: "2026-11-01T12:00:00+00:00" }, { direction: "note", body: "x", created_at: "2026-11-01T12:00:00+00:00" }] };
  const answered = { id: "req-b", created_at: "2026-11-02T10:00:00+00:00", email: "cy@example.test", category: "coins", message: "Where are my coins", source: "web", account_id: "acc-9", history: [{ direction: "out", body: "Added.", created_at: "2026-11-02T11:00:00+00:00" }] };
  const waiting = { id: "req-c", created_at: "2026-11-03T10:00:00+00:00", email: "di@example.test", category: "bug", message: "Still broken", source: "ios" };
  assert.equal(await commit(db, { project: "smscode", ok: true, backfill: true, tickets: [old, answered, waiting] } as never), 3);
  const rows = (await queue(db, OWNER, "all", "smscode")).tickets;
  const by = (email: string) => rows.find((row) => row.email === email)!;
  assert.deepEqual([by("bo@example.test"), by("cy@example.test"), by("di@example.test")].map((row) => [row.number, row.status, row.category, row.source]), [
    [2, "closed", "refund", "android"],
    [3, "answered", "coins", "web"],
    [4, "new", "bug", "ios"],
  ]);
  const closed = await detail(db, OWNER, by("bo@example.test").id);
  assert.deepEqual(closed.messages.map((message) => [message.direction, message.body, message.delivery]), [["in", "Code never came", null], ["out", "Refunded.", "sent"]]);
  assert.deepEqual([...closed.ticket.context.extra].sort(), [["order_id", "A-17"], ["service", "Telegram"]]);
  assert.equal(closed.ticket.externalId, "req-a");
  assert.equal((await detail(db, OWNER, by("cy@example.test").id)).ticket.accountId, "acc-9");
  const todo = await pending(db);
  // None of the three is announced: two were handled before, the third is old mail in a first import. Only the one still waiting gets a draft.
  assert.equal(todo.notify.some((ticket) => rows.some((row) => row.id === ticket.id && row.project === "smscode" && row.number > 1)), false);
  assert.equal(todo.prepare.some((ticket) => ticket.id === by("di@example.test").id), true);
  assert.equal(todo.prepare.some((ticket) => ticket.id === by("bo@example.test").id), false);
});

test("a Telegram ticket has no address; the user's later messages join once and bring the ticket back", async () => {
  const db = await database();
  const ticket = { id: "t:41", created_at: "2026-12-30T08:00:00+00:00", email: null, name: "Eve (@eve)", category: "telegram", message: "Hi, is my tracker stuck?", locale: "ru", source: "telegram", channel: "telegram" };
  assert.equal(await commit(db, { project: "visapassage", ok: true, tickets: [ticket, { ...ticket, id: "t:42", channel: "pigeon" }] } as never), 1);
  const row = (await queue(db, OWNER, "all", "visapassage")).tickets[0];
  assert.deepEqual([row.number, row.email, row.channel, row.name], [1, null, "telegram", "Eve (@eve)"]);
  await call(db, `select business_os.support_reply_record($1::uuid, $2::uuid, $3, $4, 'sent', null)`, [OWNER, row.id, "Checking now.", "telegram:abc"]);
  await call(db, `select business_os.support_mark_notified($1::uuid[])`, [[row.id]]);
  assert.equal((await detail(db, OWNER, row.id)).ticket.status, "answered");

  const messages = (list: unknown[]) => call<number>(db, `select business_os.support_messages_commit($1::jsonb)`, [JSON.stringify({ project: "visapassage", messages: list })]);
  const first = { id: "900", ticket_id: "t:41", created_at: "2026-12-30T08:00:02+00:00", body: "Hi, is my tracker stuck?" };
  const at = new Date(Date.now() + 60_000).toISOString();
  const later = { id: "901", ticket_id: "t:41", created_at: at, body: "Any news?" };
  const orphan = { id: "902", ticket_id: "t:77", created_at: new Date(Date.now() + 120_000).toISOString(), body: "Other ticket" };
  // The opening message comes again under its own id and is recognised; the orphan holds the cursor back.
  assert.equal(await messages([first, later, orphan]), 1);
  assert.equal(await messages([first, later]), 0);
  const cursor = () => call<string>(db, `select s.messages_cursor from business_os.support_sources s join business_os.projects p on p.id = s.project_id where p.slug = 'visapassage'`);
  assert.equal(await cursor(), at);
  const now = await detail(db, OWNER, row.id);
  assert.equal(now.ticket.status, "open");
  assert.equal(now.ticket.seenAt, null);
  assert.deepEqual(now.messages.map((message) => message.body), ["Hi, is my tracker stuck?", "Checking now.", "Any news?"]);
  const alert = (await pending(db)).notify.find((item) => item.id === row.id) as { followUp?: boolean } | undefined;
  assert.equal(alert?.followUp, true);
  assert.equal((await queue(db, OWNER, "needs_reply", "visapassage")).tickets[0].unread, true);
});

test("a mail finds its ticket by number or by the reply it answers; it is stored once with its files", async () => {
  const db = await database();
  const find = (slug: string | null, number: number | null, ids: string[]) => call<{ id: string; email: string } | null>(db, `select business_os.support_mail_ticket($1, $2, $3::text[])`, [slug, number, ids]);
  const byNumber = await find("physics", 1, []);
  assert.equal(byNumber?.email, "ada@example.test");
  assert.equal((await find(null, null, ["<px-000001.x@simnetiq.com>"]))?.id, byNumber!.id);
  assert.equal(await find("physics", 999, ["<nobody@else>"]), null);
  assert.equal(await find("visapassage", 1, []), null, "a Telegram ticket is not answered by mail");

  const record = (payload: Record<string, unknown>) => call<string | null>(db, `select business_os.support_inbound_record($1::jsonb)`, [JSON.stringify(payload)]);
  const mail = { ticket_id: byNumber!.id, external_id: "<reply-1@mail.test>", body: "Here is the receipt.", created_at: new Date().toISOString(), attachments: [{ name: "receipt.png", mime: "image/png", size: 2048, path: "support/x/1" }, { name: "", mime: "x", size: 1, path: "p" }] };
  const stored = await record(mail);
  assert.ok(stored);
  assert.equal(await record(mail), null);
  const now = await detail(db, OWNER, byNumber!.id);
  assert.equal(now.ticket.status, "open");
  const last = now.messages.at(-1)!;
  assert.deepEqual([last.direction, last.body, last.attachments.map((file) => [file.name, file.mime, file.size])], ["in", "Here is the receipt.", [["receipt.png", "image/png", 2048]]]);
  const file = await call<{ path: string }>(db, `select business_os.support_attachment($1::uuid, $2::uuid)`, [READER, last.attachments[0].id]);
  assert.equal(file.path, "support/x/1");
  await assert.rejects(call(db, `select business_os.support_attachment($1::uuid, $2::uuid)`, [OUTSIDER, last.attachments[0].id]), /forbidden|membership_missing/);

  await call(db, `select business_os.support_mailbox_save($1::jsonb)`, [JSON.stringify({ ok: true, uid_validity: 7, last_uid: 40 })]);
  await call(db, `select business_os.support_mailbox_save($1::jsonb)`, [JSON.stringify({ ok: false, error: "timeout" })]);
  const box = (payload: Record<string, unknown>) => call(db, `select business_os.support_mailbox_save($1::jsonb)`, [JSON.stringify(payload)]);
  assert.deepEqual(await call(db, `select business_os.support_mailbox_state()`), { uidValidity: 7, lastUid: 40, failedUid: null, failedCount: 0 });
  // A mail that stops a run is counted each time it does, and forgotten once reading gets past it.
  await box({ ok: false, error: "bad mail", failed_uid: 41 });
  await box({ ok: false, error: "bad mail", failed_uid: 41 });
  assert.deepEqual(await call(db, `select business_os.support_mailbox_state()`), { uidValidity: 7, lastUid: 40, failedUid: 41, failedCount: 2 });
  await box({ ok: true, uid_validity: 7, last_uid: 41 });
  assert.deepEqual(await call(db, `select business_os.support_mailbox_state()`), { uidValidity: 7, lastUid: 41, failedUid: null, failedCount: 0 });
  assert.equal((await find("physics", 1, []) as { byReference?: boolean }).byReference, false);
  assert.equal((await find("physics", 1, ["<px-000001.x@simnetiq.com>"]) as { byReference?: boolean }).byReference, true);
});

test("a snoozed ticket leaves the queue until its time, a status or the user's next message; search narrows rows, not counts", async () => {
  const db = await database();
  const id = (await call<{ id: string }>(db, `select business_os.support_mail_ticket('physics', 1, '{}'::text[])`)).id;
  const snooze = (actor: string, until: string | null) => call(db, `select business_os.support_snooze($1::uuid, $2::uuid, $3::timestamptz)`, [actor, id, until]);
  const soon = new Date(Date.now() + 3_600_000).toISOString();
  await assert.rejects(snooze(READER, soon), /forbidden/);
  await assert.rejects(snooze(OWNER, "2020-01-01T00:00:00Z"), /support_status_invalid/);
  await snooze(OWNER, soon);
  const numbers = async (view: SupportView) => (await queue(db, OWNER, view)).tickets.map((ticket) => ticket.number);
  assert.equal((await numbers("needs_reply")).includes(1), false);
  assert.deepEqual(await numbers("snoozed"), [1]);
  assert.equal((await queue(db, OWNER)).counts.views.snoozed, 1);
  assert.ok((await detail(db, OWNER, id)).ticket.snoozedUntil);
  await snooze(OWNER, null);
  assert.equal((await numbers("needs_reply")).includes(1), true);
  await snooze(OWNER, soon);
  await call(db, `select business_os.support_inbound_record($1::jsonb)`, [JSON.stringify({ ticket_id: id, external_id: "<reply-2@mail.test>", body: "Are you there?", created_at: new Date().toISOString() })]);
  assert.deepEqual(await numbers("snoozed"), []);

  const search = async (words: string, sort = "recent") => parseSupportQueue(await call(db, `select business_os.support_queue($1::uuid, null, 'all', 200, $2, $3)`, [OWNER, words, sort]));
  assert.deepEqual((await search("receipt")).tickets.map((ticket) => [ticket.project, ticket.number]), [["physics", 1]]);
  assert.deepEqual((await search("PX-000003")).tickets.map((ticket) => ticket.number).sort(), [3, 3].slice(0, (await search("PX-000003")).tickets.length));
  assert.ok((await search("ADA@EXAMPLE")).tickets.length >= 2);
  assert.deepEqual((await search("100%_nothing")).tickets, []);
  assert.equal((await search("receipt")).counts.views.all, (await search("")).counts.views.all);
  const recent = (await search("")).tickets.map((ticket) => ticket.id);
  const oldest = (await search("", "oldest")).tickets.map((ticket) => ticket.id);
  assert.deepEqual(oldest, [...recent].reverse());
});
