import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { briefsAskText, parseBriefs } from "@/lib/business-os/briefs/types";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations");
// Tasks v2 for priorities, web analytics for the physics project row, then this migration.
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
  "20261216120000_project_briefs.sql",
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

const save = (db: PGlite, actor: string, slug: string, body: string) => call<Record<string, unknown>>(db, `select business_os.project_brief_save($1::uuid, $2, $3)`, [actor, slug, body]);
const briefs = (db: PGlite, actor: string, slug: string | null = null, max = 10) => call<unknown>(db, `select business_os.project_briefs($1::uuid, $2, $3)`, [actor, slug, max]);

test("a writer saves a brief, trimmed, and the save is audited", async () => {
  const db = await database();
  const saved = await save(db, OWNER, "physics", "  ## Now\n- Fix broken dictionary links  ");
  assert.equal(saved.project, "physics");
  assert.equal(saved.briefMd, "## Now\n- Fix broken dictionary links");
  const audit = await call<number>(db, `select count(*)::int from business_os.identity_events where action = 'update_project_brief' and subject = 'physics'`);
  assert.ok(audit >= 1);
});

test("readers and outsiders cannot save; unknown products and long texts are refused", async () => {
  const db = await database();
  await assert.rejects(save(db, READER, "physics", "x"), /forbidden/);
  await assert.rejects(save(db, OUTSIDER, "physics", "x"), /forbidden/);
  await assert.rejects(save(db, OWNER, "nope", "x"), /project_missing/);
  await assert.rejects(save(db, OWNER, "physics", "x".repeat(20001)), /brief_too_long/);
});

test("briefs come with the product's open tasks, most pressing first; readers may read", async () => {
  const db = await database();
  await save(db, OWNER, "physics", "Launch Business OS integration");
  const task = (title: string, extra: Record<string, unknown>) => call(db, `select business_os.save_task($1::uuid, $2::jsonb)`, [OWNER, JSON.stringify({ title, project_slug: "physics", ...extra })]);
  await task("Low one", { priority: "low" });
  await task("Urgent one", { priority: "urgent" });
  await task("Closed one", { priority: "urgent", status: "done" });
  const rows = parseBriefs(await briefs(db, READER, "physics"));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].briefMd, "Launch Business OS integration");
  assert.deepEqual(
    rows[0].openTasks.map((item) => item.title),
    ["Urgent one", "Low one"],
  );
  assert.equal(parseBriefs(await briefs(db, READER, "physics", 1))[0].openTasks.length, 1);
  await assert.rejects(briefs(db, OUTSIDER), /forbidden|membership_missing/);
});

test("products with neither a brief nor open tasks are left out", async () => {
  const db = await database();
  const all = parseBriefs(await briefs(db, OWNER));
  assert.ok(all.every((row) => row.briefMd !== "" || row.openTasks.length > 0));
  assert.ok(!all.some((row) => row.project === "visapassage"));
});

test("Ask text names each product, its brief and its tasks", () => {
  const text = briefsAskText([
    { project: "physics", name: "Physics.explained", briefMd: "Fix gaps first.", updatedAt: "2026-12-16T10:00:00Z", openTasks: [{ title: "Add capacitance term", status: "doing", priority: "high", dueOn: "2026-12-20", assignee: "agent" }] },
    { project: "doppler", name: "Doppler", briefMd: "", updatedAt: null, openTasks: [] },
  ]);
  assert.match(text, /## Physics\.explained \(physics\)/);
  assert.match(text, /last edited 2026-12-16:\nFix gaps first\./);
  assert.match(text, /- Add capacitance term \(priority high, in progress, due 2026-12-20, for the agent\)/);
  assert.match(text, /## Doppler \(doppler\)\n\nNo priorities brief written yet\./);
});
