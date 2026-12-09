/**
 * App figures from RevenueCat, worked out once for the RevenueCat tab, the
 * valuation export, the MCP tools and Ask. Pure: no I/O.
 *
 * Rates are always computed from their parts, so they are right for any period.
 * These are RevenueCat's store estimates in its reporting currency, not the books.
 */
import type { RcAgg, RcMonth } from "@/lib/business-os/rc/view";

export type AppKind = "subscription" | "purchases";

/** Everything known about one app (or several, summed) for one window. Null where there is no data. */
export type AppFigures = {
  revenue: number | null;
  proceeds: number | null;
  revenueNet: number | null;
  revenueGross: number | null;
  refunds: number | null;
  transactions: number | null;
  refundedTransactions: number | null;
  refundRate: number | null;
  avgTransaction: number | null;
  storeFee: number | null;
  customersNew: number | null;
  payingCustomers7d: number | null;
  conversion: number | null;
  ltv30d: number | null;
  arpu30d: number | null;
  payingCustomers30d: number | null;
  arppu30d: number | null;
  mrr: number | null;
  arr: number | null;
  actives: number | null;
  activesNew: number | null;
  trials: number | null;
  trialsNew: number | null;
  trialsStarted: number | null;
  trialsConverted: number | null;
  trialConversion: number | null;
  churnedActives: number | null;
  churnedVoluntary: number | null;
  churnedInvoluntary: number | null;
  churnRate: number | null;
  mrrNew: number | null;
  mrrResubscription: number | null;
  mrrExpansion: number | null;
  mrrChurned: number | null;
  mrrContraction: number | null;
  mrrNet: number | null;
};

const ratio = (part: number | null, whole: number | null) => (part === null || whole === null || whole === 0 ? null : part / whole);
const sum = (...values: (number | null)[]) => (values.every((v) => v === null) ? null : values.reduce<number>((acc, v) => acc + (v ?? 0), 0));

/** The total of one chart over the chosen apps (all when null). */
export function total(aggs: RcAgg[], chart: string, projects: string[] | null = null): number | null {
  const rows = aggs.filter((a) => a.chart === chart && a.dim === "total" && (!projects || projects.includes(a.project)));
  return rows.length ? rows.reduce((acc, row) => acc + row.value, 0) : null;
}

export function appFigures(aggs: RcAgg[], projects: string[] | null = null): AppFigures {
  const v = (chart: string) => total(aggs, chart, projects);
  const revenue = v("revenue");
  const proceeds = v("proceeds");
  const revenueGross = v("revenue_gross");
  const transactions = v("transactions");
  const refundedTransactions = v("refunded_transactions");
  const customersNew = v("customers_new");
  const payingCustomers7d = v("paying_customers_7d");
  const ltv30d = v("ltv_30d");
  const payingCustomers30d = v("paying_customers_30d");
  const mrr = v("mrr");
  const actives = v("actives");
  const activesNew = v("actives_new");
  const churnedActives = v("churned_actives");
  const trialsStarted = v("trials_started");
  const trialsConverted = v("trials_converted");
  const mrrMoves = { mrrNew: v("mrr_new"), mrrResubscription: v("mrr_resubscription"), mrrExpansion: v("mrr_expansion"), mrrChurned: v("mrr_churned"), mrrContraction: v("mrr_contraction") };
  // Subscriptions at the start = at the end − new + churned. Churn is churned ÷ that.
  const activesStart = actives === null ? null : actives - (activesNew ?? 0) + (churnedActives ?? 0);
  const storeFee = ratio(proceeds, revenue);
  const gained = sum(mrrMoves.mrrNew, mrrMoves.mrrResubscription, mrrMoves.mrrExpansion);
  const lost = sum(mrrMoves.mrrChurned, mrrMoves.mrrContraction);
  return {
    revenue,
    proceeds,
    revenueNet: v("revenue_net"),
    revenueGross,
    refunds: revenueGross === null || revenue === null ? null : Math.max(0, revenueGross - revenue),
    transactions,
    refundedTransactions,
    refundRate: ratio(refundedTransactions, transactions),
    avgTransaction: ratio(revenue, transactions),
    storeFee: storeFee === null ? null : 1 - storeFee,
    customersNew,
    payingCustomers7d,
    conversion: ratio(payingCustomers7d, customersNew),
    ltv30d,
    arpu30d: ratio(ltv30d, customersNew),
    payingCustomers30d,
    arppu30d: ratio(ltv30d, payingCustomers30d),
    mrr,
    arr: mrr === null ? null : mrr * 12,
    actives,
    activesNew,
    trials: v("trials"),
    trialsNew: v("trials_new"),
    trialsStarted,
    trialsConverted,
    trialConversion: ratio(trialsConverted, trialsStarted),
    churnedActives,
    churnedVoluntary: v("churned_voluntary"),
    churnedInvoluntary: v("churned_involuntary"),
    churnRate: activesStart !== null && activesStart > 0 ? ratio(churnedActives, activesStart) : null,
    ...mrrMoves,
    mrrNet: gained === null && lost === null ? null : (gained ?? 0) - (lost ?? 0),
  };
}

/** Subscription apps have had MRR or active subscriptions at some point; the rest sell one-time purchases. */
export function appKind(monthly: RcMonth[], project: string): AppKind {
  return monthly.some((m) => m.project === project && (m.chart === "mrr" || m.chart === "actives") && m.value > 0) ? "subscription" : "purchases";
}

/** The change from previous to current, as a fraction (0.12 = +12%). Null without a non-zero base. */
export function growth(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return (current - previous) / Math.abs(previous);
}

/* ---------- Breakdowns ---------- */

export type BreakdownDim = "product" | "country" | "store";
export type BreakdownRow = {
  /** The app, for products and stores. Countries are summed across the chosen apps. */
  project: string | null;
  segment: string;
  label: string;
  revenue: number | null;
  transactions: number | null;
  proceeds: number | null;
  customersNew: number | null;
  actives: number | null;
  mrr: number | null;
  /** Share of the chosen apps' revenue. */
  share: number | null;
  avgPrice: number | null;
};

/** Store, product or country rows, biggest revenue first. `labels` maps product ids to names. */
export function breakdown(aggs: RcAgg[], dim: BreakdownDim, projects: string[] | null = null, labels: Record<string, Record<string, string>> = {}): BreakdownRow[] {
  const byApp = dim !== "country";
  const rows = new Map<string, BreakdownRow>();
  for (const agg of aggs) {
    if (agg.dim !== dim || (projects && !projects.includes(agg.project))) continue;
    const key = byApp ? `${agg.project}|${agg.segment}` : agg.segment;
    let row = rows.get(key);
    if (!row) {
      row = {
        project: byApp ? agg.project : null,
        segment: agg.segment,
        label: dim === "product" ? (labels[agg.project]?.[agg.segment] ?? agg.segment) : agg.segment,
        revenue: null,
        transactions: null,
        proceeds: null,
        customersNew: null,
        actives: null,
        mrr: null,
        share: null,
        avgPrice: null,
      };
      rows.set(key, row);
    }
    const field = ({ revenue: "revenue", transactions: "transactions", proceeds: "proceeds", customers_new: "customersNew", actives: "actives", mrr: "mrr" } as const)[agg.chart as "revenue"];
    if (field) row[field] = (row[field] ?? 0) + agg.value;
  }
  const all = total(aggs, "revenue", projects);
  return [...rows.values()]
    .map((row) => ({ ...row, share: ratio(row.revenue, all), avgPrice: ratio(row.revenue, row.transactions) }))
    .sort((a, b) => (b.revenue ?? 0) - (a.revenue ?? 0) || (b.actives ?? 0) - (a.actives ?? 0) || (b.customersNew ?? 0) - (a.customersNew ?? 0) || a.label.localeCompare(b.label));
}

/* ---------- Monthly history and valuation figures ---------- */

export type MonthRow = {
  /** YYYY-MM */
  month: string;
  revenue: number | null;
  proceeds: number | null;
  refunds: number | null;
  transactions: number | null;
  customersNew: number | null;
  payingCustomers7d: number | null;
  mrr: number | null;
  actives: number | null;
  trialsNew: number | null;
  churnedActives: number | null;
};

const MONTH_FIELDS = {
  revenue: "revenue",
  proceeds: "proceeds",
  transactions: "transactions",
  customers_new: "customersNew",
  paying_customers_7d: "payingCustomers7d",
  mrr: "mrr",
  actives: "actives",
  trials_new: "trialsNew",
  churned_actives: "churnedActives",
} as const;

/** One row per month from the first month with revenue to the last month with any data, oldest first. */
export function monthlyRows(monthly: RcMonth[], projects: string[] | null = null): MonthRow[] {
  const scoped = monthly.filter((m) => !projects || projects.includes(m.project));
  const gross = new Map<string, number>();
  const rows = new Map<string, MonthRow>();
  const row = (month: string) => {
    let r = rows.get(month);
    if (!r) {
      r = { month, revenue: null, proceeds: null, refunds: null, transactions: null, customersNew: null, payingCustomers7d: null, mrr: null, actives: null, trialsNew: null, churnedActives: null };
      rows.set(month, r);
    }
    return r;
  };
  for (const m of scoped) {
    const month = m.month.slice(0, 7);
    if (m.chart === "revenue_gross") gross.set(month, (gross.get(month) ?? 0) + m.value);
    const field = MONTH_FIELDS[m.chart as keyof typeof MONTH_FIELDS];
    if (!field) continue;
    const r = row(month);
    r[field] = (r[field] ?? 0) + m.value;
  }
  for (const [month, value] of gross) {
    const r = row(month);
    if (r.revenue !== null) r.refunds = Math.max(0, value - r.revenue);
  }
  const sorted = [...rows.values()].sort((a, b) => a.month.localeCompare(b.month));
  const first = sorted.findIndex((r) => (r.revenue ?? 0) > 0 || (r.actives ?? 0) > 0);
  return first < 0 ? [] : sorted.slice(first);
}

export type Totals = { revenue: number; proceeds: number; refunds: number; transactions: number; customersNew: number; months: number };
export type Valuation = {
  firstMonth: string | null;
  /** The last finished month, YYYY-MM. */
  lastFullMonth: string | null;
  allTime: Totals;
  /** The last 12 finished months, and the 12 before them. */
  ttm: Totals;
  previousTtm: Totals;
  ttmGrowth: number | null;
  /** The last 3 finished months, annualised (× 4). */
  runRate: { revenue: number; proceeds: number } | null;
  /** Month-on-month revenue growth averaged over the last 6 finished months. */
  avgMonthlyGrowth: number | null;
  mrr: number | null;
  arr: number | null;
};

function totals(rows: MonthRow[]): Totals {
  return rows.reduce<Totals>(
    (acc, r) => ({
      revenue: acc.revenue + (r.revenue ?? 0),
      proceeds: acc.proceeds + (r.proceeds ?? 0),
      refunds: acc.refunds + (r.refunds ?? 0),
      transactions: acc.transactions + (r.transactions ?? 0),
      customersNew: acc.customersNew + (r.customersNew ?? 0),
      months: acc.months + 1,
    }),
    { revenue: 0, proceeds: 0, refunds: 0, transactions: 0, customersNew: 0, months: 0 },
  );
}

const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

/** The figures a buyer asks for first, from the monthly history. `today` is a London date. */
export function valuation(rows: MonthRow[], today: string): Valuation {
  const lastFullMonth = shiftMonth(today.slice(0, 7), -1);
  const finished = rows.filter((r) => r.month <= lastFullMonth);
  const within = (from: string, to: string) => finished.filter((r) => r.month >= from && r.month <= to);
  const ttm = totals(within(shiftMonth(lastFullMonth, -11), lastFullMonth));
  const previousTtm = totals(within(shiftMonth(lastFullMonth, -23), shiftMonth(lastFullMonth, -12)));
  const last3 = within(shiftMonth(lastFullMonth, -2), lastFullMonth);
  const recent = within(shiftMonth(lastFullMonth, -6), lastFullMonth);
  const steps: number[] = [];
  for (let i = 1; i < recent.length; i += 1) {
    const step = growth(recent[i].revenue, recent[i - 1].revenue);
    if (step !== null) steps.push(step);
  }
  const latest = [...rows].reverse().find((r) => r.mrr !== null);
  const mrr = latest?.mrr ?? null;
  return {
    firstMonth: rows[0]?.month ?? null,
    lastFullMonth: finished.length ? lastFullMonth : null,
    allTime: totals(rows),
    ttm,
    previousTtm,
    ttmGrowth: previousTtm.months ? growth(ttm.revenue, previousTtm.revenue) : null,
    runRate: last3.length ? { revenue: (totals(last3).revenue / last3.length) * 12, proceeds: (totals(last3).proceeds / last3.length) * 12 } : null,
    avgMonthlyGrowth: steps.length ? steps.reduce((a, b) => a + b, 0) / steps.length : null,
    mrr,
    arr: mrr === null ? null : mrr * 12,
  };
}

/** Rounds money to cents and rates to 4 places, for JSON that agents read. */
export function rounded<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, v) => (typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 10_000) / 10_000 : v))) as T;
}
