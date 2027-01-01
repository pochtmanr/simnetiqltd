import { simpleParser } from "mailparser";
import { htmlToText, stripQuotedReply } from "@/lib/business-os/support/mail-quote";
import { SUPPORT_PRODUCTS } from "@/lib/business-os/support/products";

/**
 * A mail from the support mailbox, read down to what a ticket needs: who sent it, which
 * ticket it answers, the words the user wrote, and the files they attached. No network
 * and no database here.
 */

/** Files kept per mail, and the largest one kept. */
export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
/** Types that open in the browser tab; anything else is offered as a download. */
export const INLINE_ATTACHMENT = /^(image\/(png|jpeg|gif|webp)|application\/pdf)$/i;

/** Most characters of a mail body that are read: more than the 10,000 a message keeps, and small enough that cleaning it stays quick. */
const MAX_BODY_CHARS = 30_000;
/** A longer line is cut: no real sentence needs more, and the quote patterns are tried line by line. */
const MAX_LINE_CHARS = 1_000;

export type MailFile = { name: string; mime: string; bytes: Uint8Array };

export type SupportMailIn = {
  /** The sender's address, lower case. */
  from: string;
  subject: string;
  messageId: string | null;
  /** Message-IDs this mail answers: In-Reply-To first, then References. */
  references: string[];
  /** The user's own words, quotes and signature lines removed. */
  text: string;
  date: string | null;
  /** An out-of-office note, a bounce or a list mail: never a user's answer. */
  automatic: boolean;
  /** Our own mail server checked the sender: DMARC passed, or SPF or DKIM did and DMARC did not fail. */
  authenticated: boolean;
  files: MailFile[];
  /** Files left out because there were too many or one was too large. */
  filesSkipped: number;
};

const ids = (value: unknown): string[] => (Array.isArray(value) ? value : typeof value === "string" ? value.split(/\s+/) : []).filter((item): item is string => typeof item === "string" && item.startsWith("<"));

/** Text from a stranger's mail, made safe to store: no NUL, no lone surrogates. */
const clean = (text: string) => text.toWellFormed().replace(/\u0000/g, "");

const safeName = (name: string | undefined, index: number) => clean(name ?? "").replace(/[\u0000-\u001f\u007f/\\]+/g, " ").trim().slice(0, 200) || `file-${index + 1}`;

/**
 * What our own mail server recorded about the sender: true only when the topmost
 * Authentication-Results header was written by `authserv` (the name our mail host signs its
 * results with, from SUPPORT_MAIL_AUTHSERV) and says dmarc=pass, which is the one result tied
 * to the From address. SPF or DKIM passing for some other domain proves nothing about From.
 * Without a configured name no header is trusted: the sender's own server could have written it.
 */
export function senderAuthenticated(header: string | undefined, authserv: string | undefined): boolean {
  const trusted = authserv?.trim().toLowerCase();
  if (!trusted || !header) return false;
  // Comments and quoted strings can carry anything the sender chose; neither holds a result.
  const segments = header.slice(0, 4000).toLowerCase().replace(/\([^()]*\)/g, " ").replace(/"[^"]*"/g, " ").split(";").map((part) => part.trim());
  if (segments[0].split(/\s+/)[0] !== trusted) return false;
  const dmarc = segments.slice(1).filter((part) => part.startsWith("dmarc="));
  return dmarc.length === 1 && /^dmarc=pass(\s|$)/.test(dmarc[0]);
}

/** A Date header is the sender's claim: one outside a sane range is dropped, and the time of reading is used. */
function saneDate(date: Date | undefined, now = Date.now()): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  return date.getTime() > now + 86_400_000 || date.getTime() < Date.UTC(2000, 0, 1) ? null : date.toISOString();
}

export async function parseSupportMail(source: Uint8Array | string, authserv?: string): Promise<SupportMailIn | null> {
  const mail = await simpleParser(typeof source === "string" ? source : Buffer.from(source), { skipTextToHtml: true, skipImageLinks: true });
  const from = mail.from?.value[0]?.address?.trim().toLowerCase();
  if (!from) return null;
  const header = (name: string) => {
    const value = mail.headers.get(name);
    return typeof value === "string" ? value.toLowerCase() : "";
  };
  const automatic =
    (header("auto-submitted") !== "" && header("auto-submitted") !== "no") ||
    /bulk|junk|list|auto_reply/.test(header("precedence")) ||
    mail.headers.has("x-autoreply") ||
    mail.headers.has("x-autorespond") ||
    mail.headers.has("list-id") ||
    /^(mailer-daemon|postmaster|no-?reply|bounces?)@/.test(from);
  const body = clean(mail.text?.trim() ? mail.text.slice(0, MAX_BODY_CHARS) : htmlToText(typeof mail.html === "string" ? mail.html.slice(0, MAX_BODY_CHARS) : "", { dropQuotes: true }))
    .split("\n")
    .map((line) => line.slice(0, MAX_LINE_CHARS))
    .join("\n");
  // The topmost header line of that name, as for any header the sender could also have written.
  const authentication = mail.headerLines.find((line) => line.key === "authentication-results")?.line;
  // Pictures inside a signature are not something the user sent.
  const sent = mail.attachments.filter((file) => !(file.related && file.contentDisposition !== "attachment"));
  const kept = sent.filter((file) => file.content.byteLength > 0 && file.content.byteLength <= MAX_ATTACHMENT_BYTES).slice(0, MAX_ATTACHMENTS);
  return {
    from,
    subject: clean(mail.subject ?? "").slice(0, 500),
    messageId: mail.messageId ? clean(mail.messageId).slice(0, 300) : null,
    references: [...new Set([...ids(mail.inReplyTo), ...ids(mail.references)])].slice(0, 50).map((id) => clean(id).slice(0, 300)),
    text: stripQuotedReply(body).text,
    date: saneDate(mail.date),
    automatic,
    authenticated: senderAuthenticated(authentication ? authentication.slice(authentication.indexOf(":") + 1).replace(/\r?\n[ \t]+/g, " ") : undefined, authserv),
    files: kept.map((file, index) => ({ name: safeName(file.filename, index), mime: clean(file.contentType || "application/octet-stream").toLowerCase().slice(0, 120), bytes: file.content })),
    filesSkipped: sent.length - kept.length,
  };
}

/** The ticket a subject names: `[PX-000123]` → physics, 123. Null when there is no tag of a known product. */
export function ticketTag(subject: string): { project: string; number: number } | null {
  for (const match of subject.matchAll(/\[([A-Z]{2,4})-(\d{1,15})\]/gi)) {
    const project = Object.entries(SUPPORT_PRODUCTS).find(([, product]) => product.prefix === match[1].toUpperCase())?.[0];
    if (project) return { project, number: Number(match[2]) };
  }
  return null;
}
