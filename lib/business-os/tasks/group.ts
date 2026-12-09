import { addDays } from "@/lib/business-os/calendar/dates";
import { PRIORITY_RANK, isClosed, type TaskRow } from "@/lib/business-os/tasks/types";

export const TASK_GROUPS = ["overdue", "today", "week", "later", "nodate", "done"] as const;
export type TaskGroup = (typeof TASK_GROUPS)[number];
export type TaskWho = "all" | "mine" | "agent";

/** Most urgent first, then the earliest date, then the newest. */
export function compareTasks(a: TaskRow, b: TaskRow): number {
  return (
    PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] ||
    (a.dueOn ?? "9999-12-31").localeCompare(b.dueOn ?? "9999-12-31") ||
    b.createdAt.localeCompare(a.createdAt)
  );
}

const byClosedAt = (a: TaskRow, b: TaskRow) => (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt);

export function taskGroup(task: TaskRow, today: string): TaskGroup {
  if (isClosed(task)) return "done";
  if (!task.dueOn) return "nodate";
  if (task.dueOn < today) return "overdue";
  if (task.dueOn === today) return "today";
  if (task.dueOn <= addDays(today, 7)) return "week";
  return "later";
}

/** Non-empty groups in display order. */
export function groupTasks(rows: TaskRow[], today: string): { key: TaskGroup; rows: TaskRow[] }[] {
  const groups = new Map<TaskGroup, TaskRow[]>(TASK_GROUPS.map((key) => [key, []]));
  for (const task of rows) groups.get(taskGroup(task, today))!.push(task);
  return TASK_GROUPS.flatMap((key) => {
    const list = groups.get(key)!;
    if (!list.length) return [];
    // Within "today" and "overdue" the date matters less than priority; elsewhere date first.
    list.sort(key === "done" ? byClosedAt : key === "week" || key === "later" ? (a, b) => (a.dueOn ?? "").localeCompare(b.dueOn ?? "") || compareTasks(a, b) : compareTasks);
    return [{ key, rows: list }];
  });
}

export function filterTasks(rows: TaskRow[], filter: { who: TaskWho; me: string; project: string | null }): TaskRow[] {
  return rows.filter((task) => {
    if (filter.project && task.projectSlug !== filter.project) return false;
    if (filter.who === "agent") return task.assignee === "agent";
    if (filter.who === "mine") return task.assignee !== "agent" && task.assigneeUserId === filter.me;
    return true;
  });
}

export const BOARD_COLUMNS = ["open", "doing", "done"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

/** To do / In progress / Done. Cancelled tasks are left off the board. */
export function boardColumns(rows: TaskRow[]): Record<BoardColumn, TaskRow[]> {
  const columns: Record<BoardColumn, TaskRow[]> = { open: [], doing: [], done: [] };
  for (const task of rows) if (task.status !== "cancelled") columns[task.status].push(task);
  columns.open.sort(compareTasks);
  columns.doing.sort(compareTasks);
  columns.done.sort(byClosedAt);
  return columns;
}
