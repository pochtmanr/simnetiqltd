import type { TaskWho } from "@/lib/business-os/tasks/group";

export type TaskView = "list" | "board";
export type TaskParams = { view: TaskView; who: TaskWho; task: string | null };

type Search = Record<string, string | string[] | undefined> | URLSearchParams;

function read(params: Search, key: string): string | undefined {
  if (params instanceof URLSearchParams) return params.get(key) ?? undefined;
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

/** `view=board`, `who=mine|agent` and `task=<id>` (opens that task); anything else falls back to the defaults. */
export function parseTaskParams(params: Search): TaskParams {
  const view = read(params, "view") === "board" ? "board" : "list";
  const rawWho = read(params, "who");
  const who: TaskWho = rawWho === "mine" || rawWho === "agent" ? rawWho : "all";
  const task = read(params, "task");
  return { view, who, task: task && /^[0-9a-f-]{36}$/i.test(task) ? task : null };
}

/** The same URL with the task params set, leaving out the defaults. */
export function withTaskParams(href: string, params: TaskParams): string {
  const url = new URL(href, "http://x");
  const set = (key: string, value: string | null) => (value ? url.searchParams.set(key, value) : url.searchParams.delete(key));
  set("view", params.view === "board" ? "board" : null);
  set("who", params.who === "all" ? null : params.who);
  set("task", params.task);
  return `${url.pathname}?${url.searchParams.toString()}`;
}
