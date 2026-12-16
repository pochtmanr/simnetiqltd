import { NextRequest, NextResponse } from "next/server";
import { fetchAccountDetail } from "@/lib/business-os/accounts/detail";
import { jsonError } from "@/lib/business-os/auth/http";
import { isUuid } from "@/lib/business-os/finance/body";
import { beginOperationsRead } from "@/lib/business-os/operations/route-guard";

export const dynamic = "force-dynamic";

/** One product account for the account drawer, asked of the product live. Nothing is stored. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ project: string; id: string }> }) {
  const profile = await beginOperationsRead();
  if (profile instanceof NextResponse) return profile;
  const { project, id } = await params;
  if (!isUuid(id)) return jsonError("invalid_body", 400);
  const result = await fetchAccountDetail(project, id);
  if ("error" in result) return jsonError(result.error, result.status);
  return NextResponse.json({ result: result.account }, { headers: { "cache-control": "no-store" } });
}
