import type { WebSiteRow } from "@/lib/business-os/web/types";
import type { SnapshotRow } from "@/lib/business-os/workspace/load";
import { readTrafficReports, type TrafficReport } from "@/lib/business-os/workspace/present";

/** Breakdowns MCP and Ask can ask for: GA4 pages, countries and channels; Search Console queries, pages and devices. */
export const WEB_DIMS = ["page", "country", "channel", "query", "search_page", "device"] as const;
export type WebDim = (typeof WEB_DIMS)[number];

const DIM_SOURCE: Record<WebDim, { report: "ga4_breakdown"; dimension: string; metric: string } | { report: "gsc_dimension_rows"; field: string }> = {
  page: { report: "ga4_breakdown", dimension: "pagePath", metric: "screen_page_views" },
  country: { report: "ga4_breakdown", dimension: "country", metric: "active_users" },
  channel: { report: "ga4_breakdown", dimension: "sessionDefaultChannelGroup", metric: "sessions" },
  query: { report: "gsc_dimension_rows", field: "query" },
  search_page: { report: "gsc_dimension_rows", field: "page" },
  device: { report: "gsc_dimension_rows", field: "device" },
};

const WINDOW_DAYS = 28;
const NOTE = "Users are distinct per window and per site: never add windows, days, countries or sites together.";

function num(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function directReports(rows: SnapshotRow[]): TrafficReport[] {
  return readTrafficReports(rows).filter((report) => report.origin === "direct");
}

function reportOf(reports: TrafficReport[], site: string, report: string): TrafficReport | null {
  return reports.find((item) => item.site === site && item.report === report && item.availability === "available") ?? null;
}

/** Sums of additive daily fields over the last `days` dates present in the rows. */
function recentSums(rows: Record<string, unknown>[], fields: string[], days = WINDOW_DAYS): Record<string, number> | null {
  const dated = rows.filter((row) => typeof row.date === "string").sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (!dated.length) return null;
  const last = new Date(`${dated[dated.length - 1]!.date}T00:00:00Z`);
  last.setUTCDate(last.getUTCDate() - days + 1);
  const from = last.toISOString().slice(0, 10);
  const sums: Record<string, number> = {};
  for (const field of fields) sums[field] = 0;
  for (const row of dated) {
    if (String(row.date) < from) continue;
    for (const field of fields) sums[field] += num(row[field]) ?? 0;
  }
  return sums;
}

function scoped(sites: WebSiteRow[], site?: string | null): WebSiteRow[] {
  return sites.filter((item) => item.enabled && (!site || item.slug === site));
}

/** Per site: GA4 users per window and 28-day sessions and views; Search Console 28-day clicks, impressions and CTR. */
export function webOverview(sites: WebSiteRow[], rows: SnapshotRow[], site?: string | null) {
  const reports = directReports(rows);
  return {
    note: NOTE,
    sites: scoped(sites, site).map((item) => {
      const period = reportOf(reports, item.slug, "ga4_period_unique_users");
      const daily = reportOf(reports, item.slug, "ga4_overview_daily");
      const totals = reportOf(reports, item.slug, "gsc_daily_totals");
      const periodBody = period ? rows.find((row) => row.origin === "direct" && row.site === item.slug && row.dataset === "analytics/ga4_period_unique_users")?.body : null;
      const windows = periodBody && typeof periodBody === "object" && Array.isArray((periodBody as { windows?: unknown }).windows) ? (periodBody as { windows: unknown[] }).windows : null;
      const gsc = totals ? recentSums(totals.rows, ["clicks", "impressions"]) : null;
      return {
        site: item.slug,
        domain: item.domain,
        project: item.projectSlug,
        ga4: item.ga4PropertyId
          ? {
              property_id: item.ga4PropertyId,
              timezone: item.timezone,
              last_ok_at: item.ga4.lastOkAt,
              last_error: item.ga4.lastError,
              data_as_of: period?.dataAsOf ?? daily?.dataAsOf ?? null,
              active_users_30d: num(period?.rows[0]?.active_users),
              windows,
              [`last_${WINDOW_DAYS}_days`]: daily ? recentSums(daily.rows, ["new_users", "sessions", "screen_page_views"]) : null,
            }
          : null,
        gsc: item.gscSiteUrl
          ? {
              site_url: item.gscSiteUrl,
              last_ok_at: item.gsc.lastOkAt,
              last_error: item.gsc.lastError,
              data_as_of: totals?.dataAsOf ?? null,
              [`last_${WINDOW_DAYS}_days`]: gsc ? { ...gsc, ctr: gsc.impressions > 0 ? Math.round((gsc.clicks / gsc.impressions) * 10000) / 10000 : null } : null,
            }
          : null,
      };
    }),
  };
}

/** One breakdown per site, largest first. GSC rows keep the provider's CTR and position. */
export function webBreakdown(rows: SnapshotRow[], dim: WebDim, site?: string | null, limit = 100) {
  const source = DIM_SOURCE[dim];
  const reports = directReports(rows).filter((report) => report.report === source.report && report.availability === "available" && (!site || report.site === site));
  return {
    dim,
    note: NOTE,
    sites: reports.map((report) => {
      const items =
        source.report === "ga4_breakdown"
          ? report.rows
              .filter((row) => row.dimension === source.dimension && typeof row.label === "string")
              .map((row) => ({ label: row.label as string, [source.metric]: num(row.value) }))
              .sort((a, b) => (num(b[source.metric]) ?? 0) - (num(a[source.metric]) ?? 0))
          : report.rows
              .filter((row) => typeof row[source.field] === "string")
              .map((row) => ({ label: row[source.field] as string, clicks: num(row.clicks), impressions: num(row.impressions), ctr: row.ctr ?? null, position: row.position ?? null }))
              .sort((a, b) => (b.clicks ?? 0) - (a.clicks ?? 0));
      return { site: report.site, data_as_of: report.dataAsOf, rows: items.slice(0, limit) };
    }),
  };
}

/** Plain text for Ask: per site the headline traffic figures and the top rows of each breakdown. */
export function webAskText(sites: WebSiteRow[], rows: SnapshotRow[]): string {
  const overview = webOverview(sites, rows);
  const out: string[] = [];
  for (const site of overview.sites) {
    if (!site.ga4 && !site.gsc) continue;
    const parts: string[] = [];
    if (site.ga4) {
      const days = site.ga4[`last_${WINDOW_DAYS}_days`] as Record<string, number> | null;
      parts.push(
        `Google Analytics (data as of ${site.ga4.data_as_of ?? "—"}${site.ga4.last_error ? `, last pull failed: ${site.ga4.last_error}` : ""}): ${site.ga4.active_users_30d ?? "—"} users in the last 30 days` +
          (days ? `; last ${WINDOW_DAYS} days ${days.sessions} sessions, ${days.screen_page_views} page views, ${days.new_users} new users` : ""),
      );
    }
    if (site.gsc) {
      const days = site.gsc[`last_${WINDOW_DAYS}_days`] as { clicks: number; impressions: number; ctr: number | null } | null;
      parts.push(
        `Search Console (data as of ${site.gsc.data_as_of ?? "—"}${site.gsc.last_error ? `, last pull failed: ${site.gsc.last_error}` : ""})` +
          (days ? `: last ${WINDOW_DAYS} days ${days.clicks} clicks, ${days.impressions} impressions, CTR ${days.ctr === null ? "—" : `${Math.round(days.ctr * 1000) / 10}%`}` : ": no data yet"),
      );
    }
    out.push(`${site.domain}${site.project ? ` (project ${site.project})` : " (company site)"}: ${parts.join(". ")}.`);
    for (const dim of WEB_DIMS) {
      const top = webBreakdown(rows, dim, site.site, 5).sites[0]?.rows ?? [];
      if (!top.length) continue;
      const cells = top.map((row) => {
        const { label, ...rest } = row;
        return `${label} ${Object.entries(rest).map(([key, value]) => `${key} ${value ?? "—"}`).join(" ")}`;
      });
      out.push(`  top ${dim.replace("_", " ")}: ${cells.join("; ")}`);
    }
  }
  return out.length ? [NOTE, ...out].join("\n") : "";
}
