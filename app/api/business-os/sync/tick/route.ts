import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { sendTelegramReminder } from "@/lib/business-os/operations/delivery";
import { runSyncAlerts } from "@/lib/business-os/sync/alerts";
import { alertDeps, jobAuthorized, pruneSyncHistory, readSourceSecret, secretStore } from "@/lib/business-os/sync/store";
import { runSyncTick } from "@/lib/business-os/sync/worker";

export const dynamic = "force-dynamic";

async function tick(request: NextRequest) {
  const secret = process.env.BUSINESS_OS_JOB_SECRET?.trim() || null;
  if (!secret) return jsonError("business_os_unconfigured", 503);
  if (!jobAuthorized(request.headers.get("authorization"), secret)) return jsonError("unauthenticated", 401);
  const workerId = `cronw-${randomBytes(4).toString("hex")}`;
  try {
    const result = await runSyncTick(secretStore(), { workerId, secretFor: readSourceSecret });
    // Housekeeping and alerts ride on the tick; a failure in either must not fail the sync it follows.
    await pruneSyncHistory().catch((error) => console.error(`[business-os sync] ${workerId} prune failed`, error));
    const token = process.env.BUSINESS_OS_TELEGRAM_BOT_TOKEN?.trim() || "";
    const telegram = Boolean(token && process.env.BUSINESS_OS_TELEGRAM_BOT_ID?.trim());
    await runSyncAlerts(alertDeps(new Date(), telegram ? (chat, text) => sendTelegramReminder(token, chat, text) : null)).catch(
      (error) => console.error(`[business-os sync] ${workerId} alerts failed`, error),
    );
    return NextResponse.json(result);
  } catch (error) {
    console.error(`[business-os sync] ${workerId} tick failed`, error);
    return jsonError("unavailable", 500);
  }
}

export function GET(request: NextRequest) {
  return tick(request);
}

export function POST(request: NextRequest) {
  return tick(request);
}
