/**
 * Turn an inbound email into the part the customer actually wrote.
 *
 * Handles the reply formats our customers use: Gmail, Apple Mail, Outlook, Yandex and
 * Mail.ru, in English and Russian. Pure functions, no I/O.
 *
 * What is removed:
 *   - the "On … wrote:" / "… написал(а):" / "<date>, Name <addr>:" line that introduces a quote
 *   - lines starting with ">"
 *   - everything from "-----Original Message-----", an Outlook "From: / Sent:" block
 *     ("От: / Отправлено:") or the "________________" rule above one
 *   - a trailing "-- " signature block and "Sent from my iPhone" style lines
 *
 * A forwarded message ("---------- Forwarded message ---------") is NOT removed: when a
 * customer forwards a receipt, the forwarded part is the content.
 *
 * Inline replies survive: when the customer answers between quoted lines, only the quoted
 * lines go, and the text typed after them stays.
 */

export interface StrippedReply {
  /** The customer's own words. May be empty when the mail was only a quote or only attachments. */
  text: string;
  /** True when something was removed, i.e. the original has more to show. */
  hasQuoted: boolean;
}

const ORIGINAL_MESSAGE = /^\s*-{2,}\s*(original message|исходное сообщение|исходное письмо)\s*-{2,}\s*$/i;
const FORWARD_MARKER =
  /^\s*(-{2,}\s*(forwarded message|пересылаемое сообщение|пересланное сообщение|начало переадресованного сообщения)\s*-{2,}|begin forwarded message\s*:|начало переадресованного сообщения\s*:)\s*$/i;
const OUTLOOK_RULE = /^\s*_{10,}\s*$/;
const OUTLOOK_FROM = /^\s*(from|от|от кого)\s*:\s*\S/i;
const OUTLOOK_SENT = /^\s*(sent|date|отправлено|дата)\s*:\s*\S/i;

const EN_WROTE = /^on\b.{5,400}\bwrote\s*:\s*$/i;
const RU_WROTE = /^.{5,400}(написал\(а\)|написала|написал|пишет)\s*:\s*$/i;
/** Gmail RU, Yandex, Mail.ru: "<date and time>, Name <addr@host>:" */
const ADDR_COLON = /^.{0,300}<[^<>\s]+@[^<>\s]+>\s*:\s*$/;
/** Every real attribution carries a time or a year; "Мне друг написал:" does not. */
const HAS_CLOCK_OR_DATE = /\d{1,2}[:.]\d{2}|\b(19|20)\d{2}\b/;

const DEVICE_SIGNATURES: RegExp[] = [
  /^sent from my .{1,40}$/i,
  /^sent from (yahoo mail|mail|outlook|proton ?mail|gmail)( for .{1,30})?\.?$/i,
  /^sent from .{1,30} for (ios|android|iphone|ipad|windows)\.?$/i,
  /^get outlook for (ios|android|mac)\s*(<.*>)?$/i,
  /^отправлено с (моего |моей )?.{1,40}$/i,
  /^отправлено из .{1,60}$/i,
  /^скачайте outlook для .{1,30}$/i,
  /^получите outlook для .{1,30}$/i,
];

function isQuoted(line: string): boolean {
  return /^\s*>/.test(line);
}

function unquote(line: string): string {
  return line.replace(/^\s*(>\s?)+/, "");
}

function nextNonBlank(lines: string[], from: number): number {
  for (let i = from; i < lines.length; i++) if (lines[i].trim() !== "") return i;
  return -1;
}

/**
 * Does a quote attribution start at line `i`? Returns how many lines it spans (clients
 * wrap it at ~78 columns, so it can run over two or three lines), or 0.
 */
function attributionSpan(lines: string[], i: number): number {
  if (lines[i].trim() === "") return 0;
  let joined = "";
  for (let span = 1; span <= 3 && i + span - 1 < lines.length; span++) {
    const part = lines[i + span - 1];
    if (span > 1 && part.trim() === "") break;
    joined = `${joined} ${unquote(part).trim()}`.trim();
    if (!HAS_CLOCK_OR_DATE.test(joined)) continue;
    if (EN_WROTE.test(joined) || RU_WROTE.test(joined) || ADDR_COLON.test(joined)) return span;
  }
  return 0;
}

/** An Outlook header block: "From:" with "Sent:"/"Date:" within the next few lines. */
function outlookBlockAt(lines: string[], i: number): boolean {
  if (!OUTLOOK_FROM.test(lines[i])) return false;
  for (let j = i + 1; j <= i + 4 && j < lines.length; j++) if (OUTLOOK_SENT.test(lines[j])) return true;
  return false;
}

export function stripQuotedReply(input: string | null | undefined): StrippedReply {
  const original = (input ?? "").replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
  let lines = original.split("\n");

  // 0. A forward: everything from the marker down is content the customer chose to send.
  //    Only the part above it is cleaned.
  let forwarded: string[] = [];
  const forwardAt = lines.findIndex((line) => FORWARD_MARKER.test(line));
  if (forwardAt !== -1) {
    forwarded = lines.slice(forwardAt);
    lines = lines.slice(0, forwardAt);
  }

  // 1. Hard cuts: everything from here down is the earlier message.
  for (let i = 0; i < lines.length; i++) {
    if (isQuoted(lines[i])) continue;
    const ruleThenFrom = OUTLOOK_RULE.test(lines[i]) && (() => {
      const next = nextNonBlank(lines, i + 1);
      return next !== -1 && next <= i + 2 && outlookBlockAt(lines, next);
    })();
    if (ORIGINAL_MESSAGE.test(lines[i]) || ruleThenFrom || outlookBlockAt(lines, i)) {
      lines = lines.slice(0, i);
      break;
    }
  }

  // 2. Attribution lines. Followed by ">" lines: drop the attribution only, so text typed
  //    after (or between) the quoted lines survives. Followed by unquoted text: the client
  //    did not mark the quote, so the rest of the mail is the quote.
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const span = attributionSpan(lines, i);
    if (span === 0) {
      kept.push(lines[i]);
      continue;
    }
    const next = nextNonBlank(lines, i + span);
    if (next === -1 || isQuoted(lines[next]) || isQuoted(lines[i])) {
      i += span - 1;
      continue;
    }
    break;
  }

  // 3. Quoted lines.
  let body = kept.filter((line) => !isQuoted(line));

  // 4. Signature: the "-- " delimiter when it sits near the end, then device lines.
  const trimEnd = () => {
    while (body.length && body[body.length - 1].trim() === "") body.pop();
  };
  trimEnd();
  for (let i = body.length - 1; i >= 0 && i >= body.length - 10; i--) {
    if (/^--\s?$/.test(body[i])) {
      body = body.slice(0, i);
      break;
    }
  }
  for (;;) {
    trimEnd();
    const last = body[body.length - 1]?.trim();
    if (last && DEVICE_SIGNATURES.some((re) => re.test(last))) body.pop();
    else break;
  }

  const text = [...body, ...(forwarded.length ? ["", ...forwarded] : [])]
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text, hasQuoted: text !== original.trim() };
}

const ENTITIES: Record<string, string> = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", laquo: "«", raquo: "»",
  mdash: "—", ndash: "–", hellip: "…", copy: "©",
};

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

/** Where HTML mail clients start the quoted part. Everything from the marker on is dropped. */
const HTML_QUOTE_MARKERS = [
  /<div[^>]+class=["'][^"']*gmail_quote/i,
  /<div[^>]+id=["']?divRplyFwdMsg/i,
  /<div[^>]+id=["']?appendonsend/i,
  /<div[^>]+class=["'][^"']*yahoo_quoted/i,
  /<div[^>]+class=["'][^"']*moz-cite-prefix/i,
  /<blockquote/i,
];

/**
 * A plain-text reading of an HTML mail, for mails that carry no text part. With
 * `dropQuotes` the quoted reply chain is cut off first.
 */
export function htmlToText(html: string | null | undefined, opts: { dropQuotes?: boolean } = {}): string {
  let source = html ?? "";
  if (opts.dropQuotes) {
    let cut = source.length;
    for (const marker of HTML_QUOTE_MARKERS) {
      const at = source.search(marker);
      if (at !== -1 && at < cut) cut = at;
    }
    source = source.slice(0, cut);
  }
  const text = source
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|blockquote|table)>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(text)
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
