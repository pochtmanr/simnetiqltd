import { NextRequest, NextResponse } from "next/server";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";
import { syncRevenueCat } from "@/lib/business-os/providers/revenuecat-sync";

export const dynamic = "force-dynamic";

/** "Sync now" on the RevenueCat tab: pulls RevenueCat once (about a minute: the charts allow 25 requests a minute), for a signed-in member who may write. */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request);
  if (profile instanceof NextResponse) return profile;
  const result = await syncRevenueCat();
  return NextResponse.json(result, { status: result.outcome === "failed" ? 502 : 200 });
}
