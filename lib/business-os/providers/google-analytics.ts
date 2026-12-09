import { googleJson, GoogleApiError } from "@/lib/business-os/providers/google-sa";
import { webReportBody, type WebDataState } from "@/lib/business-os/web/report";
import { refreshDates, sourceDate, windowBounds } from "@/lib/business-os/web/time";
import type { WebReport, WebStateRow } from "@/lib/business-os/web/types";

const DATA_API = "https://analyticsdata.googleapis.com/v1beta";
const PAGE_LIMIT = 10_000;
export const GA_LOOKBACK_DAYS = 90;
export const GA_PERIOD_WINDOWS = [7, 30, 90] as const;
const PERIOD_HEADLINE_DAYS = 30;
const BREAKDOWNS = [
  { dimension: "pagePath", metric: "screenPageViews" },
  { dimension: "country", metric: "activeUsers" },
  { dimension: "sessionDefaultChannelGroup", metric: "sessions" },
] as const;

export type Ga4Query = {
  startDate: string;
  endDate: string;
  dimensions?: string[];
  metrics: string[];
  /** A set limit asks for that many top rows once; without one every page is read. */
  limit?: number;
  orderBys?: Record<string, unknown>[];
};

export type Ga4Row = { dimensions: string[]; metrics: string[] };
export type Ga4Result = { rows: Ga4Row[]; rowCount: number; timeZone: string | null; dataState: WebDataState };

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});
const values = (value: unknown) => (Array.isArray(value) ? value.map((item) => String(record(item).value ?? "")) : []);

export function parseGa4Page(payload: unknown): Ga4Result {
  const body = record(payload);
  const metadata = record(body.metadata);
  const rows = Array.isArray(body.rows) ? body.rows.map((row) => ({ dimensions: values(record(row).dimensionValues), metrics: values(record(row).metricValues) })) : [];
  const sampled = Array.isArray(metadata.samplingMetadatas) && metadata.samplingMetadatas.length > 0;
  return {
    rows,
    rowCount: typeof body.rowCount === "number" ? body.rowCount : rows.length,
    timeZone: typeof metadata.timeZone === "string" ? metadata.timeZone : null,
    dataState: sampled ? "sampled" : metadata.subjectToThresholding === true || metadata.dataLossFromOtherRow === true ? "partial" : "final",
  };
}

export function worseState(left: WebDataState, right: WebDataState): WebDataState {
  if (left === "sampled" || right === "sampled") return "sampled";
  if (left === "partial" || right === "partial") return "partial";
  return "final";
}

export function integerMetric(value: string): number | null {
  if (!/^(0|[1-9][0-9]*)$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function isoDate(value: string): string | null {
  if (/^[0-9]{8}$/.test(value)) return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
  if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return value;
  return null;
}

/** Data API runReport (15 s timeout per page). */
export async function runGa4Report(token: string, propertyId: string, query: Ga4Query, fetcher: typeof fetch = fetch): Promise<Ga4Result> {
  const limit = query.limit ?? PAGE_LIMIT;
  const page = async (offset: number) =>
    parseGa4Page(
      await googleJson(
        "ga4",
        `${DATA_API}/properties/${encodeURIComponent(propertyId)}:runReport`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            dateRanges: [{ startDate: query.startDate, endDate: query.endDate }],
            dimensions: query.dimensions?.map((name) => ({ name })),
            metrics: query.metrics.map((name) => ({ name })),
            ...(query.orderBys ? { orderBys: query.orderBys } : {}),
            limit: String(limit),
            offset: String(offset),
            returnPropertyQuota: true,
            keepEmptyRows: false,
          }),
        },
        fetcher,
      ),
    );
  const first = await page(0);
  const result = { ...first, rows: [...first.rows] };
  let last = first;
  while (query.limit === undefined && result.rows.length < result.rowCount && last.rows.length === limit) {
    last = await page(result.rows.length);
    if (last.rows.length === 0) break;
    result.rows.push(...last.rows);
    result.timeZone ??= last.timeZone;
    result.dataState = worseState(result.dataState, last.dataState);
  }
  return result;
}

export function ga4DailyRows(report: Ga4Result): Record<string, unknown>[] {
  return report.rows
    .flatMap((row) => {
      const date = isoDate(row.dimensions[0] ?? "");
      const [activeUsers, newUsers, sessions, views] = [0, 1, 2, 3].map((index) => integerMetric(row.metrics[index] ?? ""));
      if (!date || activeUsers == null || newUsers == null || sessions == null || views == null) return [];
      return [{ date, active_users: activeUsers, new_users: newUsers, sessions, screen_page_views: views }];
    })
    .sort((left, right) => left.date.localeCompare(right.date));
}

export function ga4BreakdownRows(dimension: string, report: Ga4Result): Record<string, unknown>[] {
  return report.rows.flatMap((row) => {
    const label = row.dimensions[0] ?? "";
    const value = integerMetric(row.metrics[0] ?? "");
    if (!label || value == null) return [];
    return [{ dimension, label, value }];
  });
}

/**
 * Everything Doppler's GA4 collector read, for one property: 90 days by date, period active users
 * for 7/30/90 days (each its own query, never a sum of days) and the top 10 pages, countries and channels.
 */
export async function pullGa4(
  site: WebStateRow,
  token: string,
  now: Date,
  fetcher: typeof fetch = fetch,
): Promise<{ timezone: string; reports: Partial<Record<WebReport, Record<string, unknown>>> }> {
  const propertyId = site.ga4_property_id;
  if (!propertyId) throw new GoogleApiError("ga4_property_missing");
  const run = (query: Ga4Query) => runGa4Report(token, propertyId, query, fetcher);
  const probeDay = now.toISOString().slice(0, 10);
  const probe = await run({ startDate: probeDay, endDate: probeDay, metrics: ["activeUsers"], limit: 1 });
  const timezone = probe.timeZone;
  if (!timezone) throw new GoogleApiError("response_invalid");
  const dates = refreshDates(now, timezone, GA_LOOKBACK_DAYS);
  const startDate = dates[0]!;
  const endDate = dates[dates.length - 1]!;
  const today = sourceDate(now.toISOString(), timezone);
  const period = windowBounds(dates, timezone);
  const common = { site: site.slug, project: site.project_slug, provider: "ga4" as const, now, timezone, period };

  const daily = await run({
    startDate,
    endDate,
    dimensions: ["date"],
    metrics: ["activeUsers", "newUsers", "sessions", "screenPageViews"],
    orderBys: [{ dimension: { dimensionName: "date" } }],
  });
  const dailyRows = ga4DailyRows(daily);
  const dailyState = dailyRows.some((row) => row.date === today) ? worseState(daily.dataState, "partial") : daily.dataState;

  const windows: { days: number; active_users: number; period_from: string; period_to: string }[] = [];
  let periodState: WebDataState = "partial";
  for (const days of GA_PERIOD_WINDOWS) {
    const window = dates.slice(-days);
    const report = await run({ startDate: window[0]!, endDate: window[window.length - 1]!, metrics: ["activeUsers"], limit: 1 });
    const activeUsers = integerMetric(report.rows[0]?.metrics[0] ?? "");
    if (activeUsers == null) continue;
    periodState = worseState(periodState, report.dataState);
    const bounds = windowBounds(window, timezone);
    windows.push({ days, active_users: activeUsers, period_from: bounds.from, period_to: bounds.to });
  }
  const headline = windows.find((window) => window.days === PERIOD_HEADLINE_DAYS);

  const breakdownRows: Record<string, unknown>[] = [];
  let breakdownState: WebDataState = "final";
  for (const { dimension, metric } of BREAKDOWNS) {
    const report = await run({ startDate, endDate, dimensions: [dimension], metrics: [metric], limit: 10, orderBys: [{ metric: { metricName: metric }, desc: true }] });
    breakdownState = worseState(breakdownState, report.dataState);
    breakdownRows.push(...ga4BreakdownRows(dimension, report));
  }

  return {
    timezone,
    reports: {
      ga4_overview_daily: webReportBody({ ...common, report: "ga4_overview_daily", dataState: dailyState, rows: dailyRows, completePropertyTotal: true }),
      ga4_period_unique_users: webReportBody({
        ...common,
        report: "ga4_period_unique_users",
        dataState: periodState,
        rows: headline ? [{ active_users: headline.active_users }] : [],
        period: headline ? { from: headline.period_from, to: headline.period_to } : period,
        completePropertyTotal: true,
        reason: "period_unique_query_required",
        extra: { must_not_sum_daily_uniques: true, windows },
      }),
      ga4_breakdown: webReportBody({ ...common, report: "ga4_breakdown", dataState: breakdownState, rows: breakdownRows, completePropertyTotal: false }),
    },
  };
}
