import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { Tasks } from "@/components/business-os/admin/tasks/tasks";
import { ToastProvider } from "@/components/business-os/ui/overlay";
import { parseTask, type TaskList, type TaskRow } from "@/lib/business-os/tasks/types";
import { bosStaticMarkup } from "../bos-render";

const ME = "00000000-0000-4000-8000-000000000001";
const ANNA = "00000000-0000-4000-8000-000000000002";
const projects = [{ slug: "doppler", name: "Doppler VPN" }];

function task(id: string, patch: Partial<TaskRow>): TaskRow {
  return { ...parseTask({ id, title: id, createdAt: "2026-12-01T00:00:00Z" })!, assigneeUserId: ME, ...patch };
}

const list: TaskList = {
  members: [
    { userId: ME, email: "roman.p@example.test", role: "owner" },
    { userId: ANNA, email: "anna@example.test", role: "admin" },
  ],
  rows: [
    task("Renew domain", { dueOn: "2026-12-01", priority: "urgent", projectSlug: "doppler" }),
    task("Call accountant", { dueOn: "2026-12-09", status: "doing", assigneeUserId: ANNA, checklist: [{ id: "a", text: "Prep", done: true }, { id: "b", text: "Call", done: false }] }),
    task("Check logs", { assignee: "agent", assigneeUserId: null, recurrence: { freq: "daily", interval: 1 }, dueOn: "2026-12-20" }),
    task("Filed VAT", { status: "done", completedAt: "2026-12-08T10:00:00Z" }),
  ],
};

async function render(search: string, canWrite = true, tasks: TaskList | undefined = list) {
  const element = createElement(
    SearchParamsContext.Provider,
    { value: new URLSearchParams(search) },
    createElement(ToastProvider, null, createElement(Tasks, { tasks, projects, today: "2026-12-09", canWrite, me: ME, project: null })),
  );
  return bosStaticMarkup(element);
}

test("list groups in order with Done folded, quick add and filters for writers", async () => {
  const html = await render("section=tasks");
  const order = ["Overdue", "Today", "Later", "Done"].map((label) => html.indexOf(`<span>${label}</span>`));
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), `group order ${order}`);
  assert.match(html, /<details class="bos-task-group" data-group="done">/);
  assert.match(html, /class="bos-quick-add"/);
  assert.match(html, /aria-pressed="true"[^>]*>All<span class="bos-filter-chip__count bos-num">3</);
  assert.match(html, /data-priority="urgent"/);
  assert.match(html, /1\/2/); // checklist progress
  assert.match(html, />AN</); // Anna's initials
});

test("filters and the board come from the URL", async () => {
  const agent = await render("section=tasks&who=agent");
  assert.match(agent, /Check logs/);
  assert.doesNotMatch(agent, /Renew domain/);
  const board = await render("section=tasks&view=board");
  assert.match(board, /class="bos-board"/);
  assert.match(board, /data-column="doing"/);
});

test("readers see no quick add or check buttons, and a load error says so", async () => {
  const html = await render("section=tasks", false);
  assert.doesNotMatch(html, /bos-quick-add/);
  assert.doesNotMatch(html, /<button[^>]*class="bos-task__check"/);
  assert.match(await render("", true, { error: "unavailable" }), /Tasks could not be loaded/);
});
