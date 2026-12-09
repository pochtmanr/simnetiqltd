/** Parsing and plain-JSON views of account figures, for the UI, the MCP tools and Ask. Pure. */
import type { AccountRegistration, AccountRow, AccountSource, AccountSummary } from "@/lib/business-os/accounts/types";

const ACCOUNTS_NOTE =
  "Registered accounts as each product's own database reports them. Active means signed in within the window, which undercounts people with a long-lived session. Paying means a paid plan with an active status.";

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function count(value: unknown): number {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
}

const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

function counts(value: unknown): Record<string, number> {
  return Object.fromEntries(Object.entries(record(value) ?? {}).map(([key, n]) => [key, count(n)]));
}

/** The summary object a product reports (snake_case) → figures. Null when it is not an object. */
export function parseAccountSummary(value: unknown): AccountSummary | null {
  const body = record(value);
  if (!body) return null;
  return {
    registered: count(body.registered),
    new7d: count(body.new_7d),
    new30d: count(body.new_30d),
    active7d: count(body.active_7d),
    active30d: count(body.active_30d),
    paying: count(body.paying),
    lastSignupAt: text(body.last_signup_at),
    byProvider: counts(body.by_provider),
    byPlan: counts(body.by_plan),
    paidByBillingProvider: counts(body.paid_by_billing_provider),
    signupsDaily: (Array.isArray(body.signups_daily) ? body.signups_daily : []).flatMap((item) => {
      const row = record(item);
      const date = text(row?.date);
      return row && date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? [{ date, count: count(row.count) }] : [];
    }),
  };
}

export function parseAccountRegistration(value: unknown): AccountRegistration | null {
  const body = record(value);
  if (!body || typeof body.open !== "boolean") return null;
  const methods = Object.fromEntries(
    Object.entries(record(body.methods) ?? {}).map(([surface, list]) => [surface, Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : []]),
  );
  return { open: body.open, methods };
}

/** Counts as "name n, name n", largest first. */
export function splitText(split: Record<string, number>): string {
  return Object.entries(split)
    .sort((a, b) => b[1] - a[1])
    .map(([name, n]) => `${name} ${n}`)
    .join(", ");
}

function scoped(sources: AccountSource[], project?: string | null): AccountSource[] {
  return sources.filter((source) => !project || source.projectSlug === project);
}

/** Per product: totals, splits, sign-ups per day, whether registration is open, and freshness. */
export function accountsOverview(sources: AccountSource[], project?: string | null) {
  return {
    note: ACCOUNTS_NOTE,
    projects: scoped(sources, project).map((source) => ({
      project: source.projectSlug,
      last_ok_at: source.lastOkAt,
      last_error: source.lastError,
      registration: source.registration,
      ...(source.summary
        ? {
            registered: source.summary.registered,
            new_7d: source.summary.new7d,
            new_30d: source.summary.new30d,
            active_7d: source.summary.active7d,
            active_30d: source.summary.active30d,
            paying: source.summary.paying,
            last_signup_at: source.summary.lastSignupAt,
            by_sign_in_provider: source.summary.byProvider,
            by_plan: source.summary.byPlan,
            paid_by_billing_provider: source.summary.paidByBillingProvider,
            signups_daily: source.summary.signupsDaily,
          }
        : {}),
    })),
  };
}

export function accountsList(rows: AccountRow[]) {
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    sign_in_provider: row.provider,
    plan: row.plan,
    status: row.status,
    billing_provider: row.billingProvider,
    created_at: row.createdAt,
    last_sign_in_at: row.lastSignInAt,
  }));
}

/** Plain text for Ask: one paragraph of account figures per product. */
export function accountsAskText(sources: AccountSource[]): string {
  const out = sources.flatMap((source) => {
    const s = source.summary;
    if (!s) return [];
    const registration = source.registration
      ? `Registration is ${source.registration.open ? "open" : "closed"}` +
        (Object.keys(source.registration.methods).length
          ? ` (${Object.entries(source.registration.methods).map(([surface, list]) => `${surface}: ${list.join(", ")}`).join("; ")}). `
          : ". ")
      : "";
    return [
      `${source.projectSlug} (as of ${source.lastOkAt ?? "—"}${source.lastError ? `, last pull failed: ${source.lastError}` : ""}): ` +
        `${s.registered} registered accounts, ${s.new7d} new in the last 7 days, ${s.new30d} in the last 30; ` +
        `${s.active7d} signed in within 7 days, ${s.active30d} within 30; ${s.paying} paying. ` +
        registration +
        `Sign-in providers: ${splitText(s.byProvider) || "—"}. Plans: ${splitText(s.byPlan) || "—"}.` +
        (s.lastSignupAt ? ` Last sign-up ${s.lastSignupAt}.` : ""),
    ];
  });
  return out.length ? [ACCOUNTS_NOTE, ...out].join("\n") : "";
}
