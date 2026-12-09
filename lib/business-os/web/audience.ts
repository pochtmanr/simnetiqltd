import type { WebSiteRow } from "@/lib/business-os/web/types";
import type { SnapshotRow } from "@/lib/business-os/workspace/load";
import { readTrafficReports, type TrafficReport } from "@/lib/business-os/workspace/present";

/** Additive daily figures are summed over this many days, the Search Console window. */
export const AUDIENCE_WINDOW_DAYS = 28;

/**
 * ready: there are figures. not_set: no id entered. error: the pull fails and nothing is stored.
 * waiting: connected, never synced. empty: synced, Google had nothing to report.
 */
export type AudienceState = "ready" | "not_set" | "error" | "waiting" | "empty";

/** A sum over the last window, the same sum over the window before it, and the daily values of the last window. */
export type AudienceTotal = { value: number; previous: number | null; spark: number[] };

type ProviderBase = {
  state: AudienceState;
  /** The last pull's error code. Set beside `ready` when older figures are still shown. */
  error: string | null;
  dataAsOf: string | null;
  timezone: string | null;
  /** The figures come from the product's own export, not from Google directly. */
  imported: boolean;
  /** Daily rows, oldest first. */
  daily: Record<string, unknown>[];
};

export type Ga4Item = { label: string; value: number };
export type GscItem = { label: string; clicks: number; impressions: number; ctr: number | null; position: number | null };

export type AudienceGa4 = ProviderBase & {
  /** Distinct users per window, shortest first. Each is its own count: never add them. */
  users: { days: number; value: number }[];
  totals: { sessions: AudienceTotal; pageViews: AudienceTotal; newUsers: AudienceTotal } | null;
  pages: Ga4Item[];
  countries: Ga4Item[];
  channels: Ga4Item[];
};

export type AudienceGsc = ProviderBase & {
  /** CTR is clicks over impressions; position is weighted by impressions. */
  totals: { clicks: AudienceTotal; impressions: AudienceTotal; ctr: number | null; position: number | null } | null;
  queries: GscItem[];
  pages: GscItem[];
  countries: GscItem[];
  devices: GscItem[];
};

export type AudienceSite = {
  slug: string;
  /** Null when a product exports analytics but has no website row. */
  domain: string | null;
  project: string | null;
  ga4: AudienceGa4;
  gsc: AudienceGsc;
};

function num(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function shiftDate(date: string, days: number): string {
  const shifted = new Date(`${date}T00:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

function dated(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.filter((row) => typeof row.date === "string").sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

/** Rows of the last window and of the one before it; `previous` is null unless the rows reach back that far. */
function windows(daily: Record<string, unknown>[]): { last: Record<string, unknown>[]; previous: Record<string, unknown>[] | null } {
  if (!daily.length) return { last: [], previous: null };
  const from = shiftDate(String(daily[daily.length - 1]!.date), 1 - AUDIENCE_WINDOW_DAYS);
  const before = shiftDate(from, -AUDIENCE_WINDOW_DAYS);
  return {
    last: daily.filter((row) => String(row.date) >= from),
    previous: String(daily[0]!.date) <= before ? daily.filter((row) => String(row.date) >= before && String(row.date) < from) : null,
  };
}

function total(span: ReturnType<typeof windows>, field: string): AudienceTotal {
  const sum = (rows: Record<string, unknown>[]) => rows.reduce((acc, row) => acc + (num(row[field]) ?? 0), 0);
  return { value: sum(span.last), previous: span.previous ? sum(span.previous) : null, spark: span.last.map((row) => num(row[field]) ?? 0) };
}

/**
 * One report for a site: the copy Business OS pulled from Google when it has rows, otherwise the
 * product's export (the current snapshot before a stale one, the newest first). Never both.
 */
function pick(reports: TrafficReport[], site: { slug: string; project: string | null }, report: string): TrafficReport | null {
  const rank = (item: TrafficReport) => (item.origin === "direct" ? 0 : item.status === "current" ? 1 : 2);
  return (
    reports
      .filter((item) => item.report === report && item.availability === "available" && item.rows.length > 0)
      .filter((item) => (item.origin === "direct" ? item.site === site.slug : site.project !== null && item.project === site.project))
      .sort((a, b) => rank(a) - rank(b) || (b.dataAsOf ?? "").localeCompare(a.dataAsOf ?? ""))[0] ?? null
  );
}

function base(used: (TrafficReport | null)[], daily: TrafficReport | null, configured: boolean, pull: { lastOkAt: string | null; lastError: string | null } | null): ProviderBase {
  const found = used.filter((item): item is TrafficReport => item !== null);
  const error = configured ? (pull?.lastError ?? null) : null;
  return {
    state: found.length ? "ready" : !configured ? "not_set" : error ? "error" : pull?.lastOkAt ? "empty" : "waiting",
    error,
    dataAsOf: found.flatMap((item) => (item.dataAsOf ? [item.dataAsOf] : [])).sort()[0] ?? null,
    timezone: found[0]?.sourceTimezone ?? null,
    imported: found.some((item) => item.origin === "imported"),
    daily: daily ? dated(daily.rows) : [],
  };
}

function ga4Items(report: TrafficReport | null, dimension: string): Ga4Item[] {
  return (report?.rows ?? [])
    .flatMap((row) => {
      const value = num(row.value);
      return row.dimension === dimension && typeof row.label === "string" && value !== null ? [{ label: row.label, value }] : [];
    })
    .sort((a, b) => b.value - a.value);
}

function gscItems(report: TrafficReport | null, field: string): GscItem[] {
  return (report?.rows ?? [])
    .flatMap((row) => {
      const label = row[field];
      if (typeof label !== "string") return [];
      return [{ label, clicks: num(row.clicks) ?? 0, impressions: num(row.impressions) ?? 0, ctr: num(row.ctr), position: num(row.position) }];
    })
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
}

function build(reports: TrafficReport[], site: { slug: string; domain: string | null; project: string | null }, web: WebSiteRow | null): AudienceSite {
  const get = (report: string) => pick(reports, site, report);
  const period = get("ga4_period_unique_users");
  const overview = get("ga4_overview_daily");
  const breakdown = get("ga4_breakdown");
  const ga4Base = base([period, overview, breakdown], overview, Boolean(web?.ga4PropertyId), web?.ga4 ?? null);
  const headline = num(period?.rows[0]?.active_users);
  const users = period?.windows.length ? period.windows.map((item) => ({ days: item.days, value: item.activeUsers })) : headline === null ? [] : [{ days: 30, value: headline }];
  const ga4Span = windows(ga4Base.daily);

  const totals = get("gsc_daily_totals");
  const dimensions = get("gsc_dimension_rows");
  const gscBase = base([totals, dimensions], totals, Boolean(web?.gscSiteUrl), web?.gsc ?? null);
  const gscSpan = windows(gscBase.daily);
  const clicks = total(gscSpan, "clicks");
  const impressions = total(gscSpan, "impressions");
  const weighted = gscSpan.last.reduce((acc, row) => acc + (num(row.position) ?? 0) * (num(row.impressions) ?? 0), 0);

  return {
    ...site,
    ga4: {
      ...ga4Base,
      users: [...users].sort((a, b) => a.days - b.days),
      totals: ga4Base.daily.length ? { sessions: total(ga4Span, "sessions"), pageViews: total(ga4Span, "screen_page_views"), newUsers: total(ga4Span, "new_users") } : null,
      pages: ga4Items(breakdown, "pagePath"),
      countries: ga4Items(breakdown, "country"),
      channels: ga4Items(breakdown, "sessionDefaultChannelGroup"),
    },
    gsc: {
      ...gscBase,
      totals: gscBase.daily.length
        ? { clicks, impressions, ctr: impressions.value > 0 ? clicks.value / impressions.value : null, position: impressions.value > 0 ? weighted / impressions.value : null }
        : null,
      queries: gscItems(dimensions, "query"),
      pages: gscItems(dimensions, "page"),
      countries: gscItems(dimensions, "country"),
      devices: gscItems(dimensions, "device"),
    },
  };
}

/**
 * What the Audience tab shows, per website: every enabled site, then any product that exports
 * analytics without a website row. Each report appears once. Users are distinct per window and
 * per site and are never added together.
 */
export function audienceSites(sites: WebSiteRow[], rows: SnapshotRow[]): AudienceSite[] {
  const reports = readTrafficReports(rows);
  const enabled = sites.filter((site) => site.enabled);
  const known = new Set(enabled.map((site) => site.projectSlug));
  const exportOnly = [...new Set(reports.filter((report) => report.origin === "imported" && !known.has(report.project)).map((report) => report.project))];
  return [
    ...enabled.map((site) => build(reports, { slug: site.slug, domain: site.domain, project: site.projectSlug }, site)),
    ...exportOnly.map((project) => build(reports, { slug: project, domain: null, project }, null)),
  ].filter((site) => site.domain !== null || site.ga4.state === "ready" || site.gsc.state === "ready");
}
