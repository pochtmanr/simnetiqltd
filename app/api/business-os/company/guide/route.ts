import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { readGuide } from "@/lib/business-os/company/guides";
import { beginOperationsRead } from "@/lib/business-os/operations/route-guard";

/** The written guide for one checklist document. */
export async function GET(request: NextRequest) {
  const profile = await beginOperationsRead();
  if (profile instanceof NextResponse) return profile;
  const guide = await readGuide(request.nextUrl.searchParams.get("tag") ?? "");
  if (!guide) return jsonError("guide_missing", 404);
  return NextResponse.json({ result: guide });
}
