import "server-only";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { parseProductRequests, type ProductRequests } from "@/lib/business-os/requests/types";

/** Gaps (ranked, with triage) and inbox of one product or all, as `actorId` may read them. Before the migration runs this reads as an error. */
export async function loadRequests(actorId: string, project: string | null = null, maxGaps = 500, maxInbox = 100): Promise<ProductRequests[] | { error: string }> {
  const read = await readFinanceRpc("product_requests", { actor_id: actorId, target_slug: project, max_gaps: maxGaps, max_inbox: maxInbox });
  if ("error" in read) return { error: "unavailable" };
  return parseProductRequests(read.data);
}
