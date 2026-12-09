import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { pullGa4, runGa4Report } from "@/lib/business-os/providers/google-analytics";
import { classifyGoogleError, googleAccessToken, GoogleApiError, readGoogleSaConfig } from "@/lib/business-os/providers/google-sa";
import { pullGsc } from "@/lib/business-os/providers/search-console";
import { runWebSync, WEB_MIN_INTERVAL_MS, type WebSyncStore } from "@/lib/business-os/providers/web-analytics-sync";
import { datasetsFromCapabilities } from "@/lib/business-os/sync/validate";
import { ctrDecimal, metricDecimal } from "@/lib/business-os/web/time";
import { DIRECT_CONTRACT, type WebCommitPayload, type WebStateRow } from "@/lib/business-os/web/types";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const ENV = { GOOGLE_SA_CLIENT_EMAIL: "bos@example.iam.gserviceaccount.com", GOOGLE_SA_PRIVATE_KEY: PEM.replaceAll("\n", "\\n") };
const NOW = new Date("2026-12-09T12:00:00Z");

const site = (over: Partial<WebStateRow> = {}): WebStateRow => ({
  slug: "smscode",
  project_slug: "smscode",
  domain: "simnetiq.xyz",
  ga4_property_id: "123456789",
  gsc_site_url: "sc-domain:simnetiq.xyz",
  ga4_last_run_at: null,
  gsc_last_run_at: null,
  ...over,
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const ga4Row = (dims: string[], metrics: string[]) => ({ dimensionValues: dims.map((value) => ({ value })), metricValues: metrics.map((value) => ({ value })) });

type Call = { url: string; body: Record<string, unknown> };

/** Google, faked: token endpoint, GA4 runReport and Search Console query, answering by request body. */
function google(options: { token?: Response; ga4?: (body: Record<string, unknown>, url: string) => Response; gsc?: (body: Record<string, unknown>, url: string) => Response } = {}) {
  const calls: Call[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url === "https://oauth2.googleapis.com/token") {
      calls.push({ url, body: Object.fromEntries(new URLSearchParams(String(init?.body))) });
      return options.token ?? json({ access_token: "ya29.test", expires_in: 3600 });
    }
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    calls.push({ url, body });
    if (url.includes("analyticsdata.googleapis.com")) return (options.ga4 ?? defaultGa4)(body, url);
    if (url.includes("/webmasters/v3/")) return (options.gsc ?? defaultGsc)(body, url);
    throw new Error(`unexpected ${url}`);
  }) as typeof fetch;
  return { fetcher, calls };
}

function defaultGa4(body: Record<string, unknown>): Response {
  const dims = ((body.dimensions as { name: string }[] | undefined) ?? []).map((item) => item.name);
  const metadata = { timeZone: "Europe/London" };
  if (dims[0] === "date") {
    return json({ rows: [ga4Row(["20261209"], ["5", "2", "6", "9"]), ga4Row(["20261208"], ["10", "4", "12", "30"])], rowCount: 2, metadata });
  }
  if (dims.length === 0) {
    const range = (body.dateRanges as { startDate: string }[])[0]!;
    const users = range.startDate === "2026-12-03" ? "40" : range.startDate === "2026-11-10" ? "120" : range.startDate === "2026-09-11" ? "300" : "5";
    return json({ rows: [ga4Row([], [users])], rowCount: 1, metadata });
  }
  if (dims[0] === "pagePath") return json({ rows: [ga4Row(["/"], ["50"]), ga4Row(["/pricing"], ["20"])], rowCount: 40, metadata });
  if (dims[0] === "country") return json({ rows: [ga4Row(["United Kingdom"], ["30"])], rowCount: 1, metadata: { ...metadata, subjectToThresholding: true } });
  return json({ rows: [ga4Row(["Organic Search"], ["25"])], rowCount: 1, metadata });
}

function defaultGsc(body: Record<string, unknown>): Response {
  const dim = (body.dimensions as string[])[0];
  if (dim === "date") {
    return json({
      rows: [
        { keys: ["2026-12-08"], clicks: 3, impressions: 9, ctr: 0.3333333, position: 7.25 },
        { keys: ["2026-12-07"], clicks: 10, impressions: 40, ctr: 0.25, position: 4.2 },
      ],
      responseAggregationType: "byProperty",
      metadata: { first_incomplete_date: "2026-12-08" },
    });
  }
  if (dim === "device") {
    return json({
      rows: [
        { keys: ["MOBILE"], clicks: 2, impressions: 3, ctr: 0.66, position: 3 },
        { keys: ["SMART_TV"], clicks: 1, impressions: 1, ctr: 1, position: 1 },
      ],
      responseAggregationType: "byProperty",
    });
  }
  return json({ rows: [{ keys: [`${dim}-a`], clicks: 1, impressions: 7, ctr: 0.142857, position: 12.5 }], responseAggregationType: dim === "page" ? "byPage" : "byProperty" });
}

function decodeJwt(token: string) {
  const [header, payload, signature] = token.split(".");
  const verified = createVerify("RSA-SHA256").update(`${header}.${payload}`).verify(publicKey, Buffer.from(signature!, "base64url"));
  return { verified, claims: JSON.parse(Buffer.from(payload!, "base64url").toString()) as Record<string, unknown> };
}

test("google: config needs both env values and restores PEM line breaks", () => {
  assert.equal(readGoogleSaConfig({}), null);
  assert.equal(readGoogleSaConfig({ GOOGLE_SA_CLIENT_EMAIL: "a@b" }), null);
  const config = readGoogleSaConfig(ENV);
  assert.equal(config?.clientEmail, ENV.GOOGLE_SA_CLIENT_EMAIL);
  assert.equal(config?.privateKey, PEM);
});

test("google: the token assertion is a signed JWT asking for both read-only scopes", async () => {
  const { fetcher, calls } = google();
  const token = await googleAccessToken(readGoogleSaConfig(ENV)!, fetcher, 1_800_000_000);
  assert.equal(token, "ya29.test");
  assert.equal(calls[0]!.body.grant_type, "urn:ietf:params:oauth:grant-type:jwt-bearer");
  const { verified, claims } = decodeJwt(String(calls[0]!.body.assertion));
  assert.equal(verified, true);
  assert.equal(claims.iss, ENV.GOOGLE_SA_CLIENT_EMAIL);
  assert.equal(claims.aud, "https://oauth2.googleapis.com/token");
  assert.equal(claims.scope, "https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/webmasters.readonly");
  assert.equal(claims.exp, 1_800_003_600);
});

test("google: a rejected key is google_key_invalid", async () => {
  const { fetcher } = google({ token: json({ error: "invalid_grant" }, 400) });
  await assert.rejects(googleAccessToken(readGoogleSaConfig(ENV)!, fetcher), (error: unknown) => error instanceof GoogleApiError && error.code === "google_key_invalid");
});

test("google: errors map to the codes the panel explains", () => {
  const disabled = { error: { code: 403, message: "Google Analytics Data API has not been used in project 1 before or it is disabled.", details: [{ reason: "SERVICE_DISABLED" }] } };
  const denied = { error: { code: 403, message: "User does not have sufficient permissions for this property." } };
  assert.equal(classifyGoogleError("token", 401, { error: "invalid_client" }), "google_key_invalid");
  assert.equal(classifyGoogleError("ga4", 403, disabled), "ga4_api_disabled");
  assert.equal(classifyGoogleError("gsc", 403, { error: { message: "Google Search Console API has not been used in project 1" } }), "gsc_api_disabled");
  assert.equal(classifyGoogleError("ga4", 403, denied), "ga4_no_access");
  assert.equal(classifyGoogleError("gsc", 403, denied), "gsc_no_access");
  assert.equal(classifyGoogleError("ga4", 404, null), "ga4_property_missing");
  assert.equal(classifyGoogleError("ga4", 400, null), "ga4_bad_request");
  assert.equal(classifyGoogleError("gsc", 429, null), "rate_limited");
  assert.equal(classifyGoogleError("ga4", 503, null), "google_unavailable");
});

test("google: decimals are exact strings", () => {
  assert.equal(ctrDecimal(3, 9), "0.3333");
  assert.equal(ctrDecimal(10, 40), "0.25");
  assert.equal(ctrDecimal(1, 0), null);
  assert.equal(metricDecimal(7.25), "7.25");
  assert.equal(metricDecimal(3), "3");
});

test("ga4: an unlimited report reads every page; a limited one asks once", async () => {
  const offsets: string[] = [];
  const { fetcher } = google({
    ga4: (body) => {
      offsets.push(String(body.offset));
      const offset = Number(body.offset);
      const rows = Array.from({ length: offset === 0 ? 10_000 : 5 }, (_, index) => ga4Row([`/p${offset + index}`], ["1"]));
      return json({ rows, rowCount: 10_005, metadata: { timeZone: "UTC", ...(offset > 0 ? { samplingMetadatas: [{ samplesReadCount: "1", samplingSpaceSize: "2" }] } : {}) } });
    },
  });
  const report = await runGa4Report("t", "123456789", { startDate: "2026-12-01", endDate: "2026-12-09", dimensions: ["pagePath"], metrics: ["screenPageViews"] }, fetcher);
  assert.equal(report.rows.length, 10_005);
  assert.deepEqual(offsets, ["0", "10000"]);
  assert.equal(report.dataState, "sampled");
  offsets.length = 0;
  await runGa4Report("t", "123456789", { startDate: "2026-12-01", endDate: "2026-12-09", dimensions: ["pagePath"], metrics: ["screenPageViews"], limit: 10 }, fetcher);
  assert.deepEqual(offsets, ["0"]);
});

test("ga4: bodies match Doppler's analytics report shapes", async () => {
  const { fetcher, calls } = google();
  const pull = await pullGa4(site(), "t", NOW, fetcher);
  assert.equal(pull.timezone, "Europe/London");
  assert.ok(calls.every((call) => call.url === "https://analyticsdata.googleapis.com/v1beta/properties/123456789:runReport"));

  const daily = pull.reports.ga4_overview_daily!;
  assert.equal(daily.contract_version, DIRECT_CONTRACT);
  assert.equal(daily.project_id, "smscode");
  assert.equal(daily.site, "smscode");
  assert.equal(daily.provider, "ga4");
  assert.equal(daily.availability, "available");
  assert.equal(daily.data_state, "partial"); // today's row is still filling
  assert.equal(daily.source_timezone, "Europe/London");
  assert.equal(daily.snapshot_id, "web.smscode.ga4_overview_daily.20261209T120000");
  assert.deepEqual(daily.rows, [
    { date: "2026-12-08", active_users: 10, new_users: 4, sessions: 12, screen_page_views: 30 },
    { date: "2026-12-09", active_users: 5, new_users: 2, sessions: 6, screen_page_views: 9 },
  ]);
  assert.deepEqual(daily.period, { from: "2026-09-10T23:00:00Z", to: "2026-12-10T00:00:00Z", timezone: "Europe/London" });
  assert.equal((daily.page as { complete_property_total: boolean }).complete_property_total, true);

  const period = pull.reports.ga4_period_unique_users!;
  assert.deepEqual(period.rows, [{ active_users: 120 }]);
  assert.equal(period.must_not_sum_daily_uniques, true);
  assert.deepEqual(
    (period.windows as { days: number; active_users: number }[]).map((window) => [window.days, window.active_users]),
    [[7, 40], [30, 120], [90, 300]],
  );
  assert.deepEqual(period.period, { from: "2026-11-10T00:00:00Z", to: "2026-12-10T00:00:00Z", timezone: "Europe/London" });

  const breakdown = pull.reports.ga4_breakdown!;
  assert.deepEqual(breakdown.rows, [
    { dimension: "pagePath", label: "/", value: 50 },
    { dimension: "pagePath", label: "/pricing", value: 20 },
    { dimension: "country", label: "United Kingdom", value: 30 },
    { dimension: "sessionDefaultChannelGroup", label: "Organic Search", value: 25 },
  ]);
  assert.equal(breakdown.data_state, "partial");
  assert.equal((breakdown.page as { complete_property_total: boolean }).complete_property_total, false);
  const pages = calls.find((call) => (call.body.dimensions as { name: string }[] | undefined)?.[0]?.name === "pagePath");
  assert.equal(pages?.body.limit, "10");
  assert.deepEqual(pages?.body.orderBys, [{ metric: { metricName: "screenPageViews" }, desc: true }]);
});

test("ga4: no rows is unavailable, never a zero report", async () => {
  const { fetcher } = google({ ga4: () => json({ rows: [], rowCount: 0, metadata: { timeZone: "UTC" } }) });
  const pull = await pullGa4(site(), "t", NOW, fetcher);
  const period = pull.reports.ga4_period_unique_users!;
  assert.equal(period.availability, "unavailable");
  assert.equal(period.reason, "period_unique_query_required");
  assert.equal(period.data_state, "unavailable");
  assert.deepEqual(period.coverage, { status: "missing", missing: ["ga4"] });
  assert.deepEqual(period.rows, []);
});

test("gsc: totals and dimension rows keep Pacific dates, exact CTR and only real devices", async () => {
  const { fetcher, calls } = google();
  const pull = await pullGsc(site(), "t", NOW, fetcher);
  assert.ok(calls.every((call) => call.url === "https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Asimnetiq.xyz/searchAnalytics/query"));
  assert.ok(calls.every((call) => call.body.type === "web" && call.body.dataState === "all"));
  assert.deepEqual(calls[0]!.body, { startDate: "2026-11-12", endDate: "2026-12-09", dimensions: ["date"], type: "web", aggregationType: "byProperty", rowLimit: 1000, startRow: 0, dataState: "all" });

  const totals = pull.reports.gsc_daily_totals!;
  assert.equal(totals.source_timezone, "America/Los_Angeles");
  assert.equal(totals.data_state, "partial");
  assert.deepEqual(totals.rows, [
    { date: "2026-12-07", clicks: 10, impressions: 40, ctr: "0.25", position: "4.2", search_type: "web", aggregation_type: "byProperty" },
    { date: "2026-12-08", clicks: 3, impressions: 9, ctr: "0.3333", position: "7.25", search_type: "web", aggregation_type: "byProperty" },
  ]);
  assert.deepEqual(totals.period, { from: "2026-11-12T08:00:00Z", to: "2026-12-10T08:00:00Z", timezone: "America/Los_Angeles" });

  const dims = pull.reports.gsc_dimension_rows!;
  assert.deepEqual(dims.rows, [
    { query: "query-a", clicks: 1, impressions: 7, ctr: "0.1428", position: "12.5" },
    { page: "page-a", clicks: 1, impressions: 7, ctr: "0.1428", position: "12.5" },
    { country: "country-a", clicks: 1, impressions: 7, ctr: "0.1428", position: "12.5" },
    { device: "MOBILE", clicks: 2, impressions: 3, ctr: "0.6666", position: "3" },
  ]);
  assert.equal((dims.page as { complete_property_total: boolean }).complete_property_total, false);
  const page = calls.find((call) => (call.body.dimensions as string[])[0] === "page");
  assert.equal(page?.body.aggregationType, "auto");
  assert.equal(page?.body.rowLimit, 250);
});

function memoryStore(rows: WebStateRow[], failCommit = false) {
  const commits: WebCommitPayload[] = [];
  const store: WebSyncStore = {
    async state() {
      return rows;
    },
    async commit(payload) {
      if (failCommit && payload.ok) throw new Error("db down");
      commits.push(payload);
      return payload.ok ? Object.keys(payload.reports ?? {}).length : 0;
    },
  };
  return { store, commits };
}

test("sync: without a service account nothing is read or written", async () => {
  const { store, commits } = memoryStore([site()]);
  const { fetcher, calls } = google();
  const result = await runWebSync(store, { env: {}, fetcher, now: NOW });
  assert.equal(result.outcome, "google_unconfigured");
  assert.equal(commits.length, 0);
  assert.equal(calls.length, 0);
});

test("sync: pulls both providers per site and commits their reports", async () => {
  const { store, commits } = memoryStore([site(), site({ slug: "simnetiq", project_slug: null, ga4_property_id: "987654321", gsc_site_url: null })]);
  const { fetcher, calls } = google();
  const result = await runWebSync(store, { env: ENV, fetcher, now: NOW });
  assert.equal(result.outcome, "ok");
  assert.deepEqual(result.sites, { smscode: { ga4: "ok", gsc: "ok" }, simnetiq: { ga4: "ok" } });
  assert.equal(calls.filter((call) => call.url.includes("oauth2")).length, 1);
  const ga4 = commits.find((commit) => commit.site === "smscode" && commit.provider === "ga4");
  assert.equal(ga4?.ok, true);
  assert.equal(ga4?.timezone, "Europe/London");
  assert.deepEqual(Object.keys(ga4?.reports ?? {}).sort(), ["ga4_breakdown", "ga4_overview_daily", "ga4_period_unique_users"]);
  const gsc = commits.find((commit) => commit.site === "smscode" && commit.provider === "gsc");
  assert.deepEqual(Object.keys(gsc?.reports ?? {}).sort(), ["gsc_daily_totals", "gsc_dimension_rows"]);
  assert.equal(commits.find((commit) => commit.site === "simnetiq")?.reports?.ga4_overview_daily?.project_id, "simnetiq");
});

test("sync: a site pulled within 3 hours waits, unless forced; nothing due is idle", async () => {
  const recent = new Date(NOW.getTime() - WEB_MIN_INTERVAL_MS + 60_000).toISOString();
  const old = new Date(NOW.getTime() - WEB_MIN_INTERVAL_MS).toISOString();
  const { store, commits } = memoryStore([site({ ga4_last_run_at: recent, gsc_last_run_at: old })]);
  const { fetcher } = google();
  const result = await runWebSync(store, { env: ENV, fetcher, now: NOW });
  assert.deepEqual(result.sites, { smscode: { gsc: "ok" } });
  assert.deepEqual(commits.map((commit) => commit.provider), ["gsc"]);

  const idle = memoryStore([site({ ga4_last_run_at: recent, gsc_last_run_at: recent })]);
  const quiet = google();
  assert.equal((await runWebSync(idle.store, { env: ENV, fetcher: quiet.fetcher, now: NOW })).outcome, "idle");
  assert.equal(quiet.calls.length, 0);

  const forced = memoryStore([site({ ga4_last_run_at: recent, gsc_last_run_at: recent })]);
  const result2 = await runWebSync(forced.store, { env: ENV, fetcher, now: NOW, force: true });
  assert.deepEqual(result2.sites, { smscode: { ga4: "ok", gsc: "ok" } });
});

test("sync: one provider failing is recorded and the rest still commit", async () => {
  const { store, commits } = memoryStore([site()]);
  const { fetcher } = google({ ga4: () => json({ error: { code: 403, message: "User does not have sufficient permissions for this property." } }, 403) });
  const result = await runWebSync(store, { env: ENV, fetcher, now: NOW });
  assert.equal(result.outcome, "partial");
  assert.deepEqual(result.sites, { smscode: { ga4: "ga4_no_access", gsc: "ok" } });
  assert.deepEqual(commits.find((commit) => commit.provider === "ga4"), { site: "smscode", provider: "ga4", ok: false, error: "ga4_no_access" });
  assert.equal(commits.find((commit) => commit.provider === "gsc")?.ok, true);
});

test("sync: a token failure is recorded for every due site and provider", async () => {
  const { store, commits } = memoryStore([site(), site({ slug: "visapassage", project_slug: "visapassage", gsc_site_url: null })]);
  const { fetcher, calls } = google({ token: json({ error: "invalid_grant" }, 400) });
  const result = await runWebSync(store, { env: ENV, fetcher, now: NOW });
  assert.equal(result.outcome, "failed");
  assert.equal(calls.length, 1);
  assert.deepEqual(
    commits.map((commit) => `${commit.site}:${commit.provider}:${commit.error}`).sort(),
    ["smscode:ga4:google_key_invalid", "smscode:gsc:google_key_invalid", "visapassage:ga4:google_key_invalid"],
  );
});

test("sync: a network failure is google_unavailable; a store failure is not blamed on Google", async () => {
  const offline = memoryStore([site({ gsc_site_url: null })]);
  const { fetcher } = google({
    ga4: () => {
      throw new TypeError("fetch failed");
    },
  });
  const result = await runWebSync(offline.store, { env: ENV, fetcher, now: NOW });
  assert.deepEqual(result, { outcome: "failed", sites: { smscode: { ga4: "google_unavailable" } } });

  const broken = memoryStore([site({ gsc_site_url: null })], true);
  const result2 = await runWebSync(broken.store, { env: ENV, fetcher: google().fetcher, now: NOW });
  assert.deepEqual(result2.sites, { smscode: { ga4: "store_unavailable" } });
  assert.equal(broken.commits.length, 0);
});

test("sync: project exports no longer enable analytics datasets", () => {
  const datasets = datasetsFromCapabilities({
    datasets: { finance: false, subscriptions: false, operations: true, analytics: { ga4_overview_daily: true, gsc_daily_totals: true } },
  } as unknown as Parameters<typeof datasetsFromCapabilities>[0]);
  assert.deepEqual(datasets, ["operations/daily"]);
});
