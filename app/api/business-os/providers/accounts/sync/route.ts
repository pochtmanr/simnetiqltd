import { NextRequest, NextResponse } from "next/server";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";
import { syncAccounts } from "@/lib/business-os/providers/accounts-sync";

export const dynamic = "force-dynamic";

/** "Sync now" on the Accounts panel: asks every configured product for its accounts now, ignoring the hourly spacing. */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request);
  if (profile instanceof NextResponse) return profile;
  const result = await syncAccounts({ force: true });
  return NextResponse.json(result, { status: result.outcome === "failed" ? 502 : 200 });
}
