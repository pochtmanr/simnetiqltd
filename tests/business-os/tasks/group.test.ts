import assert from "node:assert/strict";
import test from "node:test";
import { boardColumns, filterTasks, groupTasks } from "@/lib/business-os/tasks/group";
import { parseTaskParams, withTaskParams } from "@/lib/business-os/tasks/params";
import { parseTask, type TaskRow } from "@/lib/business-os/tasks/types";

const ME = "00000000-0000-4000-8000-000000000001";
let n = 0;
function task(patch: Partial<TaskRow>): TaskRow {
  n += 1;
  return { ...parseTask({ id: `t${n}`, title: `Task ${n}`, createdAt: `2026-12-0${n % 9}T00:00:00Z` })!, assigneeUserId: ME, ...patch };
}

test("groups by date in order, priority first within today", () => {
  const rows = [
    task({ title: "later", dueOn: "2027-01-10" }),
    task({ title: "none" }),
    task({ title: "late", dueOn: "2026-12-01" }),
    task({ title: "today low", dueOn: "2026-12-09", priority: "low" }),
    task({ title: "today urgent", dueOn: "2026-12-09", priority: "urgent" }),
    task({ title: "fri", dueOn: "2026-12-11" }),
    task({ title: "in 7", dueOn: "2026-12-16" }),
    task({ title: "closed", status: "done", completedAt: "2026-12-08T10:00:00Z" }),
    task({ title: "cancelled", status: "cancelled", completedAt: null, updatedAt: "2026-12-07T10:00:00Z" }),
  ];
  const groups = groupTasks(rows, "2026-12-09");
  assert.deepEqual(groups.map((g) => [g.key, g.rows.map((r) => r.title)]), [
    ["overdue", ["late"]],
    ["today", ["today urgent", "today low"]],
    ["week", ["fri", "in 7"]],
    ["later", ["later"]],
    ["nodate", ["none"]],
    ["done", ["closed", "cancelled"]],
  ]);
});

test("filters by person, agent and project", () => {
  const rows = [task({ title: "mine", projectSlug: "doppler" }), task({ title: "agent", assignee: "agent", assigneeUserId: null }), task({ title: "anna", assigneeUserId: "someone" })];
  const titles = (who: "all" | "mine" | "agent", project: string | null = null) => filterTasks(rows, { who, me: ME, project }).map((r) => r.title);
  assert.deepEqual(titles("all"), ["mine", "agent", "anna"]);
  assert.deepEqual(titles("mine"), ["mine"]);
  assert.deepEqual(titles("agent"), ["agent"]);
  assert.deepEqual(titles("all", "doppler"), ["mine"]);
});

test("board columns leave cancelled tasks out", () => {
  const columns = boardColumns([task({ status: "open" }), task({ status: "doing" }), task({ status: "done" }), task({ status: "cancelled" })]);
  assert.deepEqual([columns.open.length, columns.doing.length, columns.done.length], [1, 1, 1]);
});

test("task params read and write with defaults left out", () => {
  const id = "00000000-0000-4000-8000-0000000000aa";
  assert.deepEqual(parseTaskParams({ view: "board", who: "agent", task: id }), { view: "board", who: "agent", task: id });
  assert.deepEqual(parseTaskParams({ view: "grid", who: "x", task: "bad" }), { view: "list", who: "all", task: null });
  assert.equal(withTaskParams("/admin?section=tasks&view=board", { view: "list", who: "mine", task: null }), "/admin?section=tasks&who=mine");
});
