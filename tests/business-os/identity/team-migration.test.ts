import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const dir = join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations");
const foundation = readFileSync(join(dir, "20260929120000_identity_foundation.sql"), "utf8");
const team = readFileSync(join(dir, "20261206120000_team.sql"), "utf8");

const ownerId = "11111111-1111-4111-8111-111111111111";
const adminId = "22222222-2222-4222-8222-222222222222";
const newId = "33333333-3333-4333-8333-333333333333";
const hashA = "a".repeat(64);
const hashB = "b".repeat(64);

const preamble = `
  create schema if not exists auth;
  create table if not exists auth.users (id uuid primary key, email text, last_sign_in_at timestamptz);
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  create schema if not exists storage;
  create table if not exists storage.buckets (id text primary key, name text not null, public boolean not null default false);
  create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text not null, name text);
`;

async function setup() {
  const db = new PGlite();
  await db.exec(preamble);
  await db.exec(foundation);
  await db.exec(team);
  await db.exec(`
    insert into auth.users (id, email) values
      ('${ownerId}', 'owner@example.test'), ('${adminId}', 'admin@example.test'), ('${newId}', 'new@example.test');
    select business_os.grant_owner('${ownerId}'::uuid);
    insert into business_os.memberships (organization_id, user_id, role)
    select id, '${adminId}'::uuid, 'admin' from business_os.organizations where slug = 'simnetiq';
  `);
  return db;
}

const one = async <T>(db: PGlite, sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0];

test("only the owner creates invites; a used, cancelled or expired link cannot be used", async () => {
  const db = await setup();
  await assert.rejects(db.query(`select business_os.create_invite($1, 'admin', $2, now() + interval '7 days')`, [adminId, hashA]), /owner_required/);
  await assert.rejects(db.query(`select business_os.create_invite($1, 'owner', $2, now() + interval '7 days')`, [ownerId, hashA]), /invite_role_invalid/);
  await db.query(`select business_os.create_invite($1, 'read_only', $2, now() + interval '7 days')`, [ownerId, hashA]);

  const peek = await one<{ role: string }>(db, `select * from business_os.peek_invite($1)`, [hashA]);
  assert.equal(peek?.role, "read_only");

  const role = await one<{ accept_invite: string }>(db, `select business_os.accept_invite($1, $2)`, [hashA, newId]);
  assert.equal(role?.accept_invite, "read_only");
  await assert.rejects(db.query(`select business_os.accept_invite($1, $2)`, [hashA, newId]), /invite_invalid/);
  assert.equal((await db.query(`select * from business_os.peek_invite($1)`, [hashA])).rows.length, 0);

  const created = await one<{ create_invite: string }>(db, `select business_os.create_invite($1, 'admin', $2, now() + interval '1 day')`, [ownerId, hashB]);
  await db.query(`select business_os.revoke_invite($1, $2)`, [ownerId, created?.create_invite]);
  await assert.rejects(db.query(`select business_os.accept_invite($1, $2)`, [hashB, newId]), /invite_invalid/);
});

test("an invite brings back a removed member with the invite's role and never downgrades the owner", async () => {
  const db = await setup();
  const membership = await one<{ id: string }>(db, `select id from business_os.memberships where user_id = $1`, [adminId]);
  await db.query(`select business_os.revoke_membership($1, $2, 'left')`, [ownerId, membership?.id]);
  await db.query(`select business_os.create_invite($1, 'read_only', $2, now() + interval '7 days')`, [ownerId, hashA]);
  await db.query(`select business_os.accept_invite($1, $2)`, [hashA, adminId]);
  const back = await one<{ role: string; revoked_at: string | null }>(db, `select role, revoked_at from business_os.memberships where user_id = $1`, [adminId]);
  assert.deepEqual(back, { role: "read_only", revoked_at: null });

  await db.query(`select business_os.create_invite($1, 'read_only', $2, now() + interval '7 days')`, [ownerId, hashB]);
  await db.query(`select business_os.accept_invite($1, $2)`, [hashB, ownerId]);
  const owner = await one<{ role: string }>(db, `select role from business_os.memberships where user_id = $1`, [ownerId]);
  assert.equal(owner?.role, "owner");
});

test("everyone sees the team; only the owner sees pending invites; signed-in roles cannot call the functions", async () => {
  const db = await setup();
  await db.query(`select business_os.create_invite($1, 'admin', $2, now() + interval '7 days')`, [ownerId, hashA]);
  const asOwner = await one<{ list_team: { members: { email: string; role: string }[]; invites: unknown[] } }>(db, `select business_os.list_team($1)`, [ownerId]);
  assert.deepEqual(asOwner?.list_team.members.map((member) => member.role), ["owner", "admin"]);
  assert.equal(asOwner?.list_team.invites.length, 1);
  const asAdmin = await one<{ list_team: { members: unknown[]; invites: unknown[] } }>(db, `select business_os.list_team($1)`, [adminId]);
  assert.equal(asAdmin?.list_team.members.length, 2);
  assert.equal(asAdmin?.list_team.invites.length, 0);
  await assert.rejects(db.query(`select business_os.list_team($1)`, [newId]), /membership_missing/);

  const found = await one<{ member_user_by_email: string | null }>(db, `select business_os.member_user_by_email(' ADMIN@example.test ')`);
  assert.equal(found?.member_user_by_email, adminId);
  const outsider = await one<{ member_user_by_email: string | null }>(db, `select business_os.member_user_by_email('new@example.test')`);
  assert.equal(outsider?.member_user_by_email, null);

  await db.exec("begin; set local role authenticated;");
  await assert.rejects(db.query(`select business_os.list_team($1)`, [ownerId]), /permission denied/);
  await db.exec("rollback");
});
