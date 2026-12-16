import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { fetchAccountDetail, parseAccountDetail } from "@/lib/business-os/accounts/detail";
import { productsOverview } from "@/lib/business-os/products/overview";
import { USAGE_MIN_INTERVAL_MS, runUsageSync, usageUrl, type UsageSyncStore } from "@/lib/business-os/providers/usage-sync";
import { parseUsageDay, parseUsageTop, usageAskText, usageOverview, usageSpark, type UsageCommitPayload, type UsageSource } from "@/lib/business-os/usage/types";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations");
// The accounts chain (it adds the physics project), then this migration.
const chain = [
  "20260929120000_identity_foundation.sql",
  "20260929150000_finance_core.sql",
  "20260929180000_project_pulls.sql",
  "20260929210000_reconciliation.sql",
  "20260929240000_documents_registry.sql",
  "20261108120000_files_folders.sql",
  "20261108130000_brain.sql",
  "20261202120000_servers.sql",
  "20261205120000_ask.sql",
  "20261210130000_web_analytics.sql",
  "20261210140000_product_accounts.sql",
  "20261216130000_product_usage.sql",
];

const OWNER = "00000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-12-16T12:00:00Z");
const TODAY = "2026-12-16";
const ENV = { ACCOUNTS_PHYSICS_TOKEN: "secret-token" };
const ACCOUNT_ID = "0b9f3c3e-6f1d-4c55-9a8e-2f4b6f0d1a2b";

async function setup(): Promise<PGlite> {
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
    insert into auth.users (id, email) values ('${OWNER}', 'o@example.test');
    insert into business_os.memberships (organization_id, user_id, role) select id, '${OWNER}', 'owner' from business_os.organizations;
  `);
  return db;
}

const commit = async (db: PGlite, payload: Record<string, unknown>) =>
  (await db.query<{ n: number }>(`select business_os.usage_commit($1::jsonb) as n`, [JSON.stringify(payload)])).rows[0].n;

const day = (date: string, over: Record<string, unknown> = {}) => ({
  date,
  ask_messages: 10,
  ask_users: 3,
  ask_input_tokens: 1000,
  ask_output_tokens: 500,
  ask_cached_tokens: 100,
  ask_cost_usd: 0.25,
  ask_web_searches: 0,
  ask_new_conversations: 2,
  diagnoses: 4,
  diagnosis_cache_hit_rate: 0.5,
  diagnosis_prompt_tokens: 50,
  diagnosis_completion_tokens: 20,
  attempts: 8,
  attempts_correct_rate: 0.75,
  attempt_users: 2,
  saves: 1,
  ...over,
});

const TOP = {
  topics_by_attempts: [{ topic: "pendulum", attempts: 12, users: 3 }, { attempts: 1 }],
  problems_by_attempts: [{ problem: "p1", attempts: 5, correct_rate: 0.6 }],
  saved: [{ kind: "dictionary", item: "mass", saves: 4 }],
};

test("usage_commit replaces the days it covers, keeps older ones, and a failure keeps everything", async () => {
  const db = await setup();
  assert.equal(await commit(db, { project: "physics", ok: true, from: "2026-12-01", to: "2026-12-02", daily: [day("2026-12-01"), day("2026-12-02"), day("2026-11-01"), "junk"], top: TOP }), 2);
  assert.equal(await commit(db, { project: "physics", ok: true, from: "2026-12-02", to: "2026-12-03", daily: [day("2026-12-02", { ask_messages: 99 }), day("2026-12-03")], top: TOP }), 2);
  const rows = await db.query<{ day: string; messages: string; has_date: boolean }>(
    `select day::text, metrics->>'ask_messages' as messages, metrics ? 'date' as has_date from business_os.product_usage_daily order by day`,
  );
  assert.deepEqual(rows.rows, [
    { day: "2026-12-01", messages: "10", has_date: false },
    { day: "2026-12-02", messages: "99", has_date: false },
    { day: "2026-12-03", messages: "10", has_date: false },
  ]);

  assert.equal(await commit(db, { project: "physics", ok: false, error: "unauthorized" }), 0);
  const source = await db.query<{ last_error: string; ok: boolean; topic: string; kept: string }>(
    `select last_error, last_ok_at is not null as ok, top->'topics_by_attempts'->0->>'topic' as topic,
            (select count(*)::text from business_os.product_usage_daily) as kept
     from business_os.usage_sources`,
  );
  assert.deepEqual(source.rows, [{ last_error: "unauthorized", ok: true, topic: "pendulum", kept: "3" }]);

  await assert.rejects(commit(db, { project: "nope", ok: true, from: "2026-12-01", to: "2026-12-01", daily: [], top: {} }), /project_missing/);
  await assert.rejects(commit(db, { project: "physics", ok: true, from: "2026-12-01", to: "2026-12-01", daily: [] }), /payload_invalid/);
  await assert.rejects(commit(db, { project: "physics", ok: true, from: "2025-01-01", to: "2026-12-01", daily: [], top: {} }), /payload_invalid/);
});

test("members read usage through RLS and cannot commit; other people read nothing", async () => {
  const db = await setup();
  await commit(db, { project: "physics", ok: true, from: "2026-12-01", to: "2026-12-01", daily: [day("2026-12-01")], top: TOP });
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${OWNER}', false);`);
  assert.equal((await db.query(`select day from business_os.product_usage_daily`)).rows.length, 1);
  assert.equal((await db.query(`select top from business_os.usage_sources`)).rows.length, 1);
  await assert.rejects(db.query(`select business_os.usage_commit('{}'::jsonb)`), /permission denied/);
  await db.exec(`select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000009', false);`);
  assert.equal((await db.query(`select day from business_os.product_usage_daily`)).rows.length, 0);
  await db.exec(`reset role;`);
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function store(lastRuns: Record<string, string | null> = {}) {
  const commits: UsageCommitPayload[] = [];
  const value: UsageSyncStore = {
    lastRuns: async () => lastRuns,
    commit: async (payload) => {
      commits.push(payload);
      return payload.daily?.length ?? 0;
    },
  };
  return { value, commits };
}

test("a usage pull asks the endpoint next to accounts with the accounts token and commits days and top lists", async () => {
  const calls: { url: string; auth: string | null }[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), auth: new Headers(init?.headers).get("authorization") });
    return json({ project: "physics", from: "2026-09-18", to: TODAY, daily: [day(TODAY), "junk"], top: TOP });
  }) as typeof fetch;
  const { value, commits } = store();
  assert.deepEqual(await runUsageSync(value, { env: ENV, fetcher, now: NOW }), { outcome: "ok", projects: { physics: "ok" } });
  assert.deepEqual(calls, [{ url: "https://physics.it.com/api/internal/business-os/usage", auth: "Bearer secret-token" }]);
  assert.equal(usageUrl("https://x.test/api/internal/business-os/accounts"), "https://x.test/api/internal/business-os/usage");
  assert.equal(commits[0].ok, true);
  assert.equal(commits[0].from, "2026-09-18");
  assert.equal(commits[0].daily?.length, 1);
  assert.deepEqual(commits[0].top, TOP);
});

test("usage sync: no token, a recent run, a refused token and an unreadable answer", async () => {
  const fetcher = (async () => json({ nothing: true })) as typeof fetch;
  assert.deepEqual(await runUsageSync(store().value, { env: {}, fetcher, now: NOW }), { outcome: "unconfigured", projects: {} });
  const recent = new Date(NOW.getTime() - USAGE_MIN_INTERVAL_MS + 60_000).toISOString();
  assert.deepEqual(await runUsageSync(store({ physics: recent }).value, { env: ENV, fetcher, now: NOW }), { outcome: "idle", projects: {} });
  const cases: [typeof fetch, string][] = [
    [(async () => json({ error: "UNAUTHENTICATED" }, 401)) as typeof fetch, "unauthorized"],
    [(async () => { throw new Error("down"); }) as typeof fetch, "source_unavailable"],
    [fetcher, "response_invalid"],
  ];
  for (const [f, code] of cases) {
    const { value, commits } = store();
    assert.deepEqual(await runUsageSync(value, { env: ENV, fetcher: f, now: NOW, force: true }), { outcome: "failed", projects: { physics: code } });
    assert.deepEqual(commits, [{ project: "physics", ok: false, error: code }]);
  }
});

test("usage figures are parsed defensively and summed over 30-day windows for the UI, MCP and Ask", () => {
  assert.equal(parseUsageDay("bad", {}), null);
  assert.equal(parseUsageDay(TODAY, { ask_messages: "x" })?.ask_messages, null);
  const top = parseUsageTop(TOP);
  assert.deepEqual(top?.topics, [{ topic: "pendulum", attempts: 12, users: 3 }]);
  const source: UsageSource = {
    projectSlug: "physics",
    days: [
      parseUsageDay("2026-11-01", day("2026-11-01"))!,
      parseUsageDay("2026-12-15", day("2026-12-15"))!,
      parseUsageDay(TODAY, day(TODAY, { attempts: 0, attempts_correct_rate: null }))!,
    ],
    top,
    lastRunAt: null,
    lastOkAt: "2026-12-16T11:00:00Z",
    lastError: null,
  };
  const overview = usageOverview([source], TODAY, { physics: 2 });
  const physics = overview.projects[0];
  assert.equal(physics.last_30_days.ask_messages, 20);
  assert.equal(physics.last_30_days.ask_cost_usd, 0.5);
  assert.equal(physics.last_30_days.practice_attempts, 8);
  assert.equal(physics.last_30_days.practice_correct_rate, 0.75);
  assert.equal(physics.previous_30_days.ask_messages, 10);
  assert.equal(physics.ai_cost_per_paying_account, 0.25);
  assert.deepEqual(usageSpark(source, "ask_messages", TODAY).slice(-3), [0, 10, 10]);
  assert.match(usageAskText([source], TODAY, { physics: 2 }), /physics usage.*Ask 20 messages \(10\), AI cost \$0\.50.*per paying account \$0\.25.*Most practised topics: pendulum 12/);
  assert.equal(usageAskText([{ ...source, days: [] }], TODAY), "");

  const products = productsOverview({ web: null, rc: null, accounts: null, briefs: null, usage: [source], today: TODAY }, "physics");
  assert.equal(products.products[0].usage?.last_30_days.ask_messages, 20);
  assert.equal(productsOverview({ web: null, rc: null, accounts: null, briefs: null, today: TODAY }, "physics").products[0].usage, null);
});

test("account detail is fetched live from the product with the accounts token and parsed", async () => {
  const account = {
    id: ACCOUNT_ID,
    email: "a@example.test",
    billing: { plan: "pro", status: "active", provider: "revolut", tokens_used: 10, apple_expires_at: null },
    ask_30d: { messages: 2, cost_usd: 0.01 },
    attempts: 3,
    orders: [{ plan: "pro", amount_cents: 2000, currency: "USD", state: "completed", created_at: "2026-12-01T00:00:00Z" }, "junk"],
  };
  const calls: string[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push(`${String(input)} ${new Headers(init?.headers).get("authorization")}`);
    return json({ project: "physics", account });
  }) as typeof fetch;
  const result = await fetchAccountDetail("physics", ACCOUNT_ID, { env: ENV, fetcher });
  assert.deepEqual(calls, [`https://physics.it.com/api/internal/business-os/accounts/${ACCOUNT_ID} Bearer secret-token`]);
  assert.ok("account" in result);
  assert.equal(result.account.billing?.plan, "pro");
  assert.equal(result.account.ask30d?.messages, 2);
  assert.equal(result.account.orders.length, 1);
  assert.equal(parseAccountDetail({ email: "x" }), null);

  assert.deepEqual(await fetchAccountDetail("physics", ACCOUNT_ID, { env: {}, fetcher }), { error: "unconfigured", status: 503 });
  assert.deepEqual(await fetchAccountDetail("constructor", ACCOUNT_ID, { env: ENV, fetcher }), { error: "unconfigured", status: 503 });
  assert.deepEqual(await fetchAccountDetail("physics", ACCOUNT_ID, { env: ENV, fetcher: (async () => json({ error: "NOT_FOUND" }, 404)) as typeof fetch }), { error: "account_missing", status: 404 });
  assert.deepEqual(await fetchAccountDetail("physics", ACCOUNT_ID, { env: ENV, fetcher: (async () => json({}, 401)) as typeof fetch }), { error: "unauthorized", status: 502 });
  assert.deepEqual(await fetchAccountDetail("physics", ACCOUNT_ID, { env: ENV, fetcher: (async () => json({ account: {} })) as typeof fetch }), { error: "response_invalid", status: 502 });
});
