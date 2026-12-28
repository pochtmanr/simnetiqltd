import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { beginOperationsRead } from "@/lib/business-os/operations/route-guard";
import { loadSupportQueue } from "@/lib/business-os/support/load";
import { SUPPORT_VIEWS, type SupportView } from "@/lib/business-os/support/types";

export const dynamic = "force-dynamic";

/** The support queue: `?view=needs_reply|answered|closed|spam|all`, optionally `&project=<slug>`. */
export async function GET(request: NextRequest) {
  const profile = await beginOperationsRead();
  if (profile instanceof NextResponse) return profile;
  const params = request.nextUrl.searchParams;
  const view = params.get("view") ?? "needs_reply";
  const project = params.get("project");
  if (!SUPPORT_VIEWS.includes(view as SupportView) || (project !== null && !/^[a-z0-9-]{1,40}$/.test(project))) return jsonError("invalid_body", 400);
  const queue = await loadSupportQueue(profile.userId, project, view as SupportView);
  if ("error" in queue) return jsonError(queue.error, 500);
  return NextResponse.json({ result: queue }, { headers: { "cache-control": "no-store" } });
}
