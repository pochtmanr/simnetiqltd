import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (name: string) => readFileSync(join(root, "supabase/business-os/migrations", name), "utf8");
const chain = [
  "20260929120000_identity_foundation.sql",
  "20260929150000_finance_core.sql",
  "20260929180000_project_pulls.sql",
  "20260929210000_reconciliation.sql",
  "20260929240000_documents_registry.sql",
  "20261108120000_files_folders.sql",
  "20261108130000_brain.sql",
  "20261108140000_bank.sql",
  "20261128180000_google_drive.sql",
].map(read);

const OWNER = "00000000-0000-4000-8000-000000000001";
const ADMIN = "00000000-0000-4000-8000-000000000002";
const READER = "00000000-0000-4000-8000-000000000003";
const SEALED = "v1.aaaa.bbbb.cccc";
const SHA = "a".repeat(64);
const OTHER_SHA = "b".repeat(64);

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
    end $$;
    create schema if not exists storage;
    create table if not exists storage.buckets (id text primary key, name text not null, public boolean not null default false, file_size_limit bigint);
    create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text not null, name text);
  `);
  for (const sql of chain) await db.exec(sql);
  await db.exec(`
    insert into auth.users (id, email) values ('${OWNER}', 'o@example.test'), ('${ADMIN}', 'a@example.test'), ('${READER}', 'r@example.test');
    insert into business_os.memberships (organization_id, user_id, role) select id, '${OWNER}', 'owner' from business_os.organizations;
    insert into business_os.memberships (organization_id, user_id, role) select id, '${ADMIN}', 'admin' from business_os.organizations;
    insert into business_os.memberships (organization_id, user_id, role) select id, '${READER}', 'read_only' from business_os.organizations;
  `);
  return db;
}

async function store(db: PGlite, title: string, checksum: string): Promise<string> {
  const made = await db.query<{ r: { id: string } }>(`select business_os.register_upload($1, $2::jsonb) as r`, [ADMIN, JSON.stringify({ title, mime_type: "application/pdf", byte_size: 10 })]);
  const id = made.rows[0].r.id;
  await db.query(`select business_os.complete_upload($1, $2, $3, 'application/pdf', 10)`, [ADMIN, id, checksum]);
  return id;
}

const duplicate = async (db: PGlite, actor: string, checksum: string | null, source: string | null, ref: string | null) =>
  (await db.query<{ id: string | null }>(`select business_os.find_document_duplicate($1, $2, $3, $4) as id`, [actor, checksum, source, ref])).rows[0].id;

test("drive migration: a Google token is stored beside the bank's and read back by writers only", async () => {
  const db = await setup();
  await db.query(`select business_os.save_provider_token($1, 'revolut', $2)`, [OWNER, SEALED]);
  await db.query(`select business_os.save_provider_token($1, 'google_drive', $2)`, [OWNER, "v1.dddd.eeee.ffff"]);
  await assert.rejects(() => db.query(`select business_os.save_provider_token($1, 'dropbox', $2)`, [OWNER, SEALED]), /provider_tokens_provider_check/);
  await assert.rejects(() => db.query(`select business_os.save_provider_token($1, 'google_drive', $2)`, [ADMIN, SEALED]), /owner_required/);

  const token = (actor: string, provider: string) => db.query<{ sealed: string | null }>(`select business_os.provider_token_for($1, $2) as sealed`, [actor, provider]);
  assert.equal((await token(ADMIN, "google_drive")).rows[0].sealed, "v1.dddd.eeee.ffff");
  assert.equal((await token(OWNER, "revolut")).rows[0].sealed, SEALED);
  await assert.rejects(() => token(READER, "google_drive"), /reader_forbidden/);
  // The bank sync still sees only its own provider.
  assert.equal((await db.query(`select 1 from business_os.provider_sync_state('revolut')`)).rows.length, 1);

  await db.query(`select business_os.disconnect_provider($1, 'google_drive')`, [OWNER]);
  assert.equal((await token(ADMIN, "google_drive")).rows[0].sealed, null);
  assert.equal((await token(OWNER, "revolut")).rows[0].sealed, SEALED);
  await db.close();
});

test("drive migration: an import is marked, and found again by Drive id or by checksum", async () => {
  const db = await setup();
  const first = await store(db, "Invoice.pdf", SHA);
  assert.equal(await duplicate(db, ADMIN, null, "google_drive", "drive-1"), null);
  assert.equal(await duplicate(db, ADMIN, null, null, null), null);

  await db.query(`select business_os.mark_document_import($1, $2, 'google_drive', 'drive-1')`, [ADMIN, first]);
  const row = await db.query<{ import_source: string; import_ref: string }>(`select import_source, import_ref from business_os.documents where id = $1`, [first]);
  assert.deepEqual(row.rows[0], { import_source: "google_drive", import_ref: "drive-1" });

  assert.equal(await duplicate(db, ADMIN, null, "google_drive", "drive-1"), first);
  assert.equal(await duplicate(db, OWNER, OTHER_SHA, "google_drive", "drive-1"), first);
  assert.equal(await duplicate(db, ADMIN, SHA, null, null), first);
  assert.equal(await duplicate(db, ADMIN, SHA, "google_drive", "drive-2"), first);
  assert.equal(await duplicate(db, ADMIN, OTHER_SHA, "google_drive", "drive-2"), null);

  // An upload that never finished is not a duplicate of anything.
  await db.query(`select business_os.register_upload($1, '{"title":"Pending"}'::jsonb)`, [ADMIN]);
  assert.equal(await duplicate(db, ADMIN, OTHER_SHA, null, null), null);

  await assert.rejects(() => duplicate(db, READER, SHA, null, null), /reader_forbidden/);
  await assert.rejects(() => db.query(`select business_os.mark_document_import($1, $2, 'google_drive', 'drive-9')`, [READER, first]), /reader_forbidden/);
  await assert.rejects(() => db.query(`select business_os.mark_document_import($1, gen_random_uuid(), 'google_drive', 'drive-9')`, [ADMIN]), /document_missing/);
  await db.close();
});

test("drive migration: import columns are set together and only to a known source", async () => {
  const db = await setup();
  const doc = await store(db, "Notes.pdf", SHA);
  const mark = (source: string | null, ref: string | null) => db.query(`select business_os.mark_document_import($1, $2, $3, $4)`, [ADMIN, doc, source, ref]);
  await assert.rejects(() => mark("google_drive", null), /documents_import_pair_check/);
  await assert.rejects(() => mark(null, "drive-1"), /documents_import_pair_check/);
  await assert.rejects(() => mark("dropbox", "drive-1"), /documents_import_source_check/);
  await assert.rejects(() => mark("google_drive", "bad id/../x"), /documents_import_ref_check/);
  await mark("google_drive", "1AbC_d-9");

  const indexes = await db.query<{ indexname: string }>(
    `select indexname from pg_indexes where schemaname = 'business_os' and indexname in ('documents_org_checksum_idx', 'documents_org_import_idx') order by indexname`,
  );
  assert.deepEqual(indexes.rows.map((row) => row.indexname), ["documents_org_checksum_idx", "documents_org_import_idx"]);
  await db.close();
});

test("drive migration: new functions are not callable by api roles", async () => {
  const db = await setup();
  const grants = await db.query<{ name: string; anon: boolean; authenticated: boolean; service: boolean }>(`
    select p.proname as name,
      has_function_privilege('anon', p.oid, 'execute') as anon,
      has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
      has_function_privilege('service_role', p.oid, 'execute') as service
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'business_os' and p.proname in ('provider_token_for', 'find_document_duplicate', 'mark_document_import')`);
  assert.equal(grants.rows.length, 3);
  for (const row of grants.rows) assert.deepEqual([row.anon, row.authenticated, row.service], [false, false, true], row.name);
  await db.close();
});
