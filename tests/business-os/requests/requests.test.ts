import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { parseProductRequests, requestsAskText, requestsSummary, type RequestsCommitPayload } from "@/lib/business-os/requests/types";
import { REQUESTS_MIN_INTERVAL_MS, runRequestsSync, type RequestsSyncStore } from "@/lib/business-os/providers/requests-sync";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations");
// Tasks v2 for save_task, web analytics for the physics project row, then this migration.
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
  "20261216140000_product_requests.sql",
];

const OWNER = "00000000-0000-4000-8000-000000000001";
const READER = "00000000-0000-4000-8000-000000000003";
const OUTSIDER = "00000000-0000-4000-8000-000000000004";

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

const commit = (db: PGlite, payload: RequestsCommitPayload) => call<number>(db, `select business_os.requests_commit($1::jsonb)`, [JSON.stringify(payload)]);
const view = async (db: PGlite, actor: string) => parseProductRequests(await call(db, `select business_os.product_requests($1::uuid, 'physics')`, [actor]));
const triage = (db: PGlite, actor: string, key: string, status: string, note = "") =>
  call(db, `select business_os.product_request_save($1::uuid, 'physics', $2, $3, $4)`, [actor, key, status, note]);

const GAPS = [
  { type: "broken_link", target: "/dictionary/capacitance", locale: null, referencedBy: ["/electromagnetism/rc-circuits", "/electromagnetism/rlc-circuits-and-resonance"], refCount: 2, demand: {} },
  { type: "planned_topic", target: "/quantum", locale: null, referencedBy: [], refCount: 0, demand: { request: 5, "404": 1 } },
  { type: "missing_locale", target: "/relativity/geodesics", locale: "he", referencedBy: [], refCount: 0, demand: { locale_fallback: 3 } },
  { type: "nonsense", target: "/x" },
];
const COUNTS = { contact: 1, signups: 0, newsletter_active: 1, newsletter_unsubscribed: 0, requests: 1 };
const INBOX = [
  { source: "contact", id: "c1", created_at: "2026-12-10T10:00:00.123456+00:00", email: "a@example.test", name: "Ada", message: "Please add optics" },
  { source: "newsletter", id: "n1", created_at: "2026-12-11T10:00:00+00:00", email: "n@example.test" },
];

test("a pull stores gaps ranked by demand and references, and the inbox", async () => {
  const db = await database();
  assert.equal(await commit(db, { project: "physics", ok: true, gaps: GAPS, counts: COUNTS, inbox: INBOX }), 3);
  const [row] = await view(db, READER);
  assert.deepEqual(row.gaps.map((gap) => [gap.key, gap.score]), [
    ["planned_topic:/quantum", 7],
    ["missing_locale:/relativity/geodesics:he", 4],
    ["broken_link:/dictionary/capacitance", 3],
  ]);
  assert.equal(row.gaps[0].demandTotal, 6);
  assert.deepEqual(row.openByType, { broken_link: 1, planned_topic: 1, missing_locale: 1 });
  assert.equal(row.inbox.unread, 2);
  assert.deepEqual(row.inbox.counts, COUNTS);
  assert.deepEqual(row.inbox.rows.map((item) => item.id), ["n1", "c1"]);
  const cursor = await call<string>(db, `select inbox_cursor from business_os.request_sources`);
  assert.equal(cursor, "2026-12-11T10:00:00+00:00");
});

test("triage is kept across pulls, audited, writers only; closed gaps sink", async () => {
  const db = await database();
  await triage(db, OWNER, "planned_topic:/quantum", "ignored", "Not this year");
  await assert.rejects(triage(db, READER, "planned_topic:/quantum", "done"), /forbidden/);
  await assert.rejects(call(db, `select business_os.product_request_save($1::uuid, 'physics', 'k', 'maybe', '')`, [OWNER]), /request_status_invalid/);
  await commit(db, { project: "physics", ok: true, gaps: GAPS, counts: COUNTS, inbox: [] });
  const [row] = await view(db, OWNER);
  const quantum = row.gaps.find((gap) => gap.target === "/quantum")!;
  assert.equal(quantum.status, "ignored");
  assert.equal(quantum.note, "Not this year");
  assert.equal(row.gaps.at(-1)?.target, "/quantum");
  const audit = await call<number>(db, `select count(*)::int from business_os.identity_events where action = 'update_product_request'`);
  assert.equal(audit, 1);
});

test("a gap becomes a task on the product, once, and turns planned", async () => {
  const db = await database();
  const task = await call<Record<string, unknown>>(db, `select business_os.product_request_task($1::uuid, 'physics', $2, $3)`, [OWNER, "broken_link:/dictionary/capacitance", "Add capacitance to the dictionary"]);
  assert.equal(task.title, "Add capacitance to the dictionary");
  const [row] = await view(db, OWNER);
  const gap = row.gaps.find((item) => item.target === "/dictionary/capacitance")!;
  assert.equal(gap.status, "planned");
  assert.equal(gap.taskId, task.id);
  const project = await call<string>(db, `select p.slug from business_os.tasks t join business_os.projects p on p.id = t.project_id where t.id = $1`, [task.id]);
  assert.equal(project, "physics");
  await assert.rejects(call(db, `select business_os.product_request_task($1::uuid, 'physics', $2, 'Again')`, [OWNER, "broken_link:/dictionary/capacitance"]), /request_has_task/);
  await assert.rejects(call(db, `select business_os.product_request_task($1::uuid, 'physics', 'nope', 'x')`, [OWNER]), /request_missing/);
});

test("marking the inbox read clears unread; a failed pull keeps what is stored", async () => {
  const db = await database();
  await call(db, `select business_os.product_inbox_read($1::uuid, 'physics')`, [OWNER]);
  await commit(db, { project: "physics", ok: false, error: "unauthorized" });
  const [row] = await view(db, OWNER);
  assert.equal(row.inbox.unread, 0);
  assert.equal(row.lastError, "unauthorized");
  assert.equal(row.gaps.length, 3);
  await assert.rejects(call(db, `select business_os.product_requests($1::uuid)`, [OUTSIDER]), /forbidden|membership_missing/);
});

const NOW = new Date("2026-12-16T12:00:00Z");
const ENV = { ACCOUNTS_PHYSICS_TOKEN: "secret-token" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function store(state: Record<string, { lastRunAt: string | null; inboxCursor: string | null }> = {}) {
  const commits: RequestsCommitPayload[] = [];
  const value: RequestsSyncStore = { state: async () => state, commit: async (payload) => (commits.push(payload), payload.gaps?.length ?? 0) };
  return { value, commits };
}

test("a pull asks content-gaps and the inbox after the stored cursor, adding demand-only targets", async () => {
  const calls: string[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer secret-token");
    const url = new URL(String(input));
    calls.push(url.pathname + url.search);
    if (url.pathname.endsWith("/content-gaps")) {
      return json({
        gaps: [GAPS[0]],
        demand: [
          { target: "/dictionary/capacitance", kind: "404", events: 2 },
          { target: "/optics", kind: "404", events: 3 },
          { target: "/optics", kind: "request", events: 1 },
        ],
      });
    }
    return url.searchParams.get("after") === "2026-12-01T00:00:00Z"
      ? json({ rows: [INBOX[0]], counts: COUNTS, next: "2026-12-10T10:00:00.123456+00:00" })
      : json({ rows: [INBOX[1]], counts: COUNTS, next: null });
  }) as typeof fetch;
  const { value, commits } = store({ physics: { lastRunAt: null, inboxCursor: "2026-12-01T00:00:00Z" } });
  assert.deepEqual(await runRequestsSync(value, { env: ENV, fetcher, now: NOW }), { outcome: "ok", projects: { physics: "ok" } });
  assert.deepEqual(calls, [
    "/api/internal/business-os/content-gaps",
    "/api/internal/business-os/inbox?after=2026-12-01T00%3A00%3A00Z",
    "/api/internal/business-os/inbox?after=2026-12-10T10%3A00%3A00.123456%2B00%3A00",
  ]);
  assert.deepEqual(commits[0].gaps?.map((gap) => [gap.type, gap.target, gap.demand]), [
    ["broken_link", "/dictionary/capacitance", {}],
    ["demand", "/optics", { "404": 3, request: 1 }],
  ]);
  assert.equal(commits[0].inbox?.length, 2);
});

test("without a token nothing is asked; a recent run is skipped; failures are recorded", async () => {
  const fetcher = (async () => json({ error: "UNAUTHENTICATED" }, 401)) as typeof fetch;
  assert.deepEqual(await runRequestsSync(store().value, { env: {}, fetcher, now: NOW }), { outcome: "unconfigured", projects: {} });
  const recent = new Date(NOW.getTime() - REQUESTS_MIN_INTERVAL_MS + 60_000).toISOString();
  assert.equal((await runRequestsSync(store({ physics: { lastRunAt: recent, inboxCursor: null } }).value, { env: ENV, fetcher, now: NOW })).outcome, "idle");
  const { value, commits } = store();
  assert.deepEqual(await runRequestsSync(value, { env: ENV, fetcher, now: NOW }), { outcome: "failed", projects: { physics: "unauthorized" } });
  assert.deepEqual(commits, [{ project: "physics", ok: false, error: "unauthorized" }]);
});

test("Ask and MCP get a short summary: open gaps by type, the top ones, unread inbox", () => {
  const rows = parseProductRequests([
    {
      project: "physics",
      gaps: [
        { key: "a", type: "planned_topic", target: "/quantum", demand: { request: 5 }, refCount: 0, status: "new" },
        { key: "b", type: "broken_link", target: "/dictionary/capacitance", refCount: 2, demand: {}, status: "planned" },
        { key: "c", type: "broken_link", target: "/dictionary/x", refCount: 1, demand: {}, status: "ignored" },
      ],
      openByType: { broken_link: 1, planned_topic: 1 },
      inbox: { counts: { contact: 1 }, unread: 2, rows: [] },
    },
  ]);
  const text = requestsAskText(rows, 5);
  assert.match(text, /Requests for physics: open gaps 1 broken link, 1 planned topic; inbox 2 unread\./);
  assert.match(text, /- planned topic \/quantum \(5 requests\)/);
  assert.match(text, /- broken link \/dictionary\/capacitance \(linked from 2 pages, planned\)/);
  assert.doesNotMatch(text, /dictionary\/x/);
  assert.equal(requestsSummary(rows, 1)[0].top_gaps.length, 1);
});
