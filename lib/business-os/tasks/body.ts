import { isUuid } from "@/lib/business-os/finance/body";
import { TASK_FREQS } from "@/lib/business-os/tasks/types";

/** Request fields → `save_task` payload keys. Each is a string or null (null clears). */
const TEXT_FIELDS = [
  ["title", "title"],
  ["notes", "notes"],
  ["dueOn", "due_on"],
  ["status", "status"],
  ["assignee", "assignee"],
  ["project", "project_slug"],
  ["priority", "priority"],
] as const;

const ID_FIELDS = [
  ["assigneeUserId", "assignee_user_id"],
  ["noteId", "note_id"],
  ["documentId", "document_id"],
] as const;

export type TaskBody = { payload: Record<string, unknown> } | { error: "invalid_body" };

/**
 * Shape checks only; the database checks the content and the organisation.
 * Used by the tasks route and by MCP `tasks_save` (which may also name the person by email).
 */
export function parseTaskBody(input: unknown, options: { allowEmail?: boolean } = {}): TaskBody {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: "invalid_body" };
  const body = input as Record<string, unknown>;
  const payload: Record<string, unknown> = {};
  const bad = { error: "invalid_body" } as const;

  if ("id" in body) {
    if (!isUuid(body.id)) return bad;
    payload.id = body.id;
  }
  for (const [key, column] of TEXT_FIELDS) {
    if (!(key in body)) continue;
    const value = body[key];
    if (value !== null && typeof value !== "string") return bad;
    payload[column] = value ?? "";
  }
  for (const [key, column] of ID_FIELDS) {
    if (!(key in body)) continue;
    const value = body[key];
    if (value === null || value === "") payload[column] = "";
    else if (isUuid(value)) payload[column] = value;
    else return bad;
  }
  if (options.allowEmail && "assigneeEmail" in body) {
    if (typeof body.assigneeEmail !== "string" || body.assigneeEmail.length > 320) return bad;
    payload.assignee_email = body.assigneeEmail;
  }
  if ("checklist" in body) {
    const list = body.checklist;
    if (!Array.isArray(list) || list.length > 50) return bad;
    const items = [];
    for (const item of list) {
      if (!item || typeof item !== "object") return bad;
      const { id, text, done } = item as Record<string, unknown>;
      if ((id !== undefined && typeof id !== "string") || typeof text !== "string" || (done !== undefined && typeof done !== "boolean")) return bad;
      items.push({ ...(id ? { id } : {}), text, done: done === true });
    }
    payload.checklist = items;
  }
  if ("recurrence" in body) {
    const rule = body.recurrence;
    if (rule === null) payload.recurrence = null;
    else {
      if (!rule || typeof rule !== "object") return bad;
      const { freq, interval } = rule as Record<string, unknown>;
      if (!TASK_FREQS.includes(freq as (typeof TASK_FREQS)[number])) return bad;
      if (interval !== undefined && (typeof interval !== "number" || !Number.isInteger(interval))) return bad;
      payload.recurrence = { freq, interval: interval ?? 1 };
    }
  }
  return { payload };
}

/** The database's own `task_*` code from an RPC error, so the UI can say what was wrong. */
export function taskErrorCode(message: string | undefined): string | null {
  return message?.match(/\btask_[a-z_]+\b/)?.[0] ?? null;
}
