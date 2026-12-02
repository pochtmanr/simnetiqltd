import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { sendTelegramReminder } from "@/lib/business-os/operations/delivery";
import { serversDeps } from "@/lib/business-os/servers/collect";
import { runServersTick } from "@/lib/business-os/servers/tick";
import { jobAuthorized } from "@/lib/business-os/sync/store";

export const dynamic = "force-dynamic";

/** Every 5 minutes from simnetiq-cron@servers: read Azure, store, raise or close incidents, tell Telegram. */
async function tick(request: NextRequest) {
  const secret = process.env.BUSINESS_OS_JOB_SECRET?.trim() || null;
  if (!secret) return jsonError("business_os_unconfigured", 503);
  if (!jobAuthorized(request.headers.get("authorization"), secret)) return jsonError("unauthenticated", 401);
  const token = process.env.BUSINESS_OS_TELEGRAM_BOT_TOKEN?.trim() || "";
  const telegram = Boolean(token && process.env.BUSINESS_OS_TELEGRAM_BOT_ID?.trim());
  try {
    const result = await runServersTick(serversDeps(new Date(), telegram ? (chat, text) => sendTelegramReminder(token, chat, text) : null));
    // A failed Azure read is recorded and alerted on by the tick itself; the job still succeeded.
    return NextResponse.json(result);
  } catch {
    return jsonError("unavailable", 500);
  }
}

export function GET(request: NextRequest) {
  return tick(request);
}

export function POST(request: NextRequest) {
  return tick(request);
}
