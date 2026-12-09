/** Pure figures for the RevenueCat tab, the Dashboard Apps row, Sales and Audience. Window and monthly sums are in summary.ts. */

export type RcDay = { project: string; chart: string; segment: string; day: string; value: number };
/** A figure for a whole window: a flow summed or a stock on the last day, per project, chart and split. */
export type RcAgg = { project: string; chart: string; dim: string; segment: string; value: number };
/** A monthly total: flows summed, stocks on the month's last day. `month` is the first day of the month. */
export type RcMonth = { project: string; chart: string; month: string; value: number };
export type RcProjectStatus = {
  slug: string;
  configured: boolean;
  /** Product id → display name. */
  labels?: Record<string, string>;
  /** The first day with revenue, once the whole history has been read. */
  firstDay?: string | null;
  currency: string | null;
  overview: Record<string, number>;
  fetchedAt: string | null;
  lastRunAt: string | null;
  lastError: string | null;
};
export type RcData = {
  /** London calendar days, inclusive. */
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  projects: RcProjectStatus[];
  /** Daily totals and store splits of the charts drawn as trends (DAILY_CHARTS), for both windows. */
  days: RcDay[];
  /** Every figure for [from, to] and for the window before it. */
  period: RcAgg[];
  previous: RcAgg[];
  /** Monthly totals for the whole history. */
  monthly: RcMonth[];
};

/** Charts loaded day by day for sparklines and trend charts. Everything else comes as window or monthly sums. */
export const DAILY_CHARTS = ["revenue", "transactions", "proceeds", "mrr", "actives", "trials", "customers_new"];

/** Charts that are counts at a moment: the period shows the last day's value, not a sum. */
export const STOCKS = new Set(["mrr", "actives", "trials"]);

const dayIndex = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
const dayString = (index: number) => new Date(index * 86_400_000).toISOString().slice(0, 10);

/** The window of the same length just before [from, to]. */
export function previousWindow(from: string, to: string): { prevFrom: string; prevTo: string } {
  const span = dayIndex(to) - dayIndex(from) + 1;
  return { prevFrom: dayString(dayIndex(from) - span), prevTo: dayString(dayIndex(from) - 1) };
}

function pick(days: RcDay[], chart: string, from: string, to: string, projects: string[] | null, segment = "total"): RcDay[] {
  return days.filter((d) => d.chart === chart && d.segment === segment && d.day >= from && d.day <= to && (!projects || projects.includes(d.project)));
}

/** A period figure for one chart: sum for flows, last-day total for stocks. Null when there is no data at all. */
export function periodValue(days: RcDay[], chart: string, from: string, to: string, projects: string[] | null = null, segment = "total"): number | null {
  const rows = pick(days, chart, from, to, projects, segment);
  if (rows.length === 0) return null;
  if (!STOCKS.has(chart)) return rows.reduce((sum, row) => sum + row.value, 0);
  const last = rows.reduce((max, row) => (row.day > max ? row.day : max), rows[0].day);
  return rows.filter((row) => row.day === last).reduce((sum, row) => sum + row.value, 0);
}

export function rcDelta(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 100);
}

/** Buckets for a chart: days for spans up to ~2 months, months beyond. */
export function rcBuckets(from: string, to: string): { key: string; from: string; to: string }[] {
  const start = dayIndex(from);
  const end = dayIndex(to);
  if (end - start <= 62) return Array.from({ length: end - start + 1 }, (_, i) => ({ key: dayString(start + i), from: dayString(start + i), to: dayString(start + i) }));
  const buckets: { key: string; from: string; to: string }[] = [];
  let cursor = from;
  while (cursor <= to) {
    const [y, m] = cursor.split("-").map(Number);
    const monthEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    buckets.push({ key: cursor.slice(0, 7), from: cursor, to: monthEnd < to ? monthEnd : to });
    cursor = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  }
  return buckets;
}

/** One series per key (project or store) over the buckets. */
export function rcSeries(days: RcDay[], chart: string, from: string, to: string, by: "project" | "segment", projects: string[] | null = null): { buckets: string[]; keys: string[]; values: Record<string, (number | null)[]> } {
  const buckets = rcBuckets(from, to);
  const scoped = days.filter((d) => d.chart === chart && d.day >= from && d.day <= to && (!projects || projects.includes(d.project)) && (by === "segment" ? d.segment !== "total" : d.segment === "total"));
  const keys = [...new Set(scoped.map((d) => (by === "project" ? d.project : d.segment)))].sort();
  const values: Record<string, (number | null)[]> = {};
  for (const key of keys) {
    const mine = scoped.filter((d) => (by === "project" ? d.project : d.segment) === key);
    values[key] = buckets.map((bucket) => periodValue(mine, chart, bucket.from, bucket.to, null, mine[0]?.segment ?? "total"));
  }
  return { buckets: buckets.map((b) => b.key), keys, values };
}

/** Sparkline points (one per bucket) for the total of a chart. */
export function rcSpark(days: RcDay[], chart: string, from: string, to: string, projects: string[] | null = null): (number | null)[] {
  return rcBuckets(from, to).map((bucket) => periodValue(days, chart, bucket.from, bucket.to, projects));
}

/** The oldest successful fetch among configured projects, or null when none has synced. */
export function rcAsOf(projects: RcProjectStatus[]): string | null {
  const times = projects.filter((p) => p.configured && p.fetchedAt).map((p) => p.fetchedAt as string);
  return times.length === 0 ? null : times.sort()[0];
}

/** More than two hours without a successful fetch. */
export function rcStale(projects: RcProjectStatus[], now: Date): boolean {
  const asOf = rcAsOf(projects);
  return asOf !== null && now.getTime() - Date.parse(asOf) > 2 * 3_600_000;
}

/** USD unless every configured project agrees on something else. */
export function rcCurrency(projects: RcProjectStatus[]): string {
  const set = new Set(projects.map((p) => p.currency).filter(Boolean));
  return set.size === 1 ? ([...set][0] as string) : "USD";
}

/** Each app's part of a chart's period total, biggest first. Shares are whole percents that add to 100 (largest remainder). Empty when the total is nothing. */
export function rcSplit(days: RcDay[], chart: string, from: string, to: string, slugs: string[]): { slug: string; value: number; share: number }[] {
  const rows = slugs.map((slug) => ({ slug, value: periodValue(days, chart, from, to, [slug]) ?? 0 })).sort((a, b) => b.value - a.value);
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  if (total <= 0) return [];
  const exact = rows.map((row) => (row.value / total) * 100);
  const shares = exact.map(Math.floor);
  let left = 100 - shares.reduce((sum, n) => sum + n, 0);
  // Ties keep the sort order, so the bigger app gets the spare point.
  const order = exact.map((value, index) => ({ index, rest: value - shares[index] })).sort((a, b) => b.rest - a.rest);
  for (const { index } of order) {
    if (left-- <= 0) break;
    shares[index] += 1;
  }
  return rows.map((row, index) => ({ ...row, share: shares[index] }));
}
