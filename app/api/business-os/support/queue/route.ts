import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { beginOperationsRead } from "@/lib/business-os/operations/route-guard";
import { loadSupportQueue } from "@/lib/business-os/support/load";
import { SUPPORT_SEARCH_MAX, SUPPORT_SORTS, SUPPORT_VIEWS, type SupportSort, type SupportView } from "@/lib/business-os/support/types";

export const dynamic = "force-dynamic";

/** The support queue: `?view=needs_reply|snoozed|answered|closed|spam|all`, optionally `&project=<slug>`, `&search=<words>` and `&sort=recent|oldest`. */
export async function GET(request: NextRequest) {
  const profile = await beginOperationsRead();
  if (profile instanceof NextResponse) return profile;
  const params = request.nextUrl.searchParams;
  const view = params.get("view") ?? "needs_reply";
  const project = params.get("project");
  const search = params.get("search")?.trim() ?? "";
  const sort = params.get("sort") ?? "recent";
  if (!SUPPORT_VIEWS.includes(view as SupportView) || (project !== null && !/^[a-z0-9-]{1,40}$/.test(project)) || search.length > SUPPORT_SEARCH_MAX || !SUPPORT_SORTS.includes(sort as SupportSort)) return jsonError("invalid_body", 400);
  const queue = await loadSupportQueue(profile.userId, project, view as SupportView, 200, { search, sort: sort as SupportSort });
  if ("error" in queue) return jsonError(queue.error, 500);
  return NextResponse.json({ result: queue }, { headers: { "cache-control": "no-store" } });
}
