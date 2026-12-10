/**
 * Figures behind the RevenueCat tab's chart popup, live legends and sortable tables.
 * Pure and safe on the client: the server builds an RcTrend, the browser reshapes it.
 *
 * Every value goes through appFigures, so a bucket's rate is worked out from its
 * parts exactly as the KPI cards do it, and period totals are the cards' own totals.
 */
import { appFigures, growth, type AppFigures } from "@/lib/business-os/rc/summary";
import { STOCKS, type RcAgg, type RcDay, type RcMonth } from "@/lib/business-os/rc/view";
import type { BosTranslate } from "@/lib/business-os/t";
import { digitSeparator, formatMoney, groupDigits } from "@/lib/business-os/workspace/format";

export type RcUnit = "money" | "count" | "percent";
export type RcMetric = {
  figure: keyof AppFigures;
  unit: RcUnit;
  /** A count at a moment (last value), not a sum over the period. */
  stock: boolean;
  /** Apps can be stacked and shown as shares of a whole. Rates and averages cannot. */
  additive: boolean;
  goodWhenUp: boolean;
  /** Loaded day by day (or derived from charts that are). The rest exist by month only. */
  daily: boolean;
};

export const RC_METRICS = {
  revenue: { figure: "revenue", unit: "money", stock: false, additive: true, goodWhenUp: true, daily: true },
  proceeds: { figure: "proceeds", unit: "money", stock: false, additive: true, goodWhenUp: true, daily: true },
  avgTransaction: { figure: "avgTransaction", unit: "money", stock: false, additive: false, goodWhenUp: true, daily: true },
  refunds: { figure: "refunds", unit: "money", stock: false, additive: true, goodWhenUp: false, daily: false },
  customersNew: { figure: "customersNew", unit: "count", stock: false, additive: true, goodWhenUp: true, daily: true },
  arppu: { figure: "arppu30d", unit: "money", stock: false, additive: false, goodWhenUp: true, daily: false },
  mrr: { figure: "mrr", unit: "money", stock: true, additive: true, goodWhenUp: true, daily: true },
  actives: { figure: "actives", unit: "count", stock: true, additive: true, goodWhenUp: true, daily: true },
  trials: { figure: "trials", unit: "count", stock: true, additive: true, goodWhenUp: true, daily: true },
  churn: { figure: "churnRate", unit: "percent", stock: false, additive: false, goodWhenUp: false, daily: false },
  trialConversion: { figure: "trialConversion", unit: "percent", stock: false, additive: false, goodWhenUp: true, daily: false },
  // Can be negative, so it is never stacked or shown as a share.
  mrrNet: { figure: "mrrNet", unit: "money", stock: false, additive: false, goodWhenUp: true, daily: false },
} satisfies Record<string, RcMetric>;
export type RcMetricId = keyof typeof RC_METRICS;

/* ---------- Windows ---------- */

/** One list of totals per bucket, plus the totals of the whole window. */
export type RcWindow = { keys: string[]; aggs: RcAgg[][]; sum: RcAgg[] };

const agg = (project: string, chart: string, value: number): RcAgg => ({ project, chart, dim: "total", segment: "total", value });

/** Daily totals grouped into buckets in one pass: flows summed, stocks on the bucket's last day. */
export function dayAggs(days: RcDay[], buckets: { key: string; from: string; to: string }[]): RcAgg[][] {
  if (buckets.length === 0) return [];
  const byDay = buckets[0].key.length === 10;
  const index = new Map(buckets.map((bucket, i) => [bucket.key, i]));
  const from = buckets[0].from;
  const to = buckets[buckets.length - 1].to;
  const cells = buckets.map(() => new Map<string, { row: RcAgg; day: string }>());
  for (const d of days) {
    if (d.segment !== "total" || d.day < from || d.day > to) continue;
    const i = index.get(byDay ? d.day : d.day.slice(0, 7));
    if (i === undefined) continue;
    const key = `${d.project}|${d.chart}`;
    const hit = cells[i].get(key);
    if (!hit) cells[i].set(key, { row: agg(d.project, d.chart, d.value), day: d.day });
    else if (!STOCKS.has(d.chart)) hit.row.value += d.value;
    else if (d.day >= hit.day) {
      hit.row.value = d.value;
      hit.day = d.day;
    }
  }
  return cells.map((cell) => [...cell.values()].map((hit) => hit.row));
}

/** Monthly totals for the given months (YYYY-MM), in that order. */
export function monthAggs(monthly: RcMonth[], months: string[]): RcAgg[][] {
  const index = new Map(months.map((month, i) => [month, i]));
  const out: RcAgg[][] = months.map(() => []);
  for (const m of monthly) {
    const i = index.get(m.month.slice(0, 7));
    if (i !== undefined) out[i].push(agg(m.project, m.chart, m.value));
  }
  return out;
}

/** Totals of several buckets in time order: flows summed, stocks from the latest bucket that has one. */
export function mergeAggs(buckets: RcAgg[][]): RcAgg[] {
  const rows = new Map<string, RcAgg>();
  for (const bucket of buckets) {
    for (const row of bucket) {
      const key = `${row.project}|${row.chart}`;
      const hit = rows.get(key);
      if (!hit) rows.set(key, { ...row });
      else if (STOCKS.has(row.chart)) hit.value = row.value;
      else hit.value += row.value;
    }
  }
  return [...rows.values()];
}

/** `count` months ending `back` months before `end` (YYYY-MM), oldest first. */
export function monthKeys(end: string, count: number, back = 0): string[] {
  const [y, m] = end.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(y, m - 1 - back - (count - 1 - i), 1)).toISOString().slice(0, 7));
}

/** Lines the earlier window up with the later one from the end: last bucket against last bucket. */
export function alignRight<T>(items: T[], length: number): (T | null)[] {
  const shift = length - items.length;
  return Array.from({ length }, (_, i) => (i - shift >= 0 ? items[i - shift] : null));
}

/* ---------- Trends ---------- */

export type RcSeriesSpec = { key: string; label: string; color: number; figure: keyof AppFigures; projects: string[] | null };
export type RcFigure = { now: number | null; before: number | null };
export type RcTrendView = {
  labels: string[];
  /** The earlier bucket each bucket is compared with, null where there is none. */
  prevLabels: (string | null)[];
  /** By series key; "total" too when the trend has one. */
  current: Record<string, (number | null)[]>;
  previous: Record<string, (number | null)[]>;
  /** The whole window, by series key and "total". */
  figures: Record<string, RcFigure>;
  /** Which dates are compared, in words. */
  caption: string;
  note: string | null;
  /** The window as a file-name part, e.g. "2026-12-01_2026-12-31". */
  file: string;
};
export type RcTrend = {
  id: string;
  title: string;
  unit: RcUnit;
  currency: string;
  stock: boolean;
  additive: boolean;
  goodWhenUp: boolean;
  series: { key: string; label: string; color: number }[];
  hasTotal: boolean;
  /** The selected period, bucket by bucket. Null for figures kept by month only. */
  period: RcTrendView | null;
  /** The last 12 months against the 12 before. */
  months: RcTrendView | null;
};

export const TOTAL = "total";

/** One view of a trend: each series over the window's buckets, the earlier window aligned beside it. */
export function trendView(
  now: RcWindow,
  before: RcWindow,
  series: RcSeriesSpec[],
  total: Pick<RcSeriesSpec, "figure" | "projects"> | null,
  text: { label: (key: string) => string; caption: string; note?: string | null; file?: string },
  /** The window's own totals when they are known better than the buckets' sum (the KPI cards' aggregates). */
  whole?: { now: RcAgg[]; before: RcAgg[] },
): RcTrendView {
  const specs = total ? [...series, { key: TOTAL, ...total }] : series;
  const length = now.keys.length;
  const values = (window: RcWindow, spec: Pick<RcSeriesSpec, "figure" | "projects">) => window.aggs.map((bucket) => appFigures(bucket, spec.projects)[spec.figure]);
  const view: RcTrendView = {
    labels: now.keys.map(text.label),
    prevLabels: alignRight(before.keys.map(text.label), length),
    current: {},
    previous: {},
    figures: {},
    caption: text.caption,
    note: text.note ?? null,
    file: text.file ?? "",
  };
  for (const spec of specs) {
    view.current[spec.key] = values(now, spec);
    view.previous[spec.key] = alignRight(values(before, spec), length);
    view.figures[spec.key] = { now: appFigures(whole?.now ?? now.sum, spec.projects)[spec.figure], before: appFigures(whole?.before ?? before.sum, spec.projects)[spec.figure] };
  }
  return view;
}

/* ---------- Reshaping for the chart, the table and the files ---------- */

export const prevKey = (key: string) => `${key}__prev`;

export type RcChartRow = { label: string; prevLabel: string | null } & Record<string, number | string | null>;

/**
 * Chart rows for the chosen series. `share` turns each bucket into percentages of its sum;
 * `overlay` adds the earlier window under `prevKey(key)` for the given keys.
 */
export function chartRows(view: RcTrendView, keys: string[], options: { share?: boolean; overlay?: string[] } = {}): RcChartRow[] {
  return view.labels.map((label, i) => {
    const row: RcChartRow = { label, prevLabel: view.prevLabels[i] ?? null };
    const sum = keys.reduce((acc, key) => acc + Math.max(0, view.current[key]?.[i] ?? 0), 0);
    for (const key of keys) {
      const value = view.current[key]?.[i] ?? null;
      row[key] = !options.share ? value : value === null || sum <= 0 ? null : (Math.max(0, value) / sum) * 100;
    }
    for (const key of options.overlay ?? []) row[prevKey(key)] = view.previous[key]?.[i] ?? null;
    return row;
  });
}

export type RcMatrix = (string | number | null)[][];

/** The figures as a grid for the popup table, CSV and clipboard: a header, one row per bucket, then the whole window. */
export function figureMatrix(
  trend: Pick<RcTrend, "series" | "hasTotal">,
  view: RcTrendView,
  compare: boolean,
  text: { period: string; total: string; previous: (name: string) => string; change: string },
): RcMatrix {
  const columns = [...trend.series.map((s) => ({ key: s.key, label: s.label })), ...(trend.hasTotal ? [{ key: TOTAL, label: text.total }] : [])];
  // Change is shown for the last column: the total, or the only series.
  const main = columns[columns.length - 1];
  const head: RcMatrix[number] = [text.period];
  for (const column of columns) {
    head.push(column.label);
    if (compare) head.push(text.previous(column.label));
  }
  if (compare) head.push(text.change);
  const line = (label: string, at: (key: string) => RcFigure): RcMatrix[number] => {
    const row: RcMatrix[number] = [label];
    for (const column of columns) {
      const figure = at(column.key);
      row.push(figure.now);
      if (compare) row.push(figure.before);
    }
    if (compare) {
      const figure = at(main.key);
      row.push(growth(figure.now, figure.before));
    }
    return row;
  };
  return [
    head,
    ...view.labels.map((label, i) => line(label, (key) => ({ now: view.current[key]?.[i] ?? null, before: view.previous[key]?.[i] ?? null }))),
    line(text.total, (key) => view.figures[key] ?? { now: null, before: null }),
  ];
}

/** A fraction as a percentage: 0.123 → "12.3%". */
export const percentText = (fraction: number) => `${(fraction * 100).toFixed(Math.abs(fraction) >= 0.1 ? 0 : 1)}%`;

/** A figure as the tab writes it. Null reads as a dash. */
export function formatFigure(value: number | null, unit: RcUnit, currency: string, t?: BosTranslate): string {
  if (value === null) return "—";
  if (unit === "money") return formatMoney(value.toFixed(2), currency, t);
  if (unit === "percent") return percentText(value);
  return groupDigits(String(Math.round(value)), digitSeparator(t));
}

/** The change between two figures as a rounded percent with its tone, or null without a base. */
export function changeOf(figure: RcFigure, goodWhenUp: boolean): { percent: number; tone: "ok" | "bad" | "muted" } | null {
  const change = growth(figure.now, figure.before);
  if (change === null) return null;
  const percent = Math.round(change * 1000) / 10;
  return { percent, tone: percent === 0 ? "muted" : percent > 0 === goodWhenUp ? "ok" : "bad" };
}

/* ---------- Tables ---------- */

export type RcCell = { text: string | null; value: number | string | null };
export type RcRow = { key: string; /** Stays last whatever the order, e.g. "12 more countries". */ pinned?: boolean; title?: string; cells: Record<string, RcCell> };

/** Rows ordered by one column. Empty cells go last either way, ties keep the given order, pinned rows stay at the end. */
export function sortRows(rows: RcRow[], column: string | null, direction: "asc" | "desc", locale = "en"): RcRow[] {
  if (!column) return rows;
  const free = rows.filter((row) => !row.pinned);
  const sign = direction === "asc" ? 1 : -1;
  const sorted = free
    .map((row, index) => ({ row, index, value: row.cells[column]?.value ?? null }))
    .sort((a, b) => {
      if (a.value === null || b.value === null) return a.value === b.value ? a.index - b.index : a.value === null ? 1 : -1;
      const order = typeof a.value === "number" && typeof b.value === "number" ? a.value - b.value : String(a.value).localeCompare(String(b.value), locale);
      return order * sign || a.index - b.index;
    })
    .map((item) => item.row);
  return [...sorted, ...rows.filter((row) => row.pinned)];
}
