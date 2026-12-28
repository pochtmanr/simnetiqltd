import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { syncAccounts } from "@/lib/business-os/providers/accounts-sync";
import { syncRevenueCat } from "@/lib/business-os/providers/revenuecat-sync";
import { syncRequests } from "@/lib/business-os/providers/requests-sync";
import { syncSupport } from "@/lib/business-os/providers/support-sync";
import { syncRevolut } from "@/lib/business-os/providers/revolut-connect";
import { syncUsage } from "@/lib/business-os/providers/usage-sync";
import { syncWebAnalytics } from "@/lib/business-os/providers/web-analytics-sync";
import { jobAuthorized } from "@/lib/business-os/sync/store";

export const dynamic = "force-dynamic";

/**
 * Pulls every direct provider. Each provider runs on its own and records its
 * own run, so one failing never blocks the others.
 */
async function tick(request: NextRequest) {
  const secret = process.env.BUSINESS_OS_JOB_SECRET?.trim() || null;
  if (!secret) return jsonError("business_os_unconfigured", 503);
  if (!jobAuthorized(request.headers.get("authorization"), secret)) return jsonError("unauthenticated", 401);
  // Support tickets have their own 5-minute tick; pulling them here too keeps them arriving if that timer is not installed.
  const [revolut, revenuecat, web, accounts, usage, requests, support] = await Promise.allSettled([syncRevolut(), syncRevenueCat(), syncWebAnalytics(), syncAccounts(), syncUsage(), syncRequests(), syncSupport()]);
  return NextResponse.json({
    revolut: revolut.status === "fulfilled" ? revolut.value : { outcome: "unavailable", rows: 0 },
    revenuecat: revenuecat.status === "fulfilled" ? revenuecat.value : { outcome: "unavailable", rows: 0 },
    web: web.status === "fulfilled" ? web.value : { outcome: "unavailable", sites: {} },
    accounts: accounts.status === "fulfilled" ? accounts.value : { outcome: "unavailable", projects: {} },
    usage: usage.status === "fulfilled" ? usage.value : { outcome: "unavailable", projects: {} },
    requests: requests.status === "fulfilled" ? requests.value : { outcome: "unavailable", projects: {} },
    support: support.status === "fulfilled" ? support.value : { outcome: "unavailable", projects: {} },
  });
}

export function GET(request: NextRequest) {
  return tick(request);
}

export function POST(request: NextRequest) {
  return tick(request);
}
