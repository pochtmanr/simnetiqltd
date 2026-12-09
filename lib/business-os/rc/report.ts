/**
 * App figures from RevenueCat as plain JSON, for the valuation export, the
 * Business OS MCP tools and Ask. Pure: takes loaded RcData.
 */
import en from "@/messages/business-os/en.json";
import { appFigures, appKind, breakdown, monthlyRows, rounded, valuation, type AppKind, type BreakdownDim } from "@/lib/business-os/rc/summary";
import { rcCurrency, type RcData } from "@/lib/business-os/rc/view";

export const RC_NOTE =
  "RevenueCat store estimates in the stated currency: revenue is what customers paid (before the store fee), proceeds are what Apple and Google pay out after it. Not the company books: Sales and Profit in Business OS come from the ledger.";

const NAMES: Record<string, string> = en.sections.rc.project;
export const rcAppName = (slug: string) => NAMES[slug] ?? slug;

/** The configured apps, or just the one asked for. Null scope means all. */
export function rcApps(rc: RcData, app: string | null): { slugs: string[]; scope: string[] | null } | { error: string } {
  const slugs = rc.projects.filter((p) => p.configured).map((p) => p.slug);
  if (app === null) return { slugs, scope: null };
  return slugs.includes(app) ? { slugs: [app], scope: [app] } : { error: "unknown_app" };
}

const status = (rc: RcData, slug: string) => {
  const p = rc.projects.find((x) => x.slug === slug);
  return { first_day: p?.firstDay ?? null, synced_at: p?.fetchedAt ?? null, last_error: p?.lastError ?? null };
};

/** Per app: kind, freshness and the valuation figures (TTM, run-rate, all-time, growth, MRR/ARR). */
export function rcOverview(rc: RcData, slugs: string[], today: string) {
  const apps = slugs.map((slug) => ({ app: slug, name: rcAppName(slug), kind: appKind(rc.monthly, slug) as AppKind, ...status(rc, slug), valuation: valuation(monthlyRows(rc.monthly, [slug]), today) }));
  return rounded({ currency: rcCurrency(rc.projects), note: RC_NOTE, apps, all_apps: valuation(monthlyRows(rc.monthly, slugs), today) });
}

/** Period figures per app and for the chosen apps together, with the window before for comparison. */
export function rcMetrics(rc: RcData, slugs: string[], scope: string[] | null) {
  return rounded({
    currency: rcCurrency(rc.projects),
    note: RC_NOTE,
    period: { from: rc.from, to: rc.to },
    previous_period: { from: rc.prevFrom, to: rc.prevTo },
    apps: slugs.map((slug) => ({ app: slug, name: rcAppName(slug), kind: appKind(rc.monthly, slug), current: appFigures(rc.period, [slug]), previous: appFigures(rc.previous, [slug]) })),
    total: { current: appFigures(rc.period, scope), previous: appFigures(rc.previous, scope) },
  });
}

export function rcBreakdown(rc: RcData, dim: BreakdownDim, scope: string[] | null) {
  const labels = Object.fromEntries(rc.projects.map((p) => [p.slug, p.labels ?? {}]));
  const rows = breakdown(rc.period, dim, scope, labels).map(({ project, ...row }) => ({ app: project, ...row }));
  return rounded({ currency: rcCurrency(rc.projects), note: RC_NOTE, period: { from: rc.from, to: rc.to }, dim, rows });
}

/** Month-by-month history per app and in total, optionally limited to [from, to] months (YYYY-MM). */
export function rcMonthly(rc: RcData, slugs: string[], scope: string[] | null, range: { from: string | null; to: string | null } = { from: null, to: null }) {
  const within = <T extends { month: string }>(rows: T[]) => rows.filter((r) => (!range.from || r.month >= range.from) && (!range.to || r.month <= range.to));
  return rounded({
    currency: rcCurrency(rc.projects),
    note: RC_NOTE,
    apps: slugs.map((slug) => ({ app: slug, name: rcAppName(slug), kind: appKind(rc.monthly, slug), months: within(monthlyRows(rc.monthly, [slug])) })),
    total: within(monthlyRows(rc.monthly, scope)),
  });
}

/** Everything at once, for the "Download for valuation" file. `rc` should cover the whole history. */
export function rcValuationExport(rc: RcData, slugs: string[], scope: string[] | null, today: string, generatedAt: string) {
  const labels = Object.fromEntries(rc.projects.map((p) => [p.slug, p.labels ?? {}]));
  // Rows are for one app already, so the app column is left out.
  const all = (dim: BreakdownDim, slug: string) => breakdown(rc.period, dim, [slug], labels).map((row) => ({ ...row, project: undefined }));
  return rounded({
    generated_at: generatedAt,
    currency: rcCurrency(rc.projects),
    note: RC_NOTE,
    history_window: { from: rc.from, to: rc.to },
    apps: slugs.map((slug) => {
      const months = monthlyRows(rc.monthly, [slug]);
      return {
        app: slug,
        name: rcAppName(slug),
        kind: appKind(rc.monthly, slug),
        ...status(rc, slug),
        valuation: valuation(months, today),
        all_time: appFigures(rc.period, [slug]),
        monthly: months,
        products: all("product", slug),
        countries: all("country", slug),
        stores: all("store", slug),
      };
    }),
    all_apps: { valuation: valuation(monthlyRows(rc.monthly, scope), today), all_time: appFigures(rc.period, scope), monthly: monthlyRows(rc.monthly, scope) },
  });
}

/** The monthly history as CSV: one row per app per month, then the totals. */
export function rcMonthlyCsv(rc: RcData, slugs: string[], scope: string[] | null): string {
  const head = ["app", "month", "revenue", "proceeds", "refunds", "transactions", "new_customers", "paying_customers_7d", "mrr_month_end", "active_subscriptions_month_end", "trials_started", "subscriptions_ended"];
  const cell = (v: number | string | null) => (v === null ? "" : typeof v === "number" ? String(Math.round(v * 100) / 100) : /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [head.join(",")];
  const add = (app: string, rows: ReturnType<typeof monthlyRows>) => {
    for (const r of rows) lines.push([app, r.month, r.revenue, r.proceeds, r.refunds, r.transactions, r.customersNew, r.payingCustomers7d, r.mrr, r.actives, r.trialsNew, r.churnedActives].map(cell).join(","));
  };
  for (const slug of slugs) add(slug, monthlyRows(rc.monthly, [slug]));
  if (slugs.length > 1) add("all", monthlyRows(rc.monthly, scope));
  return `${lines.join("\n")}\n`;
}

/** A short plain-text block for Ask: per app, the valuation figures and the last 12 months. */
export function rcAskText(rc: RcData, today: string): string {
  const slugs = rc.projects.filter((p) => p.configured && p.fetchedAt).map((p) => p.slug);
  if (!slugs.length) return "";
  const currency = rcCurrency(rc.projects);
  const n = (v: number | null) => (v === null ? "—" : String(Math.round(v * 100) / 100));
  const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 1000) / 10}%`);
  const out = [`Currency ${currency}. ${RC_NOTE}`];
  for (const slug of slugs) {
    const months = monthlyRows(rc.monthly, [slug]);
    const v = valuation(months, today);
    out.push(
      `${rcAppName(slug)} (${appKind(rc.monthly, slug) === "subscription" ? "subscriptions" : "one-time purchases"}), first sale ${v.firstMonth ?? "—"}: last 12 months revenue ${n(v.ttm.revenue)}, proceeds ${n(v.ttm.proceeds)}, growth on the 12 before ${pct(v.ttmGrowth)}; run-rate ${n(v.runRate?.revenue ?? null)}/year; all-time revenue ${n(v.allTime.revenue)}; MRR ${n(v.mrr)}.`,
    );
    out.push(`  month | revenue | proceeds | refunds | transactions | new customers | MRR`);
    for (const r of months.slice(-12)) out.push(`  ${r.month} | ${n(r.revenue)} | ${n(r.proceeds)} | ${n(r.refunds)} | ${n(r.transactions)} | ${n(r.customersNew)} | ${n(r.mrr)}`);
  }
  return out.join("\n");
}
