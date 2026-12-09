import assert from "node:assert/strict";
import test from "node:test";
import { parseTaskBody, taskErrorCode } from "@/lib/business-os/tasks/body";
import { memberInitials, parseTask } from "@/lib/business-os/tasks/types";

const ID = "00000000-0000-4000-8000-000000000001";

test("maps request fields to save_task payload keys", () => {
  const parsed = parseTaskBody({
    id: ID,
    title: "Pay VAT",
    dueOn: "2026-12-12",
    project: null,
    priority: "high",
    assigneeUserId: ID,
    noteId: "",
    checklist: [{ id: "a1", text: "Check", done: true }, { text: "Send" }],
    recurrence: { freq: "monthly" },
  });
  assert.deepEqual(parsed, {
    payload: {
      id: ID,
      title: "Pay VAT",
      due_on: "2026-12-12",
      project_slug: "",
      priority: "high",
      assignee_user_id: ID,
      note_id: "",
      checklist: [{ id: "a1", text: "Check", done: true }, { text: "Send", done: false }],
      recurrence: { freq: "monthly", interval: 1 },
    },
  });
  assert.deepEqual(parseTaskBody({ recurrence: null }), { payload: { recurrence: null } });
});

test("rejects wrong shapes", () => {
  const bad = { error: "invalid_body" };
  assert.deepEqual(parseTaskBody(null), bad);
  assert.deepEqual(parseTaskBody({ id: "nope" }), bad);
  assert.deepEqual(parseTaskBody({ title: 3 }), bad);
  assert.deepEqual(parseTaskBody({ assigneeUserId: "someone" }), bad);
  assert.deepEqual(parseTaskBody({ checklist: "x" }), bad);
  assert.deepEqual(parseTaskBody({ checklist: Array.from({ length: 51 }, () => ({ text: "x" })) }), bad);
  assert.deepEqual(parseTaskBody({ checklist: [{ text: 1 }] }), bad);
  assert.deepEqual(parseTaskBody({ recurrence: { freq: "hourly" } }), bad);
  assert.deepEqual(parseTaskBody({ recurrence: { freq: "daily", interval: 1.5 } }), bad);
});

test("an email names the person only for MCP", () => {
  assert.deepEqual(parseTaskBody({ assigneeEmail: "a@b.c" }), { payload: {} });
  assert.deepEqual(parseTaskBody({ assigneeEmail: "a@b.c" }, { allowEmail: true }), { payload: { assignee_email: "a@b.c" } });
});

test("task error codes come through, other errors do not", () => {
  assert.equal(taskErrorCode('ERROR: task_priority_invalid (SQLSTATE 22023)'), "task_priority_invalid");
  assert.equal(taskErrorCode("reader_forbidden"), null);
});

test("parseTask fills safe defaults and initials read well", () => {
  const task = parseTask({ id: ID, title: "T", status: "weird", checklist: [{ id: "a", text: "x" }, 5], recurrence: { freq: "daily", interval: 2 } });
  assert.equal(task?.status, "open");
  assert.equal(task?.priority, "none");
  assert.deepEqual(task?.checklist, [{ id: "a", text: "x", done: false }]);
  assert.deepEqual(task?.recurrence, { freq: "daily", interval: 2 });
  assert.equal(parseTask({ title: "no id" }), null);
  assert.equal(memberInitials("roman.p@example.test"), "RP");
  assert.equal(memberInitials("anna@example.test"), "AN");
});
