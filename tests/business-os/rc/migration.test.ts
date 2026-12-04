import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations");
// The foundation (organizations, is_active_member), servers (servers_org) and this migration.
const chain = ["20260929120000_identity_foundation.sql", "20261202120000_servers.sql", "20261207120000_revenuecat.sql"];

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
  return db;
}

test("revenuecat migration: commit upserts points, records failures, and state reports the last success", async () => {
  const db = await setup();
  const payload = (body: object) => `select business_os.rc_commit('${JSON.stringify(body)}'::jsonb) as n`;
  const first = await db.query<{ n: number }>(
    payload({ project: "doppler", ok: true, currency: "USD", overview: { mrr: 112.4 }, days: [{ chart: "revenue", segment: "total", day: "2026-12-01", value: 5 }, { chart: "revenue", segment: "app_store", day: "2026-12-01", value: 5 }] }),
  );
  assert.equal(first.rows[0].n, 2);
  await db.query(payload({ project: "doppler", ok: true, currency: "USD", overview: { mrr: 113 }, days: [{ chart: "revenue", segment: "total", day: "2026-12-01", value: 6 }] }));
  const value = await db.query<{ value: string }>(`select value from business_os.rc_daily where segment = 'total'`);
  assert.equal(Number(value.rows[0].value), 6);

  await db.query(payload({ project: "smscode", ok: false, error: "http_403" }));
  const status = await db.query<{ project_slug: string; last_ok_at: string | null; last_error: string | null; overview: Record<string, number> }>(
    `select project_slug, last_ok_at, last_error, overview from business_os.rc_status order by project_slug`,
  );
  assert.equal(status.rows[0].project_slug, "doppler");
  assert.equal(status.rows[0].overview.mrr, 113);
  assert.equal(status.rows[1].last_ok_at, null);
  assert.equal(status.rows[1].last_error, "http_403");

  const state = await db.query<{ s: Record<string, string | null> }>(`select business_os.rc_state() as s`);
  assert.ok(state.rows[0].s.doppler);
  assert.equal(state.rows[0].s.smscode, null);

  await assert.rejects(db.query(payload({ project: "Bad Slug!", ok: true })), /invalid_project/);
});
