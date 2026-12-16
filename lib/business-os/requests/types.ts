/**
 * What readers of a product ask for: content gaps with the demand logged for
 * them, the visitor inbox, and their triage in Business OS. Parsing and short
 * views for the UI, the MCP tools and Ask. Pure: no server-only imports.
 */

export const GAP_TYPES = ["broken_link", "planned_topic", "missing_locale", "demand"] as const;
export type GapType = (typeof GAP_TYPES)[number];
export const REQUEST_STATUSES = ["new", "planned", "done", "ignored"] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const INBOX_SOURCES = ["contact", "signup", "newsletter", "request"] as const;
export type InboxSource = (typeof INBOX_SOURCES)[number];
export const REQUEST_NOTE_MAX = 2000;
export const REQUEST_SAVE_ERRORS = ["project_missing", "request_invalid", "request_status_invalid", "request_note_too_long", "request_missing", "request_has_task", "task_title_invalid"] as const;

export type ProductGap = {
  key: string;
  type: GapType;
  /** Site path, e.g. /dictionary/capacitance. */
  target: string;
  locale: string | null;
  refCount: number;
  referencedBy: string[];
  /** Hits in the last 90 days by kind: 404, locale_fallback, request. */
  demand: Record<string, number>;
  demandTotal: number;
  /** (1 + demand) x (1 + references): the ranking. */
  score: number;
  status: RequestStatus;
  note: string | null;
  taskId: string | null;
};

export type InboxRow = {
  source: InboxSource;
  id: string;
  createdAt: string;
  email: string | null;
  name: string | null;
  message: string | null;
  topic: string | null;
  unsubscribedAt: string | null;
};

export type ProductRequests = {
  project: string;
  lastRunAt: string | null;
  lastOkAt: string | null;
  lastError: string | null;
  /** Open (new or planned) gaps per type, over every gap. */
  openByType: Record<string, number>;
  /** Open first, then by score. */
  gaps: ProductGap[];
  inbox: { counts: Record<string, number>; readAt: string | null; unread: number; rows: InboxRow[] };
};

export type RequestsErrorCode = "unconfigured" | "unauthorized" | "source_unavailable" | "response_invalid" | "store_unavailable";

/** Argument of `business_os.requests_commit(payload jsonb) returns integer` (gaps stored). */
export type RequestsCommitPayload = {
  project: string;
  ok: boolean;
  error?: string;
  gaps?: Record<string, unknown>[];
  counts?: Record<string, unknown>;
  inbox?: Record<string, unknown>[];
};

const str = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const obj = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const counts = (value: unknown): Record<string, number> => Object.fromEntries(Object.entries(obj(value)).flatMap(([key, n]) => (typeof n === "number" ? [[key, n]] : [])));
const oneOf = <T extends string>(list: readonly T[], value: unknown): T | null => (list.includes(value as T) ? (value as T) : null);

/** Reads the product_requests RPC result, skipping anything malformed. */
export function parseProductRequests(json: unknown): ProductRequests[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((item) => {
    const row = obj(item);
    const project = str(row.project);
    if (!project) return [];
    const inbox = obj(row.inbox);
    return [
      {
        project,
        lastRunAt: str(row.lastRunAt),
        lastOkAt: str(row.lastOkAt),
        lastError: str(row.lastError),
        openByType: counts(row.openByType),
        gaps: (Array.isArray(row.gaps) ? row.gaps : []).flatMap((value): ProductGap[] => {
          const gap = obj(value);
          const key = str(gap.key);
          const type = oneOf(GAP_TYPES, gap.type);
          const target = str(gap.target);
          // Targets can come from visitors (404s, requests): only plain site paths are kept, so they are safe as links and in Ask's text.
          if (!key || !type || !target || !SITE_PATH.test(target)) return [];
          return [
            {
              key,
              type,
              target,
              locale: str(gap.locale),
              refCount: num(gap.refCount),
              referencedBy: (Array.isArray(gap.referencedBy) ? gap.referencedBy : []).filter((page): page is string => typeof page === "string"),
              demand: counts(gap.demand),
              demandTotal: num(gap.demandTotal),
              score: num(gap.score),
              status: oneOf(REQUEST_STATUSES, gap.status) ?? "new",
              note: str(gap.note),
              taskId: str(gap.taskId),
            },
          ];
        }),
        inbox: {
          counts: counts(inbox.counts),
          readAt: str(inbox.readAt),
          unread: num(inbox.unread),
          rows: (Array.isArray(inbox.rows) ? inbox.rows : []).flatMap((value): InboxRow[] => {
            const r = obj(value);
            const source = oneOf(INBOX_SOURCES, r.source);
            const id = str(r.id);
            const createdAt = str(r.createdAt);
            if (!source || !id || !createdAt) return [];
            return [{ source, id, createdAt, email: str(r.email), name: str(r.name), message: str(r.message), topic: str(r.topic), unsubscribedAt: str(r.unsubscribedAt) }];
          }),
        },
      },
    ];
  });
}

/** A plain site path: one leading slash, then only URL-safe path characters (no scheme, host, spaces or markup). */
export const SITE_PATH = /^\/(?:[A-Za-z0-9_.%~-]+(?:\/[A-Za-z0-9_.%~-]+)*)?$/;

function gapLine(gap: ProductGap): string {
  const demand = Object.entries(gap.demand)
    .filter(([, n]) => n > 0)
    .map(([kind, n]) => `${n} ${kind === "404" ? "404 hits" : kind === "locale_fallback" ? "English-fallback views" : "requests"}`);
  const facts = [gap.locale ? `locale ${gap.locale}` : null, gap.refCount ? `linked from ${gap.refCount} pages` : null, ...demand, gap.status !== "new" ? gap.status : null].filter(Boolean);
  return `- ${gap.type.replace("_", " ")} ${gap.target}${facts.length ? ` (${facts.join(", ")})` : ""}`;
}

/** A short summary per product for Ask and MCP: the top open gaps and the inbox. */
export function requestsSummary(rows: ProductRequests[], maxGaps = 5) {
  return rows.map((row) => {
    const open = row.gaps.filter((gap) => gap.status === "new" || gap.status === "planned");
    const byType = Object.fromEntries(GAP_TYPES.map((type) => [type, row.openByType[type] ?? 0]));
    return {
      project: row.project,
      open_gaps: byType,
      top_gaps: open.slice(0, maxGaps).map((gap) => ({ type: gap.type, target: gap.target, locale: gap.locale, references: gap.refCount, demand: gap.demand, status: gap.status })),
      inbox: { unread: row.inbox.unread, totals: row.inbox.counts },
      last_ok_at: row.lastOkAt,
    };
  });
}

/** The text Ask is given: per product, open gaps by type, the top few, and unread inbox. */
export function requestsAskText(rows: ProductRequests[], maxGaps = 5): string {
  return rows
    .map((row) => {
      const summary = requestsSummary([row], maxGaps)[0];
      const types = Object.entries(summary.open_gaps).filter(([, n]) => n > 0).map(([type, n]) => `${n} ${type.replace("_", " ")}`);
      const open = row.gaps.filter((gap) => gap.status === "new" || gap.status === "planned").slice(0, maxGaps);
      return [
        `Requests for ${row.project}: ${types.length ? `open gaps ${types.join(", ")}` : "no open gaps"}; inbox ${row.inbox.unread} unread.`,
        ...open.map(gapLine),
      ].join("\n");
    })
    .join("\n");
}
