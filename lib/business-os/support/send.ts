import { randomUUID } from "node:crypto";
import { createTransporter } from "@/lib/smtp";
import { supportProduct } from "@/lib/business-os/support/products";
import { ticketNumber } from "@/lib/business-os/support/types";

/**
 * A support reply by email, over the site's SMTP account. The user's own answer
 * goes to the Reply-To mailbox; it does not come back into the ticket.
 */

export const SUPPORT_REPLY_TO = "support@simnetiq.com";

export type SupportMail = {
  from: string;
  to: string;
  replyTo: string;
  subject: string;
  messageId: string;
  text: string;
  html: string;
};

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Blank lines become paragraphs, single line breaks stay; nothing else is marked up. */
function plainHtml(text: string): string {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => `<p style="margin:0 0 14px">${escapeHtml(part).replace(/\n/g, "<br>")}</p>`);
  return `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#111">${paragraphs.join("")}</div>`;
}

/** The mail for one reply. `sender` is the address the SMTP account sends as; `id` is fixed in tests. */
export function buildSupportMail(input: { project: string; number: number; to: string; body: string; sender: string; id?: string }): SupportMail {
  const product = supportProduct(input.project)?.name ?? input.project;
  const number = ticketNumber(input.project, input.number);
  const text = input.body.replace(/\r\n/g, "\n").trim();
  const domain = input.sender.split("@")[1] || "simnetiq.com";
  return {
    from: `"${product} Support" <${input.sender}>`,
    to: input.to,
    replyTo: SUPPORT_REPLY_TO,
    subject: `Re: your message to ${product} [${number}]`,
    messageId: `<${number.toLowerCase()}.${input.id ?? randomUUID()}@${domain}>`,
    text,
    html: plainHtml(text),
  };
}

type Transport = { sendMail(mail: SupportMail): Promise<unknown> };

/** Sends one reply. `sent` means the mail server accepted it; the Message-ID is returned either way so the attempt can be recorded. */
export async function sendSupportReply(
  input: { project: string; number: number; to: string; body: string },
  options: { env?: Record<string, string | undefined>; transport?: Transport } = {},
): Promise<{ delivery: "sent" | "failed"; messageId: string | null }> {
  const env = options.env ?? process.env;
  const sender = env.SUPPORT_FROM?.trim() || env.SMTP_USER?.trim();
  if (!sender) return { delivery: "failed", messageId: null };
  const mail = buildSupportMail({ ...input, sender });
  try {
    await (options.transport ?? (createTransporter() as Transport)).sendMail(mail);
    return { delivery: "sent", messageId: mail.messageId };
  } catch (error) {
    console.error("[support] reply was not sent", error instanceof Error ? error.message : error);
    return { delivery: "failed", messageId: mail.messageId };
  }
}
