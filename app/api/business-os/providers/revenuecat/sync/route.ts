import { NextRequest, NextResponse } from "next/server";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";
import { syncRevenueCat } from "@/lib/business-os/providers/revenuecat-sync";

export const dynamic = "force-dynamic";

/** "Sync now" on the RC Subscriptions tab: pulls RevenueCat once, for a signed-in member who may write. */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request);
  if (profile instanceof NextResponse) return profile;
  const result = await syncRevenueCat();
  return NextResponse.json(result, { status: result.outcome === "failed" ? 502 : 200 });
}
