import "server-only";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { parseBriefs, type ProjectBrief } from "@/lib/business-os/briefs/types";

/** Product briefs with their open tasks, for one product or all, as `actorId` may read them. */
export async function loadBriefs(actorId: string, project: string | null = null, maxTasks = 10): Promise<ProjectBrief[] | { error: string }> {
  const read = await readFinanceRpc("project_briefs", { actor_id: actorId, target_slug: project, max_tasks: maxTasks });
  if ("error" in read) return { error: "unavailable" };
  return parseBriefs(read.data);
}
