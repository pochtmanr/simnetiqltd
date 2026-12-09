import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { WebCommitPayload, WebStateRow } from "@/lib/business-os/web/types";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations");
// The foundation (projects, is_active_member), operations readers and notes (Ask), servers (servers_org), Ask and this migration.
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
];

const OWNER = "00000000-0000-4000-8000-000000000001";
const READER = "00000000-0000-4000-8000-000000000002";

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
    insert into auth.users (id, email) values ('${OWNER}', 'o@example.test'), ('${READER}', 'r@example.test');
    insert into business_os.memberships (organization_id, user_id, role) select id, '${OWNER}', 'owner' from business_os.organizations;
    insert into business_os.memberships (organization_id, user_id, role) select id, '${READER}', 'read_only' from business_os.organizations;
  `);
  return db;
}

const commit = async (db: PGlite, payload: WebCommitPayload) =>
  (await db.query<{ n: number }>(`select business_os.web_commit($1::jsonb) as n`, [JSON.stringify(payload)])).rows[0].n;

const save = async (db: PGlite, slug: string, payload: Record<string, unknown>, actor = OWNER) =>
  (await db.query<{ r: Record<string, unknown> }>(`select business_os.web_site_save($1::uuid, $2, $3::jsonb) as r`, [actor, slug, JSON.stringify(payload)])).rows[0].r;

const site = async (db: PGlite, slug: string) =>
  (
    await db.query<Record<string, string | boolean | null>>(
      `select ga4_property_id, gsc_site_url, timezone, enabled, ga4_last_run_at, ga4_last_ok_at, ga4_last_error, gsc_last_run_at, gsc_last_error
       from business_os.web_sites where slug = $1`,
      [slug],
    )
  ).rows[0];

const state = async (db: PGlite) =>
  (await db.query<{ s: WebStateRow[] }>(`select business_os.web_state() as s`)).rows[0].s;

const body = (report: string, extra: Record<string, unknown> = {}) => ({
  report,
  data_as_of: "2026-12-09T00:00:00Z",
  posting: false,
  rows: [],
  ...extra,
});

test("web analytics migration seeds the five sites and the two new projects, outside the finance books", async () => {
  const db = await setup();
  const projects = await db.query<{ slug: string; name: string; website: string; state: string; reporting_enabled: boolean }>(
    `select slug, name, website, state, reporting_enabled from business_os.projects where slug in ('physics', 'visapassage') order by slug`,
  );
  assert.deepEqual(projects.rows, [
    { slug: "physics", name: "Physics.explained", website: "https://physics.it.com", state: "unverified", reporting_enabled: false },
    { slug: "visapassage", name: "VisaPassage", website: "https://visapassage.com", state: "unverified", reporting_enabled: false },
  ]);
  const sites = await db.query<{ slug: string; project: string | null; domain: string; ga4_measurement_id: string | null; ga4_property_id: null; gsc_site_url: null }>(
    `select s.slug, p.slug as project, s.domain, s.ga4_measurement_id, s.ga4_property_id, s.gsc_site_url
     from business_os.web_sites s left join business_os.projects p on p.id = s.project_id order by s.slug`,
  );
  assert.deepEqual(sites.rows, [
    { slug: "doppler", project: "doppler", domain: "dopplervpn.org", ga4_measurement_id: null, ga4_property_id: null, gsc_site_url: null },
    { slug: "physics", project: "physics", domain: "physics.it.com", ga4_measurement_id: "G-HPV4P355SF", ga4_property_id: null, gsc_site_url: null },
    { slug: "simnetiq", project: null, domain: "simnetiq.com", ga4_measurement_id: "G-L59JCS3MF2", ga4_property_id: null, gsc_site_url: null },
    { slug: "smscode", project: "smscode", domain: "simnetiq.xyz", ga4_measurement_id: "G-Q3GF3VZ8JC", ga4_property_id: null, gsc_site_url: null },
    { slug: "visapassage", project: "visapassage", domain: "visapassage.com", ga4_measurement_id: "G-D3PL54BV8V", ga4_property_id: null, gsc_site_url: null },
  ]);
});

test("web_commit upserts the provider's reports, overwrites them, ignores others, and a failure keeps the bodies", async () => {
  const db = await setup();
  const written = await commit(db, {
    site: "smscode",
    provider: "ga4",
    ok: true,
    timezone: "Europe/London",
    reports: {
      ga4_overview_daily: body("ga4_overview_daily", { rows: [{ date: "2026-12-08", active_users: 3 }] }),
      ga4_period_unique_users: body("ga4_period_unique_users"),
      gsc_daily_totals: body("gsc_daily_totals"),
    },
  });
  assert.equal(written, 2);
  // Unknown report names are ignored as well.
  assert.equal(
    (await db.query<{ n: number }>(`select business_os.web_commit($1::jsonb) as n`, [
      JSON.stringify({ site: "smscode", provider: "ga4", ok: true, reports: { ga4_overview_daily: body("ga4_overview_daily", { rows: [{ date: "2026-12-09", active_users: 7 }] }), made_up: {} } }),
    ])).rows[0].n,
    1,
  );
  const stored = await db.query<{ report: string; rows: unknown; data_as_of: string }>(
    `select w.report, w.body -> 'rows' as rows, w.data_as_of::text from business_os.web_snapshots w order by w.report`,
  );
  assert.deepEqual(stored.rows.map((r) => r.report), ["ga4_overview_daily", "ga4_period_unique_users"]);
  assert.deepEqual(stored.rows[0].rows, [{ date: "2026-12-09", active_users: 7 }]);
  assert.ok(stored.rows[0].data_as_of.startsWith("2026-12-09"));
  let row = await site(db, "smscode");
  assert.equal(row.timezone, "Europe/London");
  assert.ok(row.ga4_last_ok_at);
  assert.equal(row.ga4_last_error, null);

  assert.equal(await commit(db, { site: "smscode", provider: "ga4", ok: false, error: "ga4_no_access" }), 0);
  row = await site(db, "smscode");
  assert.equal(row.ga4_last_error, "ga4_no_access");
  assert.equal(row.timezone, "Europe/London");
  const kept = await db.query<{ count: string }>(`select count(*)::text as count from business_os.web_snapshots`);
  assert.equal(kept.rows[0].count, "2");

  await commit(db, { site: "smscode", provider: "gsc", ok: false });
  assert.equal((await site(db, "smscode")).gsc_last_error, "google_unavailable");

  await assert.rejects(commit(db, { site: "nope", provider: "ga4", ok: true }), /site_missing/);
  await assert.rejects(commit(db, { site: "smscode", provider: "vercel" as never, ok: true }), /provider_invalid/);
});

test("web_site_save: owner only, rejects the G- tag and bad ids, and a change clears that provider's error and run", async () => {
  const db = await setup();
  await assert.rejects(save(db, "smscode", { ga4_property_id: "123456789" }, READER), /owner_required/);
  await assert.rejects(save(db, "smscode", { ga4_property_id: "G-Q3GF3VZ8JC" }), /ga4_measurement_id_not_property/);
  await assert.rejects(save(db, "smscode", { ga4_property_id: "12ab" }), /ga4_property_invalid/);
  await assert.rejects(save(db, "smscode", { gsc_site_url: "https://simnetiq.xyz" }), /gsc_site_invalid/);
  await assert.rejects(save(db, "smscode", { gsc_site_url: "sc-domain:Bad Domain" }), /gsc_site_invalid/);
  await assert.rejects(save(db, "nowhere", { enabled: false }), /site_missing/);

  await commit(db, { site: "smscode", provider: "ga4", ok: false, error: "ga4_no_access" });
  await commit(db, { site: "smscode", provider: "gsc", ok: false, error: "gsc_no_access" });
  const saved = await save(db, "smscode", { ga4_property_id: " 123456789 ", gsc_site_url: "" });
  assert.equal(saved.ga4_property_id, "123456789");
  assert.equal(saved.updated_by, OWNER);
  let row = await site(db, "smscode");
  assert.equal(row.ga4_last_error, null);
  assert.equal(row.ga4_last_run_at, null);
  // The GSC url was already empty, so its error and run stay.
  assert.equal(row.gsc_last_error, "gsc_no_access");
  assert.ok(row.gsc_last_run_at);

  await save(db, "smscode", { gsc_site_url: "sc-domain:simnetiq.xyz" });
  row = await site(db, "smscode");
  assert.equal(row.gsc_site_url, "sc-domain:simnetiq.xyz");
  assert.equal(row.ga4_property_id, "123456789");
  assert.equal(row.gsc_last_error, null);
  assert.equal(row.gsc_last_run_at, null);

  await save(db, "doppler", { gsc_site_url: "https://dopplervpn.org/" });
  assert.equal((await site(db, "doppler")).gsc_site_url, "https://dopplervpn.org/");
  await save(db, "smscode", { ga4_property_id: null });
  assert.equal((await site(db, "smscode")).ga4_property_id, null);

  const events = await db.query<{ action: string; subject: string }>(`select action, subject from business_os.identity_events where action = 'update_web_site' order by created_at`);
  assert.equal(events.rows.length, 4);
  assert.equal(events.rows[0].subject, "smscode");
});

test("web_state lists only enabled sites, with their project and last runs", async () => {
  const db = await setup();
  await save(db, "physics", { enabled: false });
  await save(db, "smscode", { ga4_property_id: "123456789" });
  const rows = await state(db);
  assert.deepEqual(rows.map((r) => r.slug), ["doppler", "simnetiq", "smscode", "visapassage"]);
  const sms = rows.find((r) => r.slug === "smscode");
  assert.deepEqual(sms, {
    slug: "smscode",
    project_slug: "smscode",
    domain: "simnetiq.xyz",
    ga4_property_id: "123456789",
    gsc_site_url: null,
    ga4_last_run_at: null,
    gsc_last_run_at: null,
  });
  assert.equal(rows.find((r) => r.slug === "simnetiq")?.project_slug, null);
});

test("members read sites and snapshots through RLS; signed-in users cannot call the functions", async () => {
  const db = await setup();
  await commit(db, { site: "doppler", provider: "gsc", ok: true, reports: { gsc_daily_totals: body("gsc_daily_totals") } });
  await db.exec("begin");
  await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [READER]);
  await db.exec("set local role authenticated");
  const sites = await db.query(`select slug from business_os.web_sites`);
  const snaps = await db.query(`select report from business_os.web_snapshots`);
  await assert.rejects(db.query(`select business_os.web_state()`), /permission denied/);
  await db.exec("rollback");
  assert.equal(sites.rows.length, 5);
  assert.equal(snaps.rows.length, 1);
});

test("Ask accepts the traffic scope and still rejects unknown ones", async () => {
  const db = await setup();
  const added = await db.query<{ r: { threadId: string } }>(`select business_os.ask_add_message($1::uuid, $2::jsonb) as r`, [
    OWNER,
    JSON.stringify({ role: "user", body: "How many visitors last week?", scopes: ["traffic", "money"] }),
  ]);
  assert.ok(added.rows[0].r.threadId);
  const scopes = await db.query<{ scopes: string[] }>(`select scopes from business_os.ask_messages`);
  assert.deepEqual(scopes.rows[0].scopes, ["traffic", "money"]);
  await assert.rejects(
    db.query(`select business_os.ask_add_message($1::uuid, $2::jsonb)`, [OWNER, JSON.stringify({ role: "user", body: "x", scopes: ["weather"] })]),
    /scope_invalid/,
  );
});
