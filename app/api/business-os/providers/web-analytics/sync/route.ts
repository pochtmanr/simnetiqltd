import { NextRequest, NextResponse } from "next/server";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";
import { syncWebAnalytics } from "@/lib/business-os/providers/web-analytics-sync";

export const dynamic = "force-dynamic";

/** "Sync now" on the Google Analytics & Search Console panel: pulls every configured site now, ignoring the 3-hour spacing. */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request);
  if (profile instanceof NextResponse) return profile;
  const result = await syncWebAnalytics({ force: true });
  return NextResponse.json(result, { status: result.outcome === "failed" ? 502 : 200 });
}
