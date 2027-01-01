import { ticketNumber } from "@/lib/business-os/support/types";

/** Telegram text for a new support ticket, and the run that tells the owners once per ticket. */

export const SUPPORT_LINK = "https://simnetiq.com/admin?section=support";

export type SupportAlert = { id: string; project: string; number: number; category: string; plan: string | null; preview: string | null; /** The user wrote again on a ticket already answered. */ followUp?: boolean };

export function supportAlertText(ticket: SupportAlert): string {
  const preview = (ticket.preview ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  return [
    `${ticket.followUp ? "New message on support ticket" : "New support ticket"} ${ticketNumber(ticket.project, ticket.number)} (${ticket.project})`,
    `Category: ${ticket.category.replace(/_/g, " ")} · Plan: ${ticket.plan ?? "none"}`,
    preview,
    `${SUPPORT_LINK}&ticket=${ticket.id}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export type SupportNotifyDeps = {
  /** Telegram chats of the owner and admins. */
  recipients(): Promise<string[]>;
  /** Null when Telegram is not configured: tickets stay unannounced and are told once it is. */
  send: ((chatId: string, text: string) => Promise<"sent" | "failed" | "ambiguous">) | null;
  markNotified(ids: string[]): Promise<void>;
};

/** Tells every owner chat about each ticket. A ticket counts as told when at least one chat did not plainly fail. Returns messages sent. */
export async function notifySupport(tickets: SupportAlert[], deps: SupportNotifyDeps): Promise<number> {
  if (!deps.send || tickets.length === 0) return 0;
  const recipients = await deps.recipients();
  if (recipients.length === 0) return 0;
  let sent = 0;
  const told: string[] = [];
  for (const ticket of tickets) {
    const text = supportAlertText(ticket);
    const outcomes = await Promise.all(recipients.map((chat) => deps.send!(chat, text)));
    if (outcomes.some((outcome) => outcome !== "failed")) told.push(ticket.id);
    sent += outcomes.filter((outcome) => outcome === "sent").length;
  }
  if (told.length) await deps.markNotified(told);
  return sent;
}
