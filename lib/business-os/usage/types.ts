/**
 * How a product is used, as its own internal usage endpoint reports it: figures
 * per UTC day and top lists. Parsing and plain-JSON views for the UI, the MCP
 * tools and Ask. Pure: no server-only imports.
 */

/** The daily figures a product reports, by name. Rates are 0..1 and null on a day with nothing to rate. */
export const USAGE_METRICS = [
  "ask_messages",
  "ask_users",
  "ask_input_tokens",
  "ask_output_tokens",
  "ask_cached_tokens",
  "ask_cost_usd",
  "ask_web_searches",
  "ask_new_conversations",
  "diagnoses",
  "diagnosis_cache_hit_rate",
  "diagnosis_prompt_tokens",
  "diagnosis_completion_tokens",
  "attempts",
  "attempts_correct_rate",
  "attempt_users",
  "saves",
] as const;
export type UsageMetric = (typeof USAGE_METRICS)[number];

export type UsageDay = { date: string } & Record<UsageMetric, number | null>;

export type UsageTop = {
  topics: { topic: string; attempts: number; users: number }[];
  problems: { problem: string; attempts: number; correctRate: number | null }[];
  saved: { kind: string; item: string; saves: number }[];
};

export type UsageSource = {
  projectSlug: string;
  /** Oldest first. */
  days: UsageDay[];
  top: UsageTop | null;
  lastRunAt: string | null;
  lastOkAt: string | null;
  lastError: string | null;
};

export type UsageErrorCode = "unconfigured" | "unauthorized" | "source_unavailable" | "response_invalid" | "store_unavailable";

/** Argument of `business_os.usage_commit(payload jsonb) returns integer` (days written). */
export type UsageCommitPayload = {
  project: string;
  ok: boolean;
  error?: string;
  from?: string;
  to?: string;
  daily?: Record<string, unknown>[];
  top?: Record<string, unknown>;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function num(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.flatMap((item) => (record(item) ? [record(item)!] : [])) : []);

/** One day's figures; a figure the product did not send reads as null. */
export function parseUsageDay(date: string, metrics: unknown): UsageDay | null {
  const body = record(metrics);
  if (!body || !DATE.test(date)) return null;
  return { date, ...(Object.fromEntries(USAGE_METRICS.map((key) => [key, num(body[key])])) as Record<UsageMetric, number | null>) };
}

/** The top lists a product reports (snake_case) → lists. Null when it is not an object. */
export function parseUsageTop(value: unknown): UsageTop | null {
  const body = record(value);
  if (!body) return null;
  return {
    topics: list(body.topics_by_attempts).flatMap((row) => (text(row.topic) ? [{ topic: text(row.topic)!, attempts: num(row.attempts) ?? 0, users: num(row.users) ?? 0 }] : [])),
    problems: list(body.problems_by_attempts).flatMap((row) => (text(row.problem) ? [{ problem: text(row.problem)!, attempts: num(row.attempts) ?? 0, correctRate: num(row.correct_rate) }] : [])),
    saved: list(body.saved).flatMap((row) => (text(row.kind) && text(row.item) ? [{ kind: text(row.kind)!, item: text(row.item)!, saves: num(row.saves) ?? 0 }] : [])),
  };
}

const sum = (days: UsageDay[], key: UsageMetric) => days.reduce((total, day) => total + (day[key] ?? 0), 0);

/** A rate averaged over its base (attempts, diagnoses), not over days. */
function weighted(days: UsageDay[], rate: UsageMetric, base: UsageMetric): number | null {
  const n = sum(days, base);
  return n > 0 ? days.reduce((total, day) => total + (day[rate] ?? 0) * (day[base] ?? 0), 0) / n : null;
}

const round = (value: number | null, places: number) => (value === null ? null : Math.round(value * 10 ** places) / 10 ** places);

/** Days from `today` back over `windowDays` (inclusive), and the window before it. */
function windowOf(days: UsageDay[], today: string, windowDays: number, offset = 0): UsageDay[] {
  const end = Date.parse(`${today}T00:00:00Z`) - offset * windowDays * 86_400_000;
  const start = end - (windowDays - 1) * 86_400_000;
  return days.filter((day) => {
    const at = Date.parse(`${day.date}T00:00:00Z`);
    return at >= start && at <= end;
  });
}

export type UsageTotals = {
  askMessages: number;
  askCostUsd: number;
  askTokens: number;
  askWebSearches: number;
  askNewConversations: number;
  /** Highest number of people asking on one day. */
  askUsersPeak: number;
  diagnoses: number;
  diagnosisCacheHitRate: number | null;
  attempts: number;
  attemptsCorrectRate: number | null;
  saves: number;
};

export function usageTotals(days: UsageDay[]): UsageTotals {
  return {
    askMessages: sum(days, "ask_messages"),
    askCostUsd: round(sum(days, "ask_cost_usd"), 4) ?? 0,
    askTokens: sum(days, "ask_input_tokens") + sum(days, "ask_output_tokens"),
    askWebSearches: sum(days, "ask_web_searches"),
    askNewConversations: sum(days, "ask_new_conversations"),
    askUsersPeak: Math.max(0, ...days.map((day) => day.ask_users ?? 0)),
    diagnoses: sum(days, "diagnoses"),
    diagnosisCacheHitRate: round(weighted(days, "diagnosis_cache_hit_rate", "diagnoses"), 4),
    attempts: sum(days, "attempts"),
    attemptsCorrectRate: round(weighted(days, "attempts_correct_rate", "attempts"), 4),
    saves: sum(days, "saves"),
  };
}

/** The last `windowDays` days and the same span before them. */
export function usageWindows(source: UsageSource, today: string, windowDays = 30) {
  return { current: usageTotals(windowOf(source.days, today, windowDays)), previous: usageTotals(windowOf(source.days, today, windowDays, 1)) };
}

/** One figure per day over the last `windowDays` days, zero where nothing was reported. */
export function usageSpark(source: UsageSource, key: UsageMetric, today: string, windowDays = 30): number[] {
  const byDate = new Map(source.days.map((day) => [day.date, day[key] ?? 0]));
  const end = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: windowDays }, (_, index) => byDate.get(new Date(end - (windowDays - 1 - index) * 86_400_000).toISOString().slice(0, 10)) ?? 0);
}

const USAGE_NOTE =
  "How each product is used, from its own database, per UTC day. Ask is the AI tutor: messages are questions people sent, cost_usd is what the AI provider charged for them. Diagnoses explain a wrong practice answer; a cache hit costs nothing. Attempts are practice-problem steps answered. Saves are items and topics people bookmarked. ai_cost_per_paying_account divides 30-day Ask cost by paying accounts; compare it with the plan price.";

function totalsJson(totals: UsageTotals) {
  return {
    ask_messages: totals.askMessages,
    ask_cost_usd: totals.askCostUsd,
    ask_tokens: totals.askTokens,
    ask_web_searches: totals.askWebSearches,
    ask_new_conversations: totals.askNewConversations,
    ask_users_peak_day: totals.askUsersPeak,
    diagnoses: totals.diagnoses,
    diagnosis_cache_hit_rate: totals.diagnosisCacheHitRate,
    practice_attempts: totals.attempts,
    practice_correct_rate: totals.attemptsCorrectRate,
    saves: totals.saves,
  };
}

/** Per product: 30-day totals against the 30 days before, cost per paying account, top lists and freshness. */
export function usageOverview(sources: UsageSource[], today: string, paying: Record<string, number> = {}, project?: string | null) {
  return {
    note: USAGE_NOTE,
    projects: sources
      .filter((source) => !project || source.projectSlug === project)
      .map((source) => {
        const { current, previous } = usageWindows(source, today);
        const payers = paying[source.projectSlug] ?? 0;
        return {
          project: source.projectSlug,
          last_ok_at: source.lastOkAt,
          last_error: source.lastError,
          last_30_days: totalsJson(current),
          previous_30_days: totalsJson(previous),
          ai_cost_per_paying_account: payers > 0 ? round(current.askCostUsd / payers, 4) : null,
          top_topics_by_attempts: source.top?.topics.slice(0, 10) ?? [],
          top_saved: source.top?.saved.slice(0, 10) ?? [],
        };
      }),
  };
}

const pct = (value: number | null) => (value === null ? "—" : `${Math.round(value * 100)}%`);

/** Plain text for Ask: one paragraph of usage figures per product. */
export function usageAskText(sources: UsageSource[], today: string, paying: Record<string, number> = {}): string {
  const out = sources.flatMap((source) => {
    if (!source.days.length) return [];
    const { current: c, previous: p } = usageWindows(source, today);
    const payers = paying[source.projectSlug] ?? 0;
    const topics = source.top?.topics.slice(0, 5).map((row) => `${row.topic} ${row.attempts}`).join(", ");
    return [
      `${source.projectSlug} usage, last 30 days (previous 30 in brackets; as of ${source.lastOkAt ?? "—"}${source.lastError ? `, last pull failed: ${source.lastError}` : ""}): ` +
        `Ask ${c.askMessages} messages (${p.askMessages}), AI cost $${c.askCostUsd.toFixed(2)} ($${p.askCostUsd.toFixed(2)}), ${c.askTokens} tokens, busiest day ${c.askUsersPeak} people asking; ` +
        (payers > 0 ? `AI cost per paying account $${(c.askCostUsd / payers).toFixed(2)} across ${payers} paying. ` : "") +
        `${c.diagnoses} answer diagnoses, cache hit rate ${pct(c.diagnosisCacheHitRate)}. ` +
        `Practice: ${c.attempts} attempts (${p.attempts}), ${pct(c.attemptsCorrectRate)} correct. Saves: ${c.saves} (${p.saves}).` +
        (topics ? ` Most practised topics: ${topics}.` : ""),
    ];
  });
  return out.length ? [USAGE_NOTE, ...out].join("\n") : "";
}

/** Paying accounts per product, from the accounts figures, for cost per paying account. */
export function payingByProject(accounts: { projectSlug: string; summary: { paying: number } | null }[] | null): Record<string, number> {
  return Object.fromEntries((accounts ?? []).map((source) => [source.projectSlug, source.summary?.paying ?? 0]));
}
