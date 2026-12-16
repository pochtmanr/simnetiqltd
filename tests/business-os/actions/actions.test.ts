import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createVerifier, signHex } from "@/contracts/business-os/v1/hmac-sign.mjs";
import { auditReason, parseAccountAction, runAccountAction } from "@/lib/business-os/accounts/actions";
import { signPost } from "@/lib/business-os/sync/sign-post";

const SECRET = "test-secret-do-not-use-in-production";
const ID = "0b9f3c3e-6f1d-4c55-9a8e-2f4b6f0d1a2b";
const NOW = Date.parse("2026-12-16T12:00:00.000Z");
const ENV = { ACTIONS_PHYSICS_KEY_ID: "bos_physics_test_actions", ACTIONS_PHYSICS_SECRET: SECRET };

test("signPost hashes the exact body into the contract's canonical string", () => {
  // Body "{}" is the contract vector nonempty-body-changes-signature; only the method differs.
  const signed = signPost({ secret: SECRET, keyId: "k", path: "/api/business-os/v1/health", body: "{}", now: 1759017600_000, nonce: "nonce-body-00000001" });
  const canonical = "POST\n/api/business-os/v1/health\n1759017600\nnonce-body-00000001\n44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a";
  assert.equal(signed.headers["X-BOS-Signature"], signHex(SECRET, canonical));
  assert.throws(() => signPost({ secret: SECRET, keyId: "k", path: "/x?y=1", body: "{}" }), /path_invalid/);
});

test("grant_plan dates: today to a year ahead, real days only", () => {
  const now = new Date(NOW);
  assert.deepEqual(parseAccountAction({ action: "grant_plan", plan: "pro", until: "2027-01-31" }, now), { action: "grant_plan", plan: "pro", until: "2027-01-31" });
  assert.ok(parseAccountAction({ action: "grant_plan", plan: "starter", until: "2026-12-16" }, now));
  assert.equal(parseAccountAction({ action: "grant_plan", plan: "pro", until: "2026-12-15" }, now), null);
  assert.equal(parseAccountAction({ action: "grant_plan", plan: "pro", until: "2027-12-17" }, now), null);
  assert.equal(parseAccountAction({ action: "grant_plan", plan: "pro", until: "2027-02-30" }, now), null);
  assert.equal(parseAccountAction({ action: "grant_plan", plan: "free", until: "2027-01-31" }, now), null);
  assert.deepEqual(parseAccountAction({ action: "reset_free_quota" }, now), { action: "reset_free_quota" });
  assert.equal(parseAccountAction({ action: "delete_account" }, now), null);
  assert.equal(parseAccountAction({ action: "drop_tables" }, now), null);
  assert.equal(auditReason({ action: "grant_plan", plan: "pro", until: "2027-01-31" }, "done"), "pro until 2027-01-31: done");
});

test("runAccountAction sends a signed call the product can verify, with a fresh idempotency key", async () => {
  const sent: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return Response.json({ ok: true, plan: "pro" });
  }) as unknown as typeof fetch;
  const input = { action: "grant_plan" as const, plan: "pro" as const, until: "2027-01-31" };
  const out = await runAccountAction("physics", ID, input, "business-os:owner", { env: ENV, fetcher, now: NOW });
  assert.deepEqual(out, { result: { ok: true, plan: "pro" } });
  await runAccountAction("physics", ID, input, "business-os:owner", { env: ENV, fetcher, now: NOW });

  assert.equal(sent[0].url, "https://physics.it.com/api/business-os/actions");
  const body = JSON.parse(String(sent[0].init.body));
  assert.equal(body.userId, ID);
  assert.equal(body.actor, "business-os:owner");
  assert.match(body.idempotencyKey, /^bos_[A-Za-z0-9_-]{24}$/);
  assert.notEqual(body.idempotencyKey, JSON.parse(String(sent[1].init.body)).idempotencyKey);

  const headers = sent[0].init.headers as Record<string, string>;
  const verifier = createVerifier({ keys: [{ keyId: ENV.ACTIONS_PHYSICS_KEY_ID, secret: SECRET, projectId: "physics", environment: "production", status: "active" }], now: () => NOW / 1000 });
  const verdict = verifier.verify({
    keyId: headers["X-BOS-Key-Id"], timestamp: headers["X-BOS-Timestamp"], nonce: headers["X-BOS-Nonce"], signature: headers["X-BOS-Signature"],
    method: "POST", path: "/api/business-os/actions", query: [], body: Buffer.from(String(sent[0].init.body)), projectId: "physics", environment: "production",
  });
  assert.equal(verdict, "ok");
});

test("runAccountAction: missing keys and product answers map to clear errors", async () => {
  const reply = (status: number, body: unknown) => (async () => Response.json(body, { status })) as unknown as typeof fetch;
  const run = (fetcher: typeof fetch, env: Record<string, string> = ENV) => runAccountAction("physics", ID, { action: "reset_free_quota" }, "a", { env, fetcher });
  assert.deepEqual(await run(reply(200, { ok: true }), {}), { error: "unconfigured", status: 503 });
  assert.deepEqual(await runAccountAction("nope", ID, { action: "reset_free_quota" }, "a", { env: ENV, fetcher: reply(200, {}) }), { error: "unconfigured", status: 503 });
  assert.deepEqual(await run(reply(401, { error: "invalid_signature" })), { error: "unauthorized", status: 502 });
  assert.deepEqual(await run(reply(503, { error: "UNCONFIGURED" })), { error: "product_unconfigured", status: 502 });
  assert.deepEqual(await run(reply(404, { error: "ACCOUNT_MISSING" })), { error: "account_missing", status: 404 });
  assert.deepEqual(await run(reply(409, { error: "PAID_PLAN_ACTIVE" })), { error: "paid_plan_active", status: 409 });
  assert.deepEqual(await run(reply(409, { error: "IN_PROGRESS" })), { error: "conflict", status: 409 });
  assert.deepEqual(await run(reply(500, { error: "ACTION_FAILED" })), { error: "source_unavailable", status: 502 });
  const down = (async () => { throw new Error("down"); }) as unknown as typeof fetch;
  assert.deepEqual(await run(down), { error: "source_unavailable", status: 502 });
});

// --- audit RPC on PGlite ---

const dir = join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations");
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
  "20261216150000_account_actions.sql",
];
const OWNER = "00000000-0000-4000-8000-000000000001";
const ADMIN = "00000000-0000-4000-8000-000000000002";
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
      insert into auth.users (id, email) values ('${OWNER}', 'o@example.test'), ('${ADMIN}', 'a@example.test'), ('${OUTSIDER}', 'x@example.test');
      insert into business_os.memberships (organization_id, user_id, role) select id, '${OWNER}', 'owner' from business_os.organizations where slug = 'simnetiq';
      insert into business_os.memberships (organization_id, user_id, role) select id, '${ADMIN}', 'admin' from business_os.organizations where slug = 'simnetiq';
    `);
    return db;
  })();
  return shared;
}

const record = async (db: PGlite, actor: string, project: string, action: string, outcome = "done") =>
  (await db.query(`select business_os.account_action_record($1::uuid, $2, $3::uuid, $4, $5) as r`, [actor, project, ID, action, outcome])).rows[0];

test("the owner's action is audited with the account id as subject, never the email", async () => {
  const db = await database();
  await record(db, OWNER, "physics", "grant_plan", "pro until 2027-01-31: done");
  const rows = (await db.query<{ action: string; subject: string; reason: string; actor_user_id: string }>(
    `select action, subject, reason, actor_user_id from business_os.identity_events where action like 'physics_%'`,
  )).rows;
  assert.deepEqual(rows, [{ action: "physics_grant_plan", subject: ID, reason: "pro until 2027-01-31: done", actor_user_id: OWNER }]);
});

test("only the owner may record; unknown actions and products are refused", async () => {
  const db = await database();
  await assert.rejects(record(db, ADMIN, "physics", "reset_free_quota"), /owner_required/);
  await assert.rejects(record(db, OUTSIDER, "physics", "reset_free_quota"), /owner_required/);
  await assert.rejects(record(db, OWNER, "physics", "drop_everything"), /action_invalid/);
  await assert.rejects(record(db, OWNER, "physics", "reset_free_quota", "  "), /action_invalid/);
  await assert.rejects(record(db, OWNER, "nope", "reset_free_quota"), /project_missing/);
});

test("the audit function is not callable by API roles", async () => {
  const db = await database();
  const grants = (await db.query<{ grantee: string }>(
    `select grantee from information_schema.routine_privileges where routine_schema = 'business_os' and routine_name = 'account_action_record'`,
  )).rows.map((row) => row.grantee);
  assert.ok(!grants.includes("anon") && !grants.includes("authenticated") && !grants.includes("PUBLIC"));
  assert.ok(grants.includes("service_role"));
});
