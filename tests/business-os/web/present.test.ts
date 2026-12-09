import assert from "node:assert/strict";
import test from "node:test";
import { bosT, type BosDictionary } from "@/lib/business-os/t";
import { audienceSites } from "@/lib/business-os/web/audience";
import { parseWebSites, webSnapshotRows } from "@/lib/business-os/web/load";
import { webAskText, webBreakdown, webOverview } from "@/lib/business-os/web/summary";
import type { WebSiteRow } from "@/lib/business-os/web/types";
import { webErrorText } from "@/lib/business-os/web/view";
import { attentionFor, mauFor } from "@/lib/business-os/workspace/derive";
import type { SnapshotRow, WorkspaceData } from "@/lib/business-os/workspace/load";
import { attentionItems, readTrafficReports } from "@/lib/business-os/workspace/present";

const DOPPLER_ID = "00000000-0000-4000-8000-0000000000d1";

function site(overrides: Partial<WebSiteRow> = {}): WebSiteRow {
  return {
    id: "s-doppler",
    slug: "doppler",
    projectSlug: "doppler",
    domain: "dopplervpn.org",
    ga4PropertyId: "123456789",
    ga4MeasurementId: null,
    gscSiteUrl: "sc-domain:dopplervpn.org",
    timezone: "Europe/London",
    enabled: true,
    ga4: { lastRunAt: null, lastOkAt: null, lastError: null },
    gsc: { lastRunAt: null, lastOkAt: null, lastError: null },
    ...overrides,
  };
}

function body(report: string, rows: Record<string, unknown>[], extra: Record<string, unknown> = {}) {
  return {
    contract_version: "business-os.direct.v1",
    project_id: "doppler",
    site: "doppler",
    snapshot_id: `web.doppler.${report}.20261209T060000`,
    data_as_of: "2026-12-09T06:00:00Z",
    provider: report.startsWith("gsc") ? "gsc" : "ga4",
    report,
    availability: "available",
    source_timezone: report.startsWith("gsc") ? "America/Los_Angeles" : "Europe/London",
    coverage: { status: "complete", missing: [] },
    rows,
    ...extra,
  };
}

function imported(dataset: string, status: string, dataAsOf: string, active = 1): SnapshotRow {
  return {
    dataset,
    snapshotId: `${dataset}-${status}-${dataAsOf}`,
    status,
    grain: "period",
    timezone: null,
    coverage: "complete",
    dataAsOf,
    projectSlug: "doppler",
    connectionId: "c1",
    body: { project_id: "doppler", provider: "ga4", report: dataset.slice("analytics/".length), availability: "available", rows: [{ active_users: active }] },
  };
}

function workspace(rows: SnapshotRow[], extra: Partial<WorkspaceData> = {}): WorkspaceData {
  return {
    projects: [{ id: DOPPLER_ID, slug: "doppler", name: "Doppler VPN", state: "verified", reportingEnabled: true }],
    categories: { rows: [] },
    company: { report: null, error: null },
    byProject: [],
    drill: null,
    observations: { rows: [] },
    expenses: { rows: [] },
    snapshots: { rows },
    health: { rows: [{ connectionId: "c1", status: "ok", lastSuccessAt: "2026-12-09T05:00:00Z", lastErrorCode: null }] },
    connections: [{ id: "c1", projectSlug: "doppler", environment: "production", baseUrl: "https://dopplervpn.org", secretReference: "x", enabled: true }],
    gates: { rows: [] },
    runs: { rows: [] },
    quarantine: { rows: [] },
    ...extra,
  };
}

test("web_sites rows parse with project slugs; snapshots of enabled sites become direct analytics rows", () => {
  const sites = parseWebSites(
    [
      { id: "s1", slug: "doppler", project_id: DOPPLER_ID, domain: "dopplervpn.org", ga4_property_id: "123456789", enabled: true, ga4_last_error: "ga4_no_access" },
      { id: "s2", slug: "simnetiq", project_id: null, domain: "simnetiq.com", enabled: false },
      { id: "bad" },
    ],
    new Map([[DOPPLER_ID, "doppler"]]),
  );
  assert.equal(sites.length, 2);
  assert.equal(sites[0]?.projectSlug, "doppler");
  assert.equal(sites[0]?.ga4.lastError, "ga4_no_access");
  assert.equal(sites[1]?.projectSlug, null);
  const rows = webSnapshotRows(sites, [
    { site_id: "s1", report: "ga4_overview_daily", body: body("ga4_overview_daily", []), data_as_of: "2026-12-09T06:00:00Z" },
    { site_id: "s2", report: "ga4_breakdown", body: body("ga4_breakdown", []) },
  ]);
  assert.equal(rows.length, 1);
  assert.deepEqual(
    { dataset: rows[0]?.dataset, status: rows[0]?.status, grain: rows[0]?.grain, origin: rows[0]?.origin, site: rows[0]?.site, coverage: rows[0]?.coverage, timezone: rows[0]?.timezone, connectionId: rows[0]?.connectionId },
    { dataset: "analytics/ga4_overview_daily", status: "current", grain: "day", origin: "direct", site: "doppler", coverage: "complete", timezone: "Europe/London", connectionId: null },
  );
});

test("an available direct report replaces the imported copy of the same project and report", () => {
  const [direct] = webSnapshotRows([site()], [{ site_id: "s-doppler", report: "ga4_period_unique_users", body: body("ga4_period_unique_users", [{ active_users: 900 }]) }]);
  const rows = [imported("analytics/ga4_period_unique_users", "current", "2026-12-01T00:00:00Z", 5), direct!, imported("analytics/ga4_breakdown", "current", "2026-12-01T00:00:00Z")];
  const reports = readTrafficReports(rows);
  assert.deepEqual(
    reports.map((report) => `${report.origin}:${report.report}`),
    ["direct:ga4_period_unique_users", "imported:ga4_breakdown"],
  );
  assert.equal(reports[0]?.site, "doppler");
  assert.equal(mauFor(workspace(rows), "doppler"), 900);

  const unavailable = { ...direct!, body: { ...(direct!.body as object), availability: "unavailable", rows: [] } };
  assert.equal(readTrafficReports([imported("analytics/ga4_period_unique_users", "current", "2026-12-01T00:00:00Z", 5), unavailable]).length, 2);
  assert.equal(mauFor(workspace([imported("analytics/ga4_period_unique_users", "current", "2026-12-01T00:00:00Z", 5), unavailable]), "doppler"), 5);
});

test("attention: leftover stale rows next to a current one are dropped, the rest named once with stable ids", () => {
  const rows = [
    // The bug: two stale ga4_breakdown rows left beside a fresh current one.
    imported("analytics/ga4_breakdown", "stale", "2026-11-20T00:00:00Z"),
    imported("analytics/ga4_breakdown", "stale", "2026-11-25T00:00:00Z"),
    imported("analytics/ga4_breakdown", "current", "2026-12-08T00:00:00Z"),
    // Stale twice with nothing current: one item.
    imported("analytics/gsc_dimension_rows", "stale", "2026-11-20T00:00:00Z"),
    imported("analytics/gsc_dimension_rows", "stale", "2026-11-28T00:00:00Z"),
    // Stale imported, but Business OS now pulls it directly.
    imported("analytics/ga4_overview_daily", "stale", "2026-11-20T00:00:00Z"),
    ...webSnapshotRows([site()], [{ site_id: "s-doppler", report: "ga4_overview_daily", body: body("ga4_overview_daily", []) }]),
  ];
  const items = attentionFor(workspace(rows));
  assert.deepEqual(
    items.map((item) => item.id),
    ["stale:doppler:analytics/gsc_dimension_rows"],
  );
  assert.equal(items[0]?.provider, "gsc");
  assert.equal(items[0]?.tone, "warn");
  assert.match(items[0]!.text, /^Doppler VPN · Analytics · gsc dimension rows: the last refresh failed; showing data from /);
  assert.equal(new Set(items.map((item) => item.id)).size, items.length);
});

test("attention: failing Google pulls say what to do, only for configured providers", () => {
  const web = {
    serviceAccount: "bos@project.iam.gserviceaccount.com",
    sites: [
      site({ ga4: { lastRunAt: null, lastOkAt: null, lastError: "ga4_no_access" }, gsc: { lastRunAt: null, lastOkAt: null, lastError: "gsc_no_access" } }),
      site({ id: "s2", slug: "physics", projectSlug: null, domain: "physics.it.com", ga4PropertyId: null, gscSiteUrl: null, ga4: { lastRunAt: null, lastOkAt: null, lastError: "ga4_no_access" } }),
    ],
  };
  const items = attentionFor(workspace([], { web }));
  assert.deepEqual(
    items.map((item) => [item.id, item.provider]),
    [
      ["web:doppler:ga4", "ga4"],
      ["web:doppler:gsc", "gsc"],
    ],
  );
  assert.equal(items[0]?.text, "dopplervpn.org · Google Analytics: Add bos@project.iam.gserviceaccount.com as Viewer in GA4 property 123456789 (Admin › Property access management).");
  assert.match(items[1]!.text, /Search Console for sc-domain:dopplervpn\.org/);
});

test("attention items translate, fall back to English per key, and never repeat an id", () => {
  const dictionary = {
    sections: { overview: { attention: { health: "{project}: источник {status}." } }, web: { company: "Компания" } },
  } as unknown as BosDictionary;
  const t = (path: string, vars?: Record<string, string | number>) => bosT(dictionary, path, vars);
  const items = attentionItems({
    t,
    now: new Date("2026-12-09T12:00:00Z"),
    projectName: (slug) => (slug === null ? "Компания" : slug),
    coverage: "missing",
    exclusions: [],
    connectedProjects: ["doppler"],
    health: [
      { connectionId: "c1", project: null, status: "degraded", lastErrorCode: null },
      { connectionId: "c1", project: null, status: "degraded", lastErrorCode: null },
    ],
    stale: [{ project: "doppler", dataset: "finance/revenue", label: "Revenue", dataAsOf: null }],
    webFailures: [],
    unmatchedCount: 2,
  });
  assert.deepEqual(
    items.map((item) => [item.id, item.text]),
    [
      ["noSales", "No sales data for this period yet."],
      ["health:c1", "Компания: источник degraded."],
      ["stale:doppler:finance/revenue", "doppler · Revenue: the last refresh failed; showing data from format.never."],
      ["unmatched", "2 unmatched settlements."],
    ],
  );
  assert.equal(attentionItems({ projectName: String, coverage: null, exclusions: [], connectedProjects: [], health: [], stale: [], webFailures: [], unmatchedCount: 1 })[1]?.text, "1 unmatched settlement.");
});

test("web error text fills the service account, property and site; unknown codes are humanized", () => {
  assert.equal(
    webErrorText("gsc_no_access", { provider: "gsc", email: "a@b.iam.gserviceaccount.com", propertyId: null, siteUrl: "https://x.com/" }),
    "Add a@b.iam.gserviceaccount.com as a user (Restricted is enough) in Search Console for https://x.com/ (Settings › Users and permissions).",
  );
  assert.equal(webErrorText("ga4_api_disabled", { provider: "ga4", email: null, propertyId: "1", siteUrl: null }), "Enable the Google Analytics Data API in the service account's Google Cloud project.");
  assert.equal(webErrorText("weird_thing", { provider: "ga4", email: null, propertyId: null, siteUrl: null }), "Weird thing");
});

test("overview, breakdowns and the Ask text read direct reports only and never add users together", () => {
  const sites = [site()];
  const daily = Array.from({ length: 30 }, (_, index) => ({ date: `2026-11-${String(index + 1).padStart(2, "0")}`, active_users: 10, new_users: 2, sessions: 3, screen_page_views: 5 }));
  const rows = webSnapshotRows(sites, [
    { site_id: "s-doppler", report: "ga4_overview_daily", body: body("ga4_overview_daily", daily) },
    { site_id: "s-doppler", report: "ga4_period_unique_users", body: body("ga4_period_unique_users", [{ active_users: 120 }], { windows: [{ days: 7, active_users: 40 }] }) },
    {
      site_id: "s-doppler",
      report: "ga4_breakdown",
      body: body("ga4_breakdown", [
        { dimension: "country", label: "GB", value: 5 },
        { dimension: "country", label: "US", value: 9 },
        { dimension: "pagePath", label: "/", value: 50 },
      ]),
    },
    {
      site_id: "s-doppler",
      report: "gsc_daily_totals",
      body: body("gsc_daily_totals", [
        { date: "2026-11-30", clicks: 3, impressions: 100, ctr: "0.03", position: "8.1" },
        { date: "2026-11-29", clicks: 1, impressions: 100, ctr: "0.01", position: "9.0" },
      ]),
    },
    { site_id: "s-doppler", report: "gsc_dimension_rows", body: body("gsc_dimension_rows", [{ query: "vpn", clicks: 2, impressions: 50, ctr: "0.04", position: "3.2" }, { device: "MOBILE", clicks: 4, impressions: 60, ctr: "0.0667", position: "5" }]) },
  ]);
  const overview = webOverview(sites, [...rows, imported("analytics/ga4_period_unique_users", "current", "2026-12-01T00:00:00Z", 5)]);
  const doppler = overview.sites[0]!;
  assert.equal(doppler.ga4?.active_users_30d, 120);
  assert.deepEqual(doppler.ga4?.windows, [{ days: 7, active_users: 40 }]);
  assert.deepEqual(doppler.ga4?.last_28_days, { new_users: 56, sessions: 84, screen_page_views: 140 });
  assert.deepEqual(doppler.gsc?.last_28_days, { clicks: 4, impressions: 200, ctr: 0.02 });
  assert.equal(webOverview(sites, rows, "physics").sites.length, 0);

  const countries = webBreakdown(rows, "country");
  assert.deepEqual(countries.sites[0]?.rows, [
    { label: "US", active_users: 9 },
    { label: "GB", active_users: 5 },
  ]);
  assert.deepEqual(webBreakdown(rows, "device").sites[0]?.rows, [{ label: "MOBILE", clicks: 4, impressions: 60, ctr: "0.0667", position: "5" }]);

  const text = webAskText(sites, rows);
  assert.match(text, /never add/);
  assert.match(text, /dopplervpn\.org \(project doppler\): Google Analytics .*120 users in the last 30 days/);
  assert.match(text, /top country: US active_users 9; GB active_users 5/);
});

test("audience: each report once per site, Google's copy before the product's export, the current export before a stale one", () => {
  const sites = [site(), site({ id: "s-sms", slug: "smscode", projectSlug: "smscode", domain: "simnetiq.xyz" })];
  const direct = webSnapshotRows(sites, [
    { site_id: "s-doppler", report: "ga4_period_unique_users", body: body("ga4_period_unique_users", [{ active_users: 900 }], { windows: [{ days: 90, active_users: 2000 }, { days: 7, active_users: 300 }, { days: 30, active_users: 900 }] }) },
    // Google answered with no rows for the breakdown: the export stands in.
    { site_id: "s-doppler", report: "ga4_breakdown", body: body("ga4_breakdown", [], { availability: "unavailable" }) },
  ]);
  const breakdown = (status: string, dataAsOf: string, value: number): SnapshotRow => ({
    ...imported("analytics/ga4_breakdown", status, dataAsOf),
    body: { project_id: "doppler", provider: "ga4", report: "ga4_breakdown", availability: "available", rows: [{ dimension: "country", label: "GB", value }] },
  });
  const rows = [
    imported("analytics/ga4_period_unique_users", "current", "2026-12-01T00:00:00Z", 5),
    imported("analytics/ga4_period_unique_users", "stale", "2026-11-01T00:00:00Z", 4),
    breakdown("stale", "2026-12-05T00:00:00Z", 1),
    breakdown("current", "2026-12-01T00:00:00Z", 7),
    ...direct,
  ];
  const [doppler, sms] = audienceSites(sites, rows);
  assert.deepEqual(doppler?.ga4.users, [
    { days: 7, value: 300 },
    { days: 30, value: 900 },
    { days: 90, value: 2000 },
  ]);
  assert.deepEqual(doppler?.ga4.countries, [{ label: "GB", value: 7 }]);
  assert.equal(doppler?.ga4.imported, true);
  assert.equal(doppler?.ga4.state, "ready");
  // Another site never borrows Doppler's reports.
  assert.equal(sms?.slug, "smscode");
  assert.deepEqual(sms?.ga4.users, []);

  // Only the export, and no website row at all: the product still shows, from its current snapshot.
  const [exported] = audienceSites([], rows.filter((row) => row.origin !== "direct"));
  assert.deepEqual([exported?.slug, exported?.domain, exported?.project], ["doppler", null, "doppler"]);
  assert.deepEqual(exported?.ga4.users, [{ days: 30, value: 5 }]);
  assert.equal(audienceSites([site({ enabled: false })], []).length, 0);
});

test("audience: a provider without figures says why, and a failing pull keeps the stored figures", () => {
  const ok = { lastRunAt: "2026-12-09T06:00:00Z", lastOkAt: "2026-12-09T06:00:00Z", lastError: null };
  const failing = { lastRunAt: "2026-12-09T06:00:00Z", lastOkAt: null, lastError: "gsc_no_access" };
  const states = (row: WebSiteRow, rows: SnapshotRow[] = []) => {
    const [view] = audienceSites([row], rows);
    return [view?.ga4.state, view?.gsc.state];
  };
  assert.deepEqual(states(site({ ga4PropertyId: null, gscSiteUrl: null })), ["not_set", "not_set"]);
  assert.deepEqual(states(site()), ["waiting", "waiting"]);
  assert.deepEqual(states(site({ ga4: ok, gsc: failing })), ["empty", "error"]);
  // An error left on a provider that is no longer configured is not reported.
  assert.deepEqual(states(site({ gscSiteUrl: null, gsc: failing })), ["waiting", "not_set"]);
  const stored = webSnapshotRows([site()], [{ site_id: "s-doppler", report: "gsc_daily_totals", body: body("gsc_daily_totals", [{ date: "2026-12-01", clicks: 1, impressions: 10, ctr: "0.1", position: "4" }]) }]);
  const [view] = audienceSites([site({ gsc: failing })], stored);
  assert.deepEqual([view?.gsc.state, view?.gsc.error, view?.gsc.dataAsOf], ["ready", "gsc_no_access", "2026-12-09T06:00:00Z"]);
});

test("audience: additive figures are 28-day sums against the 28 days before; users stay one count per window", () => {
  const date = (index: number) => new Date(Date.UTC(2026, 9, 1 + index)).toISOString().slice(0, 10);
  const daily = Array.from({ length: 60 }, (_, index) => ({ date: date(index), active_users: 10, new_users: 1, sessions: index < 32 ? 2 : 3, screen_page_views: 5 }));
  const rows = webSnapshotRows([site()], [
    { site_id: "s-doppler", report: "ga4_overview_daily", body: body("ga4_overview_daily", daily) },
    { site_id: "s-doppler", report: "ga4_period_unique_users", body: body("ga4_period_unique_users", [{ active_users: 120 }]) },
    {
      site_id: "s-doppler",
      report: "gsc_daily_totals",
      body: body("gsc_daily_totals", [
        { date: "2026-11-30", clicks: 3, impressions: 100, ctr: "0.03", position: "8" },
        { date: "2026-11-29", clicks: 1, impressions: 300, ctr: "0.0033", position: "4" },
      ]),
    },
    { site_id: "s-doppler", report: "gsc_dimension_rows", body: body("gsc_dimension_rows", [{ query: "vpn", clicks: 2, impressions: 50, ctr: "0.04", position: "3.2" }, { query: "fast vpn", clicks: 9, impressions: 90, ctr: "0.1", position: "1.5" }, { device: "MOBILE", clicks: 4, impressions: 60, ctr: "0.0667", position: "5" }]) },
  ]);
  const [view] = audienceSites([site()], rows);
  // 60 days of 10 daily users are not 600 users: the only user figure is the period query's.
  assert.deepEqual(view?.ga4.users, [{ days: 30, value: 120 }]);
  assert.deepEqual([view?.ga4.totals?.sessions.value, view?.ga4.totals?.sessions.previous, view?.ga4.totals?.sessions.spark.length], [84, 56, 28]);
  assert.equal(view?.ga4.totals?.pageViews.value, 140);
  assert.deepEqual([view?.gsc.totals?.clicks.value, view?.gsc.totals?.impressions.value, view?.gsc.totals?.ctr, view?.gsc.totals?.position], [4, 400, 0.01, 5]);
  assert.equal(view?.gsc.totals?.clicks.previous, null);
  assert.deepEqual(view?.gsc.queries.map((item) => item.label), ["fast vpn", "vpn"]);
  assert.deepEqual(view?.gsc.devices, [{ label: "MOBILE", clicks: 4, impressions: 60, ctr: 0.0667, position: 5 }]);
});
