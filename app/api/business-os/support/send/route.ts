import { NextRequest, NextResponse } from "next/server";
import { jsonError, mapRpcError } from "@/lib/business-os/auth/http";
import { isUuid } from "@/lib/business-os/finance/body";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";
import { sendProductReply } from "@/lib/business-os/support/channel";
import { loadSupportTicket } from "@/lib/business-os/support/load";
import { sendSupportReply } from "@/lib/business-os/support/send";
import { SUPPORT_REPLY_MAX, SUPPORT_TELEGRAM_MAX } from "@/lib/business-os/support/types";

export const dynamic = "force-dynamic";

/**
 * A writer sends a reply on the ticket's channel: by email, or through the product's Telegram bot.
 * Body `{id, body, suggestionId?}`. The attempt is recorded
 * in the thread either way: `sent` marks the ticket answered, `failed` leaves it as it was.
 */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request);
  if (profile instanceof NextResponse) return profile;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  const text = typeof body.body === "string" ? body.body.trim() : "";
  const suggestionId = body.suggestionId === undefined || body.suggestionId === null ? null : body.suggestionId;
  if (!isUuid(body.id) || !text || text.length > SUPPORT_REPLY_MAX || (suggestionId !== null && !isUuid(suggestionId))) return jsonError("invalid_body", 400);
  const detail = await loadSupportTicket(profile.userId, body.id);
  if ("error" in detail) return jsonError(detail.error, detail.error === "support_ticket_missing" ? 404 : 500);

  const { ticket } = detail;
  // A form ticket from an account without a real address cannot be answered by mail.
  if (ticket.channel === "telegram" ? text.length > SUPPORT_TELEGRAM_MAX : !ticket.email) return jsonError(ticket.channel === "telegram" ? "invalid_body" : "support_no_address", 400);
  const sent =
    ticket.channel === "telegram"
      ? await sendProductReply({ project: ticket.project, ticketId: ticket.externalId, body: text })
      : await sendSupportReply({ project: ticket.project, number: ticket.number, to: ticket.email!, body: text });
  const recorded = await readFinanceRpc("support_reply_record", {
    actor_id: profile.userId,
    ticket_id: detail.ticket.id,
    body: text,
    message_id: sent.messageId,
    delivery_state: sent.delivery,
    suggestion_id: suggestionId,
  });
  if ("error" in recorded) {
    // The mail may already be out: say so plainly instead of inviting a second send.
    if (sent.delivery === "sent") return NextResponse.json({ error: "sent_not_recorded" }, { status: 500 });
    return mapRpcError(recorded.error) ?? jsonError("unavailable", 500);
  }
  return NextResponse.json({ result: { delivery: sent.delivery } }, { status: sent.delivery === "sent" ? 200 : 502 });
}
