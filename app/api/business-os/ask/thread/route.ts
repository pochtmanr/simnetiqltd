import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { askError } from "@/lib/business-os/ask/http";
import { getThread } from "@/lib/business-os/ask/store";
import { isUuid } from "@/lib/business-os/finance/body";
import { beginOperationsRead } from "@/lib/business-os/operations/route-guard";

/** One Ask thread with its messages. */
export async function GET(request: NextRequest) {
  const profile = await beginOperationsRead();
  if (profile instanceof NextResponse) return profile;
  const id = request.nextUrl.searchParams.get("id");
  if (!isUuid(id)) return jsonError("invalid_body", 400);
  const result = await getThread(profile.userId, id);
  if ("error" in result) return askError(result.error);
  return NextResponse.json({ result: result.data }, { headers: { "cache-control": "no-store" } });
}
