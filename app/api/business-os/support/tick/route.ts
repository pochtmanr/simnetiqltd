import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { sendTelegramReminder } from "@/lib/business-os/operations/delivery";
import { syncSupport } from "@/lib/business-os/providers/support-sync";
import { markSupportNotified, supportPending, supportRecipients } from "@/lib/business-os/support/load";
import { pollSupportMailbox } from "@/lib/business-os/support/mailbox";
import { notifySupport } from "@/lib/business-os/support/notify";
import { prepareAndStore } from "@/lib/business-os/support/prepare";
import { jobAuthorized } from "@/lib/business-os/sync/store";

export const dynamic = "force-dynamic";

/** Tickets given a brief and draft in one run; the rest wait for the next one. */
const MAX_PREPARE = 5;

/**
 * Every 5 minutes from simnetiq-cron@support: pull new tickets and later messages from each
 * product, read the users' answers from the support mailbox, prepare a brief and draft for
 * tickets without one, and tell the owners on Telegram once per ticket or new message.
 * Each step stands alone: a failed pull or a missing API key does not stop the alert.
 */
async function tick(request: NextRequest) {
  const secret = process.env.BUSINESS_OS_JOB_SECRET?.trim() || null;
  if (!secret) return jsonError("business_os_unconfigured", 503);
  if (!jobAuthorized(request.headers.get("authorization"), secret)) return jsonError("unauthenticated", 401);

  const sync = await syncSupport().catch(() => ({ outcome: "unavailable" as const, projects: {}, added: 0, skipped: 0 }));
  const mailbox = await pollSupportMailbox().catch(() => ({ outcome: "failed" as const, seen: 0, added: 0, ignored: 0 }));
  let pending: Awaited<ReturnType<typeof supportPending>>;
  try {
    pending = await supportPending(MAX_PREPARE);
  } catch {
    return NextResponse.json({ sync, mailbox, prepared: 0, prepareFailed: 0, messages: 0, error: "unavailable" }, { status: 500 });
  }

  let prepared = 0;
  let prepareFailed = 0;
  let prepareSkipped: string | null = null;
  for (const ticket of pending.prepare) {
    const result = await prepareAndStore(ticket).catch(() => ({ error: "unavailable" as const }));
    if ("error" in result) {
      prepareSkipped = result.error;
      // Without a key no ticket can be prepared: stop asking.
      if (result.error === "ai_unconfigured") break;
    } else if (result.suggestion.status === "ready") prepared += 1;
    else prepareFailed += 1;
  }

  const token = process.env.BUSINESS_OS_TELEGRAM_BOT_TOKEN?.trim() || "";
  const telegram = Boolean(token && process.env.BUSINESS_OS_TELEGRAM_BOT_ID?.trim());
  const messages = await notifySupport(pending.notify, {
    recipients: supportRecipients,
    send: telegram ? (chat, text) => sendTelegramReminder(token, chat, text) : null,
    markNotified: markSupportNotified,
  }).catch(() => 0);

  return NextResponse.json({ sync, mailbox, prepared, prepareFailed, prepareSkipped, messages });
}

export function GET(request: NextRequest) {
  return tick(request);
}

export function POST(request: NextRequest) {
  return tick(request);
}
