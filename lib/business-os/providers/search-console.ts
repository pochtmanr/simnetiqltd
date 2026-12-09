import { googleJson, GoogleApiError } from "@/lib/business-os/providers/google-sa";
import { webReportBody } from "@/lib/business-os/web/report";
import { ctrDecimal, GSC_TIMEZONE, metricDecimal, refreshDates, sourceDate, windowBounds } from "@/lib/business-os/web/time";
import type { WebReport, WebStateRow } from "@/lib/business-os/web/types";

const API = "https://www.googleapis.com/webmasters/v3";
export const GSC_LOOKBACK_DAYS = 28;
export const GSC_ROW_LIMIT = 1000;
const DIMENSION_ROW_LIMIT = 250;
const DIMENSIONS = ["query", "page", "country", "device"] as const;
const DEVICES = new Set(["DESKTOP", "MOBILE", "TABLET"]);

type Aggregation = "auto" | "byPage" | "byProperty";

export type GscQuery = { startDate: string; endDate: string; dimensions: string[]; aggregationType: Aggregation; rowLimit?: number; startRow?: number };
export type GscRow = { keys: string[]; clicks: number | null; impressions: number | null; ctr: string | null; position: string | null };
export type GscResult = { rows: GscRow[]; responseAggregationType: Aggregation | null; firstIncompleteDate: string | null };

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {});

function wholeNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  const rounded = Math.round(value);
  if (Math.abs(value - rounded) > 1e-6) return null;
  return rounded;
}

/** CTR is recomputed from clicks and impressions as an exact decimal; Google's float is not used. */
export function parseGscResponse(payload: unknown): GscResult {
  const body = record(payload);
  const metadata = record(body.metadata);
  const aggregation = body.responseAggregationType;
  return {
    rows: Array.isArray(body.rows)
      ? body.rows.map((value) => {
          const row = record(value);
          const clicks = wholeNumber(row.clicks);
          const impressions = wholeNumber(row.impressions);
          return {
            keys: Array.isArray(row.keys) ? row.keys.map((item) => String(item)) : [],
            clicks,
            impressions,
            ctr: clicks != null && impressions != null ? ctrDecimal(clicks, impressions) : null,
            position: typeof row.position === "number" ? metricDecimal(row.position) : null,
          };
        })
      : [],
    responseAggregationType: aggregation === "auto" || aggregation === "byPage" || aggregation === "byProperty" ? aggregation : null,
    firstIncompleteDate: typeof metadata.first_incomplete_date === "string" ? metadata.first_incomplete_date : null,
  };
}

export async function querySearchAnalytics(token: string, siteUrl: string, query: GscQuery, fetcher: typeof fetch = fetch): Promise<GscResult> {
  return parseGscResponse(
    await googleJson(
      "gsc",
      `${API}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          startDate: query.startDate,
          endDate: query.endDate,
          dimensions: query.dimensions,
          type: "web",
          aggregationType: query.aggregationType,
          rowLimit: query.rowLimit ?? GSC_ROW_LIMIT,
          startRow: query.startRow ?? 0,
          dataState: "all",
        }),
      },
      fetcher,
    ),
  );
}

export function gscDataState(date: string, firstIncompleteDate: string | null, today: string): "final" | "partial" {
  if (date >= today) return "partial";
  if (firstIncompleteDate && date >= firstIncompleteDate) return "partial";
  return "final";
}

/** Search Console read: 28 Pacific days (the summaries report the last 28 days) of property totals, and the top 250 queries, pages, countries and devices. */
export async function pullGsc(
  site: WebStateRow,
  token: string,
  now: Date,
  fetcher: typeof fetch = fetch,
): Promise<{ reports: Partial<Record<WebReport, Record<string, unknown>>> }> {
  const siteUrl = site.gsc_site_url;
  if (!siteUrl) throw new GoogleApiError("gsc_no_access");
  const dates = refreshDates(now, GSC_TIMEZONE, GSC_LOOKBACK_DAYS);
  const startDate = dates[0]!;
  const endDate = dates[dates.length - 1]!;
  const today = sourceDate(now.toISOString(), GSC_TIMEZONE);
  const common = { site: site.slug, project: site.project_slug, provider: "gsc" as const, now, timezone: GSC_TIMEZONE, period: windowBounds(dates, GSC_TIMEZONE) };

  const totals = await querySearchAnalytics(token, siteUrl, { startDate, endDate, dimensions: ["date"], aggregationType: "byProperty" }, fetcher);
  let totalsPartial = false;
  const totalRows = totals.rows.flatMap((row) => {
    const date = row.keys[0] ?? "";
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) || row.clicks == null || row.impressions == null || !row.ctr || !row.position) return [];
    if (gscDataState(date, totals.firstIncompleteDate, today) === "partial") totalsPartial = true;
    return [{ date, clicks: row.clicks, impressions: row.impressions, ctr: row.ctr, position: row.position, search_type: "web", aggregation_type: totals.responseAggregationType ?? "byProperty" }];
  });
  totalRows.sort((left, right) => left.date.localeCompare(right.date));

  const dimensionRows: Record<string, unknown>[] = [];
  let dimensionsPartial = false;
  for (const dimension of DIMENSIONS) {
    const report = await querySearchAnalytics(
      token,
      siteUrl,
      { startDate, endDate, dimensions: [dimension], aggregationType: dimension === "page" ? "auto" : "byProperty", rowLimit: DIMENSION_ROW_LIMIT },
      fetcher,
    );
    if (report.firstIncompleteDate) dimensionsPartial = true;
    for (const row of report.rows) {
      const key = row.keys[0];
      if (!key || row.clicks == null || row.impressions == null || !row.ctr || !row.position) continue;
      if (dimension === "device" && !DEVICES.has(key)) continue;
      dimensionRows.push({ [dimension]: key, clicks: row.clicks, impressions: row.impressions, ctr: row.ctr, position: row.position });
    }
  }

  return {
    reports: {
      gsc_daily_totals: webReportBody({ ...common, report: "gsc_daily_totals", dataState: totalsPartial ? "partial" : "final", rows: totalRows, completePropertyTotal: true }),
      gsc_dimension_rows: webReportBody({ ...common, report: "gsc_dimension_rows", dataState: dimensionsPartial ? "partial" : "final", rows: dimensionRows, completePropertyTotal: false }),
    },
  };
}
