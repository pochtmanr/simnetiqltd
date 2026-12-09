import "server-only";
import { userDb } from "@/lib/business-os/brain/read";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { parseTasks, type TaskList, type TaskMember } from "@/lib/business-os/tasks/types";

export type { TaskList, TaskMember, TaskRow } from "@/lib/business-os/tasks/types";

/** Open tasks by due date and priority, then the 100 most recently closed, plus the people they can go to. */
export async function loadTasks(actorId: string, options: { members?: boolean } = {}): Promise<TaskList> {
  const [listed, team] = await Promise.all([
    readFinanceRpc("list_tasks", { actor_id: actorId, include_closed: true }),
    options.members ? readFinanceRpc("list_team", { actor_id: actorId }) : Promise.resolve(null),
  ]);
  if ("error" in listed) return { error: "unavailable" };
  return { rows: parseTasks(listed.data), members: team && "data" in team ? parseMembers(team.data) : [] };
}

function parseMembers(json: unknown): TaskMember[] {
  const members = json && typeof json === "object" ? (json as { members?: unknown }).members : null;
  if (!Array.isArray(members)) return [];
  return members.flatMap((member) => {
    const { userId, email, role } = (member ?? {}) as Record<string, unknown>;
    return typeof userId === "string" && typeof email === "string" ? [{ userId, email, role: typeof role === "string" ? role : "read_only" }] : [];
  });
}

export type AgentActivityRow = { id: string; tool: string; tokenKind: string; summary: string | null; outcome: string; errorCode: string | null; createdAt: string };
export type AgentActivity = { rows: AgentActivityRow[] } | { error: string };

export async function loadAgentActivity(): Promise<AgentActivity> {
  const db = await userDb();
  if (!db) return { error: "unauthenticated" };
  const result = await db
    .from("agent_activity")
    .select("id, tool, token_kind, summary, outcome, error_code, created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (result.error) return { error: "unavailable" };
  return {
    rows: (result.data ?? []).map((row) => ({
      id: String(row.id),
      tool: String(row.tool),
      tokenKind: String(row.token_kind),
      summary: typeof row.summary === "string" ? row.summary : null,
      outcome: String(row.outcome),
      errorCode: typeof row.error_code === "string" ? row.error_code : null,
      createdAt: String(row.created_at),
    })),
  };
}
