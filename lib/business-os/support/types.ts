import { supportCategory, supportProduct } from "@/lib/business-os/support/products";

/**
 * Support tickets of a product and what Business OS does with them: the queue,
 * the thread, the AI brief and draft. Parsing and short views for the UI, the
 * MCP tools and Ask. Pure: no server-only imports.
 */

/** A product's own category key; each product lists its own in `SUPPORT_PRODUCTS`. */
export type SupportCategory = string;
export const SUPPORT_STATUSES = ["new", "open", "answered", "closed", "spam"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];
/** Statuses a writer can set by hand; `new` is only where a ticket starts. */
export const SUPPORT_SET_STATUSES = ["open", "answered", "closed", "spam"] as const;
export const SUPPORT_VIEWS = ["needs_reply", "snoozed", "answered", "closed", "spam", "all"] as const;
export type SupportView = (typeof SUPPORT_VIEWS)[number];

/** The queue and a deep-linked ticket must always have the same product scope. */
export function supportReadUrl(request: { view: SupportView; search?: string; sort?: SupportSort } | { id: string }, project: string | null): string {
  const params = new URLSearchParams(Object.entries(request).filter(([, value]) => value));
  if (project) params.set("project", project);
  return `/api/business-os/support/${"view" in request ? "queue" : "ticket"}?${params}`;
}

export const SUPPORT_SORTS = ["recent", "oldest"] as const;
export type SupportSort = (typeof SUPPORT_SORTS)[number];
export const SUPPORT_SEARCH_MAX = 100;
export const SUPPORT_SOURCES = ["web", "ios", "android", "telegram"] as const;
/** How a reply reaches the user: by email, or through the product's Telegram bot. */
export const SUPPORT_CHANNELS = ["email", "telegram"] as const;
export type SupportChannel = (typeof SUPPORT_CHANNELS)[number];
/** Longest text a Telegram message carries. */
export const SUPPORT_TELEGRAM_MAX = 4000;
/** Snooze choices in hours. */
export const SUPPORT_SNOOZE_HOURS = [4, 24, 72, 168] as const;
export const SUPPORT_REPLY_MAX = 10000;
export const SUPPORT_NOTE_MAX = 5000;
export const SUPPORT_INSTRUCTION_MAX = 1000;
export const SUPPORT_SAVE_ERRORS = ["support_ticket_missing", "support_status_invalid", "support_body_invalid", "support_view_invalid"] as const;

/** PX-000123. */
export function ticketNumber(project: string, number: number): string {
  return `${supportProduct(project)?.prefix ?? project.slice(0, 2).toUpperCase()}-${String(Math.max(0, Math.trunc(number))).padStart(6, "0")}`;
}

export type SupportErrorCode = "unconfigured" | "unauthorized" | "source_unavailable" | "response_invalid" | "store_unavailable";

/** Argument of `business_os.support_commit(payload jsonb) returns integer` (tickets added). */
export type SupportCommitPayload = { project: string; ok: boolean; error?: string; tickets?: SupportIncoming[]; /** The product's first pull: tickets older than a day are stored without an alert. */ backfill?: boolean };

/** A ticket as the product reports it, checked and trimmed for the commit. */
export type SupportIncoming = {
  id: string;
  /** Absent when the product has no numbers of its own: Business OS gives the next one. */
  number?: number;
  created_at: string;
  user_id: string | null;
  /** The product's account id when the sender was signed in; `user_id` is read the same way. */
  account_id: string | null;
  /** Null for a Telegram ticket, and for a form ticket of an account that has no real address. */
  email: string | null;
  name: string | null;
  category: SupportCategory;
  message: string;
  locale: string | null;
  source: (typeof SUPPORT_SOURCES)[number];
  channel: SupportChannel;
  /** Set when the product had already closed the ticket or marked it spam. */
  status?: "closed" | "spam";
  /** What was said after the first message, oldest first: a ticket imported with its past. */
  history: { direction: "in" | "out"; body: string; created_at: string }[];
  /** The product's own short facts (order, service, country). */
  context: Record<string, string>;
  page_url: string | null;
  app_version: string | null;
  os_version: string | null;
  device: string | null;
  plan: string | null;
  billing_provider: string | null;
};

const str = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const obj = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const oneOf = <T extends string>(list: readonly T[], value: unknown): T | null => (list.includes(value as T) ? (value as T) : null);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && item.length > 0) : []);
const isTime = (value: unknown): value is string => typeof value === "string" && value.length > 0 && !Number.isNaN(Date.parse(value));

/** One row of the product's support endpoint. Null when it cannot be a ticket; a category the product does not list reads as "other". */
export function parseIncomingTicket(value: unknown, project = ""): SupportIncoming | null {
  const row = obj(value);
  const id = str(row.id);
  const createdAt = row.created_at;
  const email = str(row.email)?.trim() || null;
  const message = str(row.message)?.trim() ?? "";
  const source = oneOf(SUPPORT_SOURCES, row.source);
  const channel = row.channel === undefined || row.channel === null ? "email" : oneOf(SUPPORT_CHANNELS, row.channel);
  if (!id || id.length > 80 || !isTime(createdAt) || !message || !source || !channel) return null;
  if (row.number !== undefined && row.number !== null && (typeof row.number !== "number" || !Number.isInteger(row.number) || row.number < 0)) return null;
  if (email && (email.length < 3 || email.length > 320 || !email.includes("@"))) return null;
  const short = (field: unknown, max: number) => str(field)?.slice(0, max) ?? null;
  const status = oneOf(["closed", "spam"] as const, row.status);
  return {
    id,
    ...(typeof row.number === "number" ? { number: row.number } : {}),
    created_at: createdAt,
    user_id: short(row.user_id, 80),
    account_id: short(row.account_id, 80),
    email,
    name: short(row.name, 200),
    category: supportCategory(project, row.category),
    message: message.slice(0, 10000),
    locale: short(row.locale, 10),
    source,
    channel,
    ...(status ? { status } : {}),
    history: (Array.isArray(row.history) ? row.history : []).slice(0, 200).flatMap((item) => {
      const entry = obj(item);
      const direction = oneOf(["in", "out"] as const, entry.direction);
      const body = str(entry.body)?.trim();
      return direction && body && isTime(entry.created_at) ? [{ direction, body: body.slice(0, 10000), created_at: entry.created_at }] : [];
    }),
    context: Object.fromEntries(
      Object.entries(obj(row.context))
        .flatMap(([key, item]): [string, string][] => (typeof item === "string" && item.trim() ? [[key.slice(0, 40), item.trim().slice(0, 200)]] : typeof item === "number" && Number.isFinite(item) ? [[key.slice(0, 40), String(item)]] : []))
        .slice(0, 20),
    ),
    page_url: short(row.page_url, 500),
    app_version: short(row.app_version, 80),
    os_version: short(row.os_version, 80),
    device: short(row.device, 80),
    plan: short(row.plan, 40),
    billing_provider: short(row.billing_provider, 40),
  };
}

/** A later message of a ticket, as a product with a Telegram bot reports it. */
export type SupportIncomingMessage = { id: string; ticket_id: string; created_at: string; body: string };

export function parseIncomingMessage(value: unknown): SupportIncomingMessage | null {
  const row = obj(value);
  const id = str(row.id) ?? (typeof row.id === "number" ? String(row.id) : null);
  const ticket = str(row.ticket_id);
  const body = str(row.body)?.trim();
  if (!id || id.length > 200 || !ticket || ticket.length > 80 || !body || !isTime(row.created_at)) return null;
  if (row.direction !== undefined && row.direction !== "in") return null;
  return { id, ticket_id: ticket, created_at: row.created_at, body: body.slice(0, 10000) };
}

/** What a product knows about a sender, in its own words: titled groups of label and value. */
export type SupportCustomer = { matched: "account" | "email" | null; sections: { title: string; rows: { label: string; value: string; href: string | null }[] }[] };

/** Reads a product's `support/customer` answer; links are kept only when they are plain https. */
export function parseSupportCustomer(json: unknown): SupportCustomer | null {
  const row = obj(json);
  if (!Array.isArray(row.sections)) return null;
  return {
    matched: oneOf(["account", "email"] as const, row.matched),
    sections: row.sections.slice(0, 8).flatMap((value) => {
      const section = obj(value);
      const title = str(section.title);
      const rows = (Array.isArray(section.rows) ? section.rows : []).slice(0, 12).flatMap((item) => {
        const entry = obj(item);
        const label = str(entry.label);
        const text = str(entry.value) ?? (typeof entry.value === "number" ? String(entry.value) : null);
        const href = str(entry.href);
        return label && text ? [{ label: label.slice(0, 80), value: text.slice(0, 300), href: href && /^https:\/\//i.test(href) ? href.slice(0, 500) : null }] : [];
      });
      return title && rows.length ? [{ title: title.slice(0, 80), rows }] : [];
    }),
  };
}

/** A category's label: the translation when there is one, else the key in plain words. */
export function categoryLabel(t: (key: string) => string, category: string): string {
  const key = `sections.support.category.${category}`;
  const label = t(key);
  if (label && label !== key) return label;
  const words = category.replace(/_/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : category;
}

export type SupportCounts = {
  /** Tickets per view; `unread` are tickets waiting for a reply that nobody has opened. */
  views: Record<SupportView, number>;
  unread: number;
  byProject: Record<string, { open: number; unread: number }>;
};

export type SupportQueueRow = {
  id: string;
  project: string;
  number: number;
  createdAt: string;
  email: string | null;
  name: string | null;
  category: SupportCategory;
  locale: string | null;
  source: string;
  channel: SupportChannel;
  status: SupportStatus;
  unread: boolean;
  plan: string | null;
  /** Set while the ticket is put aside. */
  snoozedUntil: string | null;
  lastMessageAt: string | null;
  lastMessageDirection: "in" | "out" | null;
  lastMessagePreview: string | null;
};

export type SupportSourceState = { project: string; lastRunAt: string | null; lastOkAt: string | null; lastError: string | null };
export type SupportQueue = { counts: SupportCounts; sources: SupportSourceState[]; tickets: SupportQueueRow[] };

function parseCounts(json: unknown): SupportCounts {
  const row = obj(json);
  const counts = obj(row.counts);
  return {
    views: Object.fromEntries(SUPPORT_VIEWS.map((view) => [view, num(counts[view])])) as Record<SupportView, number>,
    unread: num(counts.unread),
    byProject: Object.fromEntries(Object.entries(obj(row.byProject)).map(([slug, value]) => [slug, { open: num(obj(value).open), unread: num(obj(value).unread) }])),
  };
}

/** Reads the support_queue RPC result, skipping anything malformed. */
export function parseSupportQueue(json: unknown): SupportQueue {
  const row = obj(json);
  return {
    counts: parseCounts(row),
    sources: (Array.isArray(row.sources) ? row.sources : []).flatMap((value): SupportSourceState[] => {
      const source = obj(value);
      const project = str(source.project);
      return project ? [{ project, lastRunAt: str(source.lastRunAt), lastOkAt: str(source.lastOkAt), lastError: str(source.lastError) }] : [];
    }),
    tickets: (Array.isArray(row.tickets) ? row.tickets : []).flatMap((value): SupportQueueRow[] => {
      const ticket = obj(value);
      const id = str(ticket.id);
      const project = str(ticket.project);
      const createdAt = str(ticket.createdAt);
      if (!id || !project || !createdAt) return [];
      return [
        {
          id,
          project,
          number: num(ticket.number),
          createdAt,
          email: str(ticket.email),
          name: str(ticket.name),
          category: str(ticket.category) ?? "other",
          locale: str(ticket.locale),
          source: str(ticket.source) ?? "web",
          channel: oneOf(SUPPORT_CHANNELS, ticket.channel) ?? "email",
          status: oneOf(SUPPORT_STATUSES, ticket.status) ?? "new",
          unread: ticket.unread === true,
          plan: str(ticket.plan),
          snoozedUntil: str(ticket.snoozedUntil),
          lastMessageAt: str(ticket.lastMessageAt),
          lastMessageDirection: oneOf(["in", "out"] as const, ticket.lastMessageDirection),
          lastMessagePreview: str(ticket.lastMessagePreview),
        },
      ];
    }),
  };
}

export type SupportAttachment = { id: string; name: string; mime: string; size: number };
export type SupportMessage = { id: string; direction: "in" | "out" | "note"; body: string; author: string | null; delivery: "sent" | "failed" | null; createdAt: string; attachments: SupportAttachment[] };

export type SupportBrief = { language: string; summary: string; english: string; category: SupportCategory; urgency: "low" | "normal" | "high" };

export type SupportSuggestion = {
  id: string;
  status: "ready" | "failed";
  basedOnMessageId: string | null;
  brief: SupportBrief | null;
  draft: string | null;
  /** Titles of the knowledge base notes the draft relies on. */
  citations: string[];
  missingFacts: string[];
  needsReview: boolean;
  model: string | null;
  error: string | null;
  createdAt: string | null;
};

export type SupportContext = {
  pageUrl: string | null;
  appVersion: string | null;
  osVersion: string | null;
  device: string | null;
  plan: string | null;
  billingProvider: string | null;
  /** The product's own facts about the ticket (order, service, country), as it named them. */
  extra: [string, string][];
};
const CONTEXT_KEYS = ["page_url", "app_version", "os_version", "device", "plan", "billing_provider"];

export type SupportTicketDetail = {
  ticket: {
    id: string;
    project: string;
    /** The product's own id of the ticket. */
    externalId: string;
    number: number;
    createdAt: string;
    email: string | null;
    name: string | null;
    category: SupportCategory;
    locale: string | null;
    source: string;
    channel: SupportChannel;
    snoozedUntil: string | null;
    context: SupportContext;
    accountId: string | null;
    status: SupportStatus;
    seenAt: string | null;
  };
  messages: SupportMessage[];
  suggestion: SupportSuggestion | null;
  others: { id: string; number: number; createdAt: string; status: SupportStatus; category: SupportCategory; preview: string | null }[];
  account: { id: string; email: string | null; provider: string | null; plan: string | null; status: string | null; billingProvider: string | null; createdAt: string | null; lastSignInAt: string | null } | null;
};

export function parseSuggestion(json: unknown): SupportSuggestion | null {
  const row = obj(json);
  const id = str(row.id);
  const status = oneOf(["ready", "failed"] as const, row.status);
  if (!id || !status) return null;
  const brief = obj(row.brief);
  return {
    id,
    status,
    basedOnMessageId: str(row.basedOnMessageId),
    brief: str(brief.summary)
      ? {
          language: str(brief.language) ?? "",
          summary: str(brief.summary)!,
          english: str(brief.english) ?? "",
          category: str(brief.category) ?? "other",
          urgency: oneOf(["low", "normal", "high"] as const, brief.urgency) ?? "normal",
        }
      : null,
    draft: str(row.draft),
    citations: strings(row.citations),
    missingFacts: strings(row.missingFacts),
    needsReview: row.needsReview !== false,
    model: str(row.model),
    error: str(row.error),
    createdAt: str(row.createdAt),
  };
}

export function parseMessages(json: unknown): SupportMessage[] {
  return (Array.isArray(json) ? json : []).flatMap((value): SupportMessage[] => {
    const message = obj(value);
    const id = str(message.id);
    const direction = oneOf(["in", "out", "note"] as const, message.direction);
    const body = str(message.body);
    const createdAt = str(message.createdAt);
    if (!id || !direction || !body || !createdAt) return [];
    const attachments = (Array.isArray(message.attachments) ? message.attachments : []).flatMap((value): SupportAttachment[] => {
      const file = obj(value);
      const fileId = str(file.id);
      const name = str(file.name);
      return fileId && name ? [{ id: fileId, name, mime: str(file.mime) ?? "application/octet-stream", size: num(file.size) }] : [];
    });
    return [{ id, direction, body, author: str(message.author), delivery: oneOf(["sent", "failed"] as const, message.delivery), createdAt, attachments }];
  });
}

/** Reads the support_ticket RPC result. Null when it is not a ticket. */
export function parseSupportTicket(json: unknown): SupportTicketDetail | null {
  const row = obj(json);
  const ticket = obj(row.ticket);
  const id = str(ticket.id);
  const project = str(ticket.project);
  const createdAt = str(ticket.createdAt);
  if (!id || !project || !createdAt) return null;
  const context = obj(ticket.context);
  const account = obj(row.account);
  return {
    ticket: {
      id,
      project,
      externalId: str(ticket.externalId) ?? "",
      number: num(ticket.number),
      createdAt,
      email: str(ticket.email),
      name: str(ticket.name),
      category: str(ticket.category) ?? "other",
      locale: str(ticket.locale),
      source: str(ticket.source) ?? "web",
      channel: oneOf(SUPPORT_CHANNELS, ticket.channel) ?? "email",
      snoozedUntil: str(ticket.snoozedUntil),
      context: {
        pageUrl: str(context.page_url),
        appVersion: str(context.app_version),
        osVersion: str(context.os_version),
        device: str(context.device),
        plan: str(context.plan),
        billingProvider: str(context.billing_provider),
        extra: Object.entries(context).flatMap(([key, value]): [string, string][] => (!CONTEXT_KEYS.includes(key) && typeof value === "string" && value ? [[key, value]] : [])),
      },
      accountId: str(ticket.accountId),
      status: oneOf(SUPPORT_STATUSES, ticket.status) ?? "new",
      seenAt: str(ticket.seenAt),
    },
    messages: parseMessages(row.messages),
    suggestion: parseSuggestion(row.suggestion),
    others: (Array.isArray(row.others) ? row.others : []).flatMap((value) => {
      const other = obj(value);
      const otherId = str(other.id);
      const at = str(other.createdAt);
      if (!otherId || !at) return [];
      return [{ id: otherId, number: num(other.number), createdAt: at, status: oneOf(SUPPORT_STATUSES, other.status) ?? "new", category: str(other.category) ?? "other", preview: str(other.preview) }];
    }),
    account: str(account.id)
      ? {
          id: str(account.id)!,
          email: str(account.email),
          provider: str(account.provider),
          plan: str(account.plan),
          status: str(account.status),
          billingProvider: str(account.billingProvider),
          createdAt: str(account.createdAt),
          lastSignInAt: str(account.lastSignInAt),
        }
      : null,
  };
}

/** The line Ask is given per product with tickets waiting. Empty when nothing waits. */
export function supportAskText(counts: SupportCounts): string {
  return Object.entries(counts.byProject)
    .filter(([, value]) => value.open > 0)
    .map(([project, value]) => `Support for ${project}: ${value.open} ${value.open === 1 ? "ticket" : "tickets"} waiting for a reply, ${value.unread} not opened yet.`)
    .join("\n");
}
