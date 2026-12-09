import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { londonDate } from "@/lib/business-os/finance/london";
import { beginFinanceRead } from "@/lib/business-os/finance/route-guard";
import { RC_HISTORY_START } from "@/lib/business-os/providers/revenuecat";
import { loadRc } from "@/lib/business-os/rc/load";
import { rcApps, rcMonthlyCsv, rcValuationExport } from "@/lib/business-os/rc/report";

export const dynamic = "force-dynamic";

/**
 * "Download for valuation" on the RevenueCat tab: every app's whole history.
 * ?format=json (default) has monthly rows, products, countries, stores and the
 * valuation figures; ?format=csv has the monthly rows. ?app=<slug> narrows to one app.
 */
export async function GET(request: NextRequest) {
  const profile = await beginFinanceRead();
  if (profile instanceof NextResponse) return profile;
  const format = request.nextUrl.searchParams.get("format") === "csv" ? "csv" : "json";
  const app = request.nextUrl.searchParams.get("app") || null;
  const today = londonDate(new Date());
  const rc = await loadRc({ from: RC_HISTORY_START, to: today }, today, { days: false });
  if ("error" in rc) return jsonError(rc.error, rc.error === "unauthenticated" ? 401 : 500);
  const apps = rcApps(rc, app);
  if ("error" in apps) return jsonError(apps.error, 400);
  const name = `revenuecat-${app ?? "all-apps"}-${today}`;
  if (format === "csv") {
    return new NextResponse(rcMonthlyCsv(rc, apps.slugs, apps.scope), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"`, "Cache-Control": "no-store" },
    });
  }
  const body = rcValuationExport(rc, apps.slugs, apps.scope, today, new Date().toISOString());
  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.json"`, "Cache-Control": "no-store" },
  });
}
