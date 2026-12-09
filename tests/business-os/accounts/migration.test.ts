import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations");
// The same chain as the web analytics test (it adds the physics project and the Ask scope list), then this migration.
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
];

const OWNER = "00000000-0000-4000-8000-000000000001";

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
  (await db.query<{ n: number }>(`select business_os.accounts_commit($1::jsonb) as n`, [JSON.stringify(payload)])).rows[0].n;

const account = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  email: `${id}@example.test`,
  provider: "google",
  plan: "free",
  status: "active",
  billing_provider: null,
  created_at: "2026-12-01T10:00:00Z",
  last_sign_in_at: null,
  ...over,
});

test("accounts_commit stores the summary and accounts, updates them, removes the ones that are gone, and a failure keeps everything", async () => {
  const db = await setup();
  assert.equal(await commit(db, { project: "physics", ok: true, summary: { registered: 2 }, registration: { open: true, methods: {} }, rows: [account("a"), account("b"), { email: "no-id@example.test" }] }), 2);
  assert.equal(await commit(db, { project: "physics", ok: true, summary: { registered: 2 }, rows: [account("b", { plan: "pro", billing_provider: "apple" }), account("c")] }), 2);
  const rows = await db.query<{ external_id: string; plan: string; billing_provider: string | null }>(
    `select external_id, plan, billing_provider from business_os.product_accounts order by external_id`,
  );
  assert.deepEqual(rows.rows, [
    { external_id: "b", plan: "pro", billing_provider: "apple" },
    { external_id: "c", plan: "free", billing_provider: null },
  ]);

  assert.equal(await commit(db, { project: "physics", ok: false, error: "unauthorized" }), 0);
  const source = await db.query<{ registered: string; last_error: string; ok: boolean; kept: string }>(
    `select summary->>'registered' as registered, last_error, last_ok_at is not null as ok,
            (select count(*)::text from business_os.product_accounts) as kept
     from business_os.account_sources`,
  );
  assert.deepEqual(source.rows, [{ registered: "2", last_error: "unauthorized", ok: true, kept: "2" }]);

  await assert.rejects(commit(db, { project: "nope", ok: true, summary: {}, rows: [] }), /project_missing/);
  await assert.rejects(commit(db, { project: "physics", ok: true, summary: {} }), /payload_invalid/);
});

test("members read accounts through RLS, cannot commit, and Ask accepts the accounts scope", async () => {
  const db = await setup();
  await commit(db, { project: "physics", ok: true, summary: { registered: 1 }, rows: [account("a")] });
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${OWNER}', false);`);
  assert.equal((await db.query(`select external_id from business_os.product_accounts`)).rows.length, 1);
  await assert.rejects(db.query(`select business_os.accounts_commit('{}'::jsonb)`), /permission denied/);
  await db.exec(`select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000009', false);`);
  assert.equal((await db.query(`select external_id from business_os.product_accounts`)).rows.length, 0);
  await db.exec(`reset role;`);

  const added = await db.query<{ r: { threadId: string } }>(`select business_os.ask_add_message($1::uuid, $2::jsonb) as r`, [
    OWNER,
    JSON.stringify({ role: "user", body: "How many sign-ups this week?", scopes: ["accounts"] }),
  ]);
  assert.ok(added.rows[0].r.threadId);
});
