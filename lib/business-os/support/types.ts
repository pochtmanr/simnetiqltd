/**
 * Support tickets of a product and what Business OS does with them: the queue,
 * the thread, the AI brief and draft. Parsing and short views for the UI, the
 * MCP tools and Ask. Pure: no server-only imports.
 */

export const SUPPORT_CATEGORIES = ["billing", "account", "app_problem", "content_error", "ask_tutor", "other"] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];
export const SUPPORT_STATUSES = ["new", "open", "answered", "closed", "spam"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];
/** Statuses a writer can set by hand; `new` is only where a ticket starts. */
export const SUPPORT_SET_STATUSES = ["open", "answered", "closed", "spam"] as const;
export const SUPPORT_VIEWS = ["needs_reply", "answered", "closed", "spam", "all"] as const;
export type SupportView = (typeof SUPPORT_VIEWS)[number];
export const SUPPORT_SOURCES = ["web", "ios"] as const;
export const SUPPORT_REPLY_MAX = 10000;
export const SUPPORT_NOTE_MAX = 5000;
export const SUPPORT_INSTRUCTION_MAX = 1000;
export const SUPPORT_SAVE_ERRORS = ["support_ticket_missing", "support_status_invalid", "support_body_invalid", "support_view_invalid"] as const;

/** Letters before a ticket number, per product. */
const NUMBER_PREFIX: Record<string, string> = { physics: "PX" };
/** What the product is called in a reply's subject and sender name. */
export const SUPPORT_PRODUCT_NAMES: Record<string, string> = { physics: "Physics.explained" };

/** PX-000123. */
export function ticketNumber(project: string, number: number): string {
  return `${NUMBER_PREFIX[project] ?? project.slice(0, 2).toUpperCase()}-${String(Math.max(0, Math.trunc(number))).padStart(6, "0")}`;
}

export type SupportErrorCode = "unconfigured" | "unauthorized" | "source_unavailable" | "response_invalid" | "store_unavailable";

/** Argument of `business_os.support_commit(payload jsonb) returns integer` (tickets added). */
export type SupportCommitPayload = { project: string; ok: boolean; error?: string; tickets?: SupportIncoming[] };

/** A ticket as the product reports it, checked and trimmed for the commit. */
export type SupportIncoming = {
  id: string;
  number: number;
  created_at: string;
  user_id: string | null;
  email: string;
  name: string | null;
  category: SupportCategory;
  message: string;
  locale: string | null;
  source: (typeof SUPPORT_SOURCES)[number];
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
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One row of the product's support endpoint. Null when it cannot be a ticket; an unknown category reads as "other". */
export function parseIncomingTicket(value: unknown): SupportIncoming | null {
  const row = obj(value);
  const id = str(row.id);
  const number = typeof row.number === "number" ? row.number : Number.NaN;
  const createdAt = str(row.created_at);
  const email = str(row.email)?.trim() ?? "";
  const message = str(row.message)?.trim() ?? "";
  const source = oneOf(SUPPORT_SOURCES, row.source);
  if (!id || !UUID.test(id) || !Number.isInteger(number) || number < 0 || !createdAt || Number.isNaN(Date.parse(createdAt))) return null;
  if (email.length < 3 || email.length > 320 || !email.includes("@") || !message || !source) return null;
  const short = (field: unknown, max: number) => str(field)?.slice(0, max) ?? null;
  return {
    id,
    number,
    created_at: createdAt,
    user_id: short(row.user_id, 80),
    email,
    name: short(row.name, 200),
    category: oneOf(SUPPORT_CATEGORIES, row.category) ?? "other",
    message: message.slice(0, 10000),
    locale: short(row.locale, 10),
    source,
    page_url: short(row.page_url, 500),
    app_version: short(row.app_version, 80),
    os_version: short(row.os_version, 80),
    device: short(row.device, 80),
    plan: short(row.plan, 40),
    billing_provider: short(row.billing_provider, 40),
  };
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
  email: string;
  name: string | null;
  category: SupportCategory;
  locale: string | null;
  source: string;
  status: SupportStatus;
  unread: boolean;
  plan: string | null;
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
      const email = str(ticket.email);
      if (!id || !project || !createdAt || !email) return [];
      return [
        {
          id,
          project,
          number: num(ticket.number),
          createdAt,
          email,
          name: str(ticket.name),
          category: oneOf(SUPPORT_CATEGORIES, ticket.category) ?? "other",
          locale: str(ticket.locale),
          source: str(ticket.source) ?? "web",
          status: oneOf(SUPPORT_STATUSES, ticket.status) ?? "new",
          unread: ticket.unread === true,
          plan: str(ticket.plan),
          lastMessageAt: str(ticket.lastMessageAt),
          lastMessageDirection: oneOf(["in", "out"] as const, ticket.lastMessageDirection),
          lastMessagePreview: str(ticket.lastMessagePreview),
        },
      ];
    }),
  };
}

export type SupportMessage = { id: string; direction: "in" | "out" | "note"; body: string; author: string | null; delivery: "sent" | "failed" | null; createdAt: string };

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

export type SupportContext = { pageUrl: string | null; appVersion: string | null; osVersion: string | null; device: string | null; plan: string | null; billingProvider: string | null };

export type SupportTicketDetail = {
  ticket: {
    id: string;
    project: string;
    number: number;
    createdAt: string;
    email: string;
    name: string | null;
    category: SupportCategory;
    locale: string | null;
    source: string;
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
          category: oneOf(SUPPORT_CATEGORIES, brief.category) ?? "other",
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
    return [{ id, direction, body, author: str(message.author), delivery: oneOf(["sent", "failed"] as const, message.delivery), createdAt }];
  });
}

/** Reads the support_ticket RPC result. Null when it is not a ticket. */
export function parseSupportTicket(json: unknown): SupportTicketDetail | null {
  const row = obj(json);
  const ticket = obj(row.ticket);
  const id = str(ticket.id);
  const project = str(ticket.project);
  const createdAt = str(ticket.createdAt);
  const email = str(ticket.email);
  if (!id || !project || !createdAt || !email) return null;
  const context = obj(ticket.context);
  const account = obj(row.account);
  return {
    ticket: {
      id,
      project,
      number: num(ticket.number),
      createdAt,
      email,
      name: str(ticket.name),
      category: oneOf(SUPPORT_CATEGORIES, ticket.category) ?? "other",
      locale: str(ticket.locale),
      source: str(ticket.source) ?? "web",
      context: {
        pageUrl: str(context.page_url),
        appVersion: str(context.app_version),
        osVersion: str(context.os_version),
        device: str(context.device),
        plan: str(context.plan),
        billingProvider: str(context.billing_provider),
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
      return [{ id: otherId, number: num(other.number), createdAt: at, status: oneOf(SUPPORT_STATUSES, other.status) ?? "new", category: oneOf(SUPPORT_CATEGORIES, other.category) ?? "other", preview: str(other.preview) }];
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
