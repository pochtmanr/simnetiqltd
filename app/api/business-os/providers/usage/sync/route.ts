import { NextRequest, NextResponse } from "next/server";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";
import { syncUsage } from "@/lib/business-os/providers/usage-sync";

export const dynamic = "force-dynamic";

/** Asks every configured product for its usage now, ignoring the hourly spacing. */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request);
  if (profile instanceof NextResponse) return profile;
  const result = await syncUsage({ force: true });
  return NextResponse.json(result, { status: result.outcome === "failed" ? 502 : 200 });
}
