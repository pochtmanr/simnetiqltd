import { NextRequest, NextResponse } from "next/server";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";
import { syncSupport } from "@/lib/business-os/providers/support-sync";

export const dynamic = "force-dynamic";

/** "Sync now" in Support: asks every configured product for new tickets now, ignoring the spacing. Briefs and alerts follow with the next tick. */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request);
  if (profile instanceof NextResponse) return profile;
  const result = await syncSupport({ force: true });
  return NextResponse.json(result, { status: result.outcome === "failed" ? 502 : 200 });
}
