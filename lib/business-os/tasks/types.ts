/** Task shapes shared by the server loader, the API replies and the client store. Safe to import anywhere. */

export const TASK_STATUSES = ["open", "doing", "done", "cancelled"] as const;
export const TASK_PRIORITIES = ["none", "low", "high", "urgent"] as const;
export const TASK_FREQS = ["daily", "weekly", "monthly", "yearly"] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TaskPriority = (typeof TASK_PRIORITIES)[number];
export type TaskFreq = (typeof TASK_FREQS)[number];
export type ChecklistItem = { id: string; text: string; done: boolean };
export type TaskRecurrence = { freq: TaskFreq; interval: number; day?: number };

export type TaskRow = {
  id: string;
  title: string;
  notes: string | null;
  dueOn: string | null;
  status: TaskStatus;
  /** "agent", or "owner" meaning a person: `assigneeUserId`, or nobody when that is null. */
  assignee: "owner" | "agent";
  assigneeUserId: string | null;
  priority: TaskPriority;
  checklist: ChecklistItem[];
  recurrence: TaskRecurrence | null;
  projectSlug: string | null;
  noteId: string | null;
  noteTitle: string | null;
  documentId: string | null;
  documentTitle: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  /** Client only: saved locally, waiting for the server. */
  pending?: boolean;
};

export type TaskMember = { userId: string; email: string; role: string };

export type TaskList = { rows: TaskRow[]; members: TaskMember[] } | { error: string };

const str = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function parseChecklist(value: unknown): ChecklistItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const { id, text, done } = item as Record<string, unknown>;
    return typeof id === "string" && typeof text === "string" ? [{ id, text, done: done === true }] : [];
  });
}

function parseRecurrence(value: unknown): TaskRecurrence | null {
  if (!value || typeof value !== "object") return null;
  const { freq, interval, day } = value as Record<string, unknown>;
  if (!TASK_FREQS.includes(freq as TaskFreq) || typeof interval !== "number") return null;
  return { freq: freq as TaskFreq, interval, ...(typeof day === "number" ? { day } : {}) };
}

/** One task from `task_json`, or null when the shape is not a task. */
export function parseTask(json: unknown): TaskRow | null {
  if (!json || typeof json !== "object") return null;
  const row = json as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.title !== "string") return null;
  return {
    id: row.id,
    title: row.title,
    notes: str(row.notes),
    dueOn: str(row.dueOn),
    status: pick(row.status, TASK_STATUSES, "open"),
    assignee: row.assignee === "agent" ? "agent" : "owner",
    assigneeUserId: str(row.assigneeUserId),
    priority: pick(row.priority, TASK_PRIORITIES, "none"),
    checklist: parseChecklist(row.checklist),
    recurrence: parseRecurrence(row.recurrence),
    projectSlug: str(row.projectSlug),
    noteId: str(row.noteId),
    noteTitle: str(row.noteTitle),
    documentId: str(row.documentId),
    documentTitle: str(row.documentTitle),
    createdAt: str(row.createdAt) ?? "",
    updatedAt: str(row.updatedAt) ?? str(row.createdAt) ?? "",
    completedAt: str(row.completedAt),
  };
}

export function parseTasks(json: unknown): TaskRow[] {
  return Array.isArray(json) ? json.flatMap((row) => parseTask(row) ?? []) : [];
}

export function isClosed(task: Pick<TaskRow, "status">): boolean {
  return task.status === "done" || task.status === "cancelled";
}

export const PRIORITY_RANK: Record<TaskPriority, number> = { none: 0, low: 1, high: 2, urgent: 3 };

/** "roman.p@x" → "RP", "anna@x" → "AN". */
export function memberInitials(email: string): string {
  const local = email.split("@")[0] ?? "";
  const parts = local.split(/[._-]+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : local.slice(0, 2);
  return (letters || "?").toUpperCase();
}

/** A stable palette slot 1..6 for a person. */
export function memberHue(userId: string): number {
  let hash = 0;
  for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return (hash % 6) + 1;
}

/** The name part of an email, for labels: "roman.p@x" → "roman.p". */
export function memberName(email: string): string {
  return email.split("@")[0] || email;
}
