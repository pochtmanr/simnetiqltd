/** A product's priorities brief and its most pressing open tasks. Pure: safe to import anywhere. */

export const BRIEF_MAX_CHARS = 20000;
export const BRIEF_SAVE_ERRORS = ["brief_too_long", "project_missing"] as const;

export type BriefTask = { title: string; status: string; priority: string; dueOn: string | null; assignee: string };
export type ProjectBrief = { project: string; name: string; briefMd: string; updatedAt: string | null; openTasks: BriefTask[] };

const str = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** Reads the project_briefs RPC result, skipping anything malformed. */
export function parseBriefs(json: unknown): ProjectBrief[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((item) => {
    const row = (item ?? {}) as Record<string, unknown>;
    const project = str(row.project);
    if (!project) return [];
    const tasks = Array.isArray(row.openTasks) ? row.openTasks : [];
    return [
      {
        project,
        name: str(row.name) ?? project,
        briefMd: str(row.briefMd) ?? "",
        updatedAt: str(row.updatedAt),
        openTasks: tasks.flatMap((task) => {
          const t = (task ?? {}) as Record<string, unknown>;
          const title = str(t.title);
          return title ? [{ title, status: str(t.status) ?? "open", priority: str(t.priority) ?? "none", dueOn: str(t.dueOn), assignee: str(t.assignee) ?? "owner" }] : [];
        }),
      },
    ];
  });
}

function taskLine(task: BriefTask): string {
  const facts = [task.priority !== "none" ? `priority ${task.priority}` : null, task.status === "doing" ? "in progress" : null, task.dueOn ? `due ${task.dueOn}` : null, task.assignee === "agent" ? "for the agent" : null].filter(Boolean);
  return `- ${task.title}${facts.length ? ` (${facts.join(", ")})` : ""}`;
}

/** The text Ask is given: one block per product, its brief as written, then its open tasks. */
export function briefsAskText(briefs: ProjectBrief[]): string {
  return briefs
    .map((brief) => {
      const parts = [`## ${brief.name} (${brief.project})`];
      parts.push(brief.briefMd ? `Priorities brief${brief.updatedAt ? `, last edited ${brief.updatedAt.slice(0, 10)}` : ""}:\n${brief.briefMd}` : "No priorities brief written yet.");
      if (brief.openTasks.length) parts.push(`Most pressing open tasks:\n${brief.openTasks.map(taskLine).join("\n")}`);
      return parts.join("\n\n");
    })
    .join("\n\n");
}
