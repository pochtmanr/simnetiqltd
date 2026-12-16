import { NextRequest, NextResponse } from "next/server";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";
import { syncRequests } from "@/lib/business-os/providers/requests-sync";

export const dynamic = "force-dynamic";

/** "Sync now" on the Requests card: asks every configured product for its gaps and inbox now, ignoring the hourly spacing. */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request);
  if (profile instanceof NextResponse) return profile;
  const result = await syncRequests({ force: true });
  return NextResponse.json(result, { status: result.outcome === "failed" ? 502 : 200 });
}
