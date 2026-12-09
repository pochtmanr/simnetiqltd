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
  "20261108150000_calendar.sql",
  "20261128120000_step_up.sql",
  "20261128130000_document_usage.sql",
  "20261128140000_agent_ops.sql",
].map(read);
const v2 = read("20261209120000_tasks_v2.sql");

const OWNER = "00000000-0000-4000-8000-000000000001";
const ADMIN = "00000000-0000-4000-8000-000000000002";
const READER = "00000000-0000-4000-8000-000000000003";
const OUTSIDER = "00000000-0000-4000-8000-000000000004";

type Task = Record<string, unknown> & { id: string; next?: Task };

let shared: Promise<{ db: PGlite; legacyId: string }> | null = null;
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
      end $$;
      create schema if not exists storage;
      create table if not exists storage.buckets (id text primary key, name text not null, public boolean not null default false, file_size_limit bigint);
      create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text not null, name text);
    `);
    for (const sql of chain) await db.exec(sql);
    await db.exec(`
      insert into auth.users (id, email) values ('${OWNER}', 'roman.p@example.test'), ('${ADMIN}', 'anna@example.test'), ('${READER}', 'r@example.test'), ('${OUTSIDER}', 'x@example.test');
      insert into business_os.memberships (organization_id, user_id, role) select id, '${OWNER}', 'owner' from business_os.organizations where slug = 'simnetiq';
      insert into business_os.memberships (organization_id, user_id, role) select id, '${ADMIN}', 'admin' from business_os.organizations where slug = 'simnetiq';
      insert into business_os.memberships (organization_id, user_id, role) select id, '${READER}', 'read_only' from business_os.organizations where slug = 'simnetiq';
      with other as (insert into business_os.organizations (slug, legal_name, timezone) values ('other', 'Other Ltd', 'Europe/London') returning id)
      insert into business_os.memberships (organization_id, user_id, role) select id, '${OUTSIDER}', 'owner' from other;
    `);
    // A task saved by the old app, before v2.
    const legacy = await call<Task>(db, `select business_os.save_task($1::uuid, $2::jsonb)`, [ADMIN, JSON.stringify({ title: "Legacy task" })]);
    await db.exec(v2);
    return { db, legacyId: legacy.id };
  })();
  return shared;
}

async function call<T>(db: PGlite, sql: string, params: unknown[] = []): Promise<T> {
  return Object.values((await db.query<Record<string, T>>(sql, params)).rows[0])[0];
}

async function setup() {
  const { db, legacyId } = await database();
  const save = (actor: string, payload: unknown) => call<Task>(db, `select business_os.save_task($1::uuid, $2::jsonb)`, [actor, JSON.stringify(payload)]);
  const list = (actor: string, closed = true) => call<Task[]>(db, `select business_os.list_tasks($1::uuid, $2)`, [actor, closed]);
  const nextDue = (due: string, rule: unknown, after: string) => call<string>(db, `select business_os.next_task_due($1::date, $2::jsonb, $3::date)::text`, [due, JSON.stringify(rule), after]);
  return { db, legacyId, save, list, nextDue };
}

test("legacy owner tasks get the organisation owner as the person", async () => {
  const { legacyId, list } = await setup();
  const legacy = (await list(OWNER)).find((task) => task.id === legacyId);
  assert.equal(legacy?.assignee, "owner");
  assert.equal(legacy?.assigneeUserId, OWNER);
  assert.deepEqual([legacy?.priority, legacy?.checklist, legacy?.recurrence], ["none", [], null]);
});

test("assignees: creator by default, a member, the agent, by email, never an outsider", async () => {
  const { save } = await setup();
  const mine = await save(ADMIN, { title: "Mine" });
  assert.deepEqual([mine.assignee, mine.assigneeUserId], ["owner", ADMIN]);
  const toOwner = await save(ADMIN, { id: mine.id, assignee_user_id: OWNER });
  assert.equal(toOwner.assigneeUserId, OWNER);
  const agent = await save(ADMIN, { id: mine.id, assignee: "agent" });
  assert.deepEqual([agent.assignee, agent.assigneeUserId], ["agent", null]);
  const byEmail = await save(ADMIN, { id: mine.id, assignee_email: "ANNA@example.test" });
  assert.deepEqual([byEmail.assignee, byEmail.assigneeUserId], ["owner", ADMIN]);
  const legacyOwner = await save(ADMIN, { id: mine.id, assignee: "owner" });
  assert.equal(legacyOwner.assigneeUserId, OWNER);
  const unassigned = await save(ADMIN, { id: mine.id, assignee_user_id: "" });
  assert.deepEqual([unassigned.assignee, unassigned.assigneeUserId], ["owner", null]);
  await assert.rejects(save(ADMIN, { id: mine.id, assignee_user_id: OUTSIDER }), /task_assignee_invalid/);
  await assert.rejects(save(ADMIN, { id: mine.id, assignee_user_id: "nope" }), /task_assignee_invalid/);
  await assert.rejects(save(ADMIN, { id: mine.id, assignee_email: "x@example.test" }), /task_assignee_invalid/);
});

test("priority and checklist are validated and normalised", async () => {
  const { save } = await setup();
  const task = await save(OWNER, { title: "Launch", priority: "urgent", checklist: [{ id: "a1", text: " Write copy ", done: true }, { text: "Ship" }] });
  assert.equal(task.priority, "urgent");
  const items = task.checklist as { id: string; text: string; done: boolean }[];
  assert.deepEqual(items[0], { id: "a1", text: "Write copy", done: true });
  assert.equal(items[1].text, "Ship");
  assert.equal(items[1].done, false);
  assert.match(items[1].id, /^[a-z0-9]{1,16}$/);
  await assert.rejects(save(OWNER, { id: task.id, priority: "meh" }), /task_priority_invalid/);
  await assert.rejects(save(OWNER, { id: task.id, checklist: "x" }), /task_checklist_invalid/);
  await assert.rejects(save(OWNER, { id: task.id, checklist: [{ text: "" }] }), /task_checklist_invalid/);
  await assert.rejects(save(OWNER, { id: task.id, checklist: [{ id: "BAD ID", text: "x" }] }), /task_checklist_invalid/);
  await assert.rejects(save(OWNER, { id: task.id, checklist: Array.from({ length: 51 }, (_, i) => ({ text: `i${i}` })) }), /task_checklist_invalid/);
});

test("next_task_due keeps the day of month and steps past the given date", async () => {
  const { nextDue } = await setup();
  const monthly = { freq: "monthly", interval: 1, day: 31 };
  assert.equal(await nextDue("2027-01-31", monthly, "2027-01-31"), "2027-02-28");
  assert.equal(await nextDue("2027-02-28", monthly, "2027-02-28"), "2027-03-31");
  assert.equal(await nextDue("2026-12-01", { freq: "daily", interval: 1 }, "2026-12-09"), "2026-12-10");
  assert.equal(await nextDue("2026-12-09", { freq: "weekly", interval: 2 }, "2026-12-01"), "2026-12-23");
  assert.equal(await nextDue("2024-02-29", { freq: "yearly", interval: 1, day: 29 }, "2024-02-29"), "2025-02-28");
  assert.equal(await nextDue("2026-11-15", { freq: "monthly", interval: 3, day: 15 }, "2026-11-15"), "2027-02-15");
  // Years overdue still closes: days and weeks jump instead of stepping.
  assert.equal(await nextDue("2020-01-01", { freq: "daily", interval: 1 }, "2026-12-09"), "2026-12-10");
  assert.equal(await nextDue("2020-01-01", { freq: "weekly", interval: 1 }, "2026-12-09"), "2026-12-16");
});

test("completing a repeating task creates the next one once, with the checklist reset", async () => {
  const { save, list } = await setup();
  await assert.rejects(save(OWNER, { title: "No date", recurrence: { freq: "daily", interval: 1 } }), /task_recurrence_invalid/);
  await assert.rejects(save(OWNER, { title: "Bad", due_on: "2026-12-09", recurrence: { freq: "hourly", interval: 1 } }), /task_recurrence_invalid/);
  await assert.rejects(save(OWNER, { title: "Bad", due_on: "2026-12-09", recurrence: { freq: "daily", interval: 0 } }), /task_recurrence_invalid/);

  const task = await save(OWNER, { title: "Pay VAT", due_on: "2099-01-31", recurrence: { freq: "monthly", interval: 1 }, checklist: [{ id: "c1", text: "Check", done: true }] });
  assert.deepEqual(task.recurrence, { freq: "monthly", interval: 1, day: 31 });
  await assert.rejects(save(OWNER, { id: task.id, due_on: "" }), /task_recurrence_invalid/);

  const done = await save(OWNER, { id: task.id, status: "done" });
  assert.equal(done.status, "done");
  const next = done.next;
  assert.ok(next);
  assert.deepEqual([next.dueOn, next.status, next.recurredFrom, next.title], ["2099-02-28", "open", task.id, "Pay VAT"]);
  assert.deepEqual(next.checklist, [{ id: "c1", text: "Check", done: false }]);

  await save(OWNER, { id: task.id, status: "open" });
  const again = await save(OWNER, { id: task.id, status: "done" });
  assert.equal(again.next, undefined);
  assert.equal((await list(OWNER)).filter((row) => row.recurredFrom === task.id).length, 1);

  const moved = await save(OWNER, { id: next.id, due_on: "2099-03-20" });
  assert.equal(moved.recurrence.day, 20);
  assert.equal((await save(OWNER, { id: next.id, status: "done" })).next.dueOn, "2099-04-20");

  const cleared = await save(OWNER, { id: next.id, recurrence: null });
  assert.equal(cleared.recurrence, null);
});

test("links to a note or file stay inside the organisation and clear when it is deleted", async () => {
  const { db, save } = await setup();
  const ids = await db.query<{ kind: string; id: string }>(`
    with org as (select id from business_os.organizations where slug = 'simnetiq'),
         other as (select id from business_os.organizations where slug = 'other'),
         n1 as (insert into business_os.notes (organization_id, title) select id, 'VAT notes' from org returning id),
         n2 as (insert into business_os.notes (organization_id, title) select id, 'Their note' from other returning id),
         d1 as (insert into business_os.documents (organization_id, origin, title, folder, tags, upload_status, object_path, checksum_sha256, mime_type, byte_size, created_by)
                select id, 'central', 'VAT return', 'Finance', array[]::text[], 'stored', 'org/vat', repeat('c', 64), 'application/pdf', 10, '${OWNER}' from org returning id)
    select 'note' as kind, id from n1 union all select 'theirs', id from n2 union all select 'doc', id from d1
  `);
  const id = (kind: string) => ids.rows.find((row) => row.kind === kind)!.id;
  const task = await save(OWNER, { title: "File VAT", note_id: id("note"), document_id: id("doc") });
  assert.deepEqual([task.noteTitle, task.documentTitle], ["VAT notes", "VAT return"]);
  await assert.rejects(save(OWNER, { id: task.id, note_id: id("theirs") }), /task_link_invalid/);
  await assert.rejects(save(OWNER, { id: task.id, document_id: "nope" }), /task_link_invalid/);
  await db.query(`delete from business_os.notes where id = $1`, [id("note")]);
  const after = await save(OWNER, { id: task.id, title: "File VAT return" });
  assert.deepEqual([after.noteId, after.documentId], [null, id("doc")]);
  assert.equal((await save(OWNER, { id: task.id, document_id: "" })).documentId, null);
});

test("list puts open tasks first by date then priority, readers can list, outsiders see nothing", async () => {
  const { save, list } = await setup();
  await save(OWNER, { title: "Z low", due_on: "2030-01-01", priority: "low" });
  await save(OWNER, { title: "Z urgent", due_on: "2030-01-01", priority: "urgent" });
  const titles = (await list(READER, false)).map((task) => task.title);
  assert.ok(titles.indexOf("Z urgent") < titles.indexOf("Z low"));
  assert.ok((await list(READER, false)).every((task) => task.status === "open" || task.status === "doing"));
  assert.equal((await list(OUTSIDER)).length, 0);
  await assert.rejects(save(READER, { title: "x" }), /reader_forbidden/);
});

test("the new functions are not callable by signed-in users directly", async () => {
  const { db } = await setup();
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${OWNER}';`);
  try {
    await assert.rejects(db.exec(`select business_os.next_task_due('2026-12-01', '{"freq":"daily","interval":1}', '2026-12-01')`), /permission denied/);
    await assert.rejects(db.exec(`select business_os.save_task('${OWNER}', '{"title":"x"}')`), /permission denied/);
  } finally {
    await db.exec(`reset role; reset request.jwt.claim.sub;`);
  }
});
