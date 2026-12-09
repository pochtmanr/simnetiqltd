import assert from "node:assert/strict";
import test from "node:test";
import { parseChart, parseOverview, productSegment, rcClient, rcRecentWindow, readRcConfig, segmentId, pullRcProject, RC_SPECS } from "@/lib/business-os/providers/revenuecat";
import { runRcSync, type RcSyncStore } from "@/lib/business-os/providers/revenuecat-sync";

// Shapes taken from live RevenueCat API v2 responses (values changed).
const DAY1 = 1796083200; // 2026-12-01
const DAY2 = 1796169600; // 2026-12-02
const REVENUE_SEGMENTED = {
  measures: [{ display_name: "Revenue" }, { display_name: "Transactions" }],
  segments: [{ display_name: "Total", is_total: true }, { display_name: "App Store", is_total: false }, { display_name: "Play Store", is_total: false }],
  values: [
    { cohort: DAY1, measure: 0, segment: 0, value: 10 },
    { cohort: DAY1, measure: 1, segment: 0, value: 2 },
    { cohort: DAY1, measure: 0, segment: 1, value: 7 },
    { cohort: DAY1, measure: 0, segment: 2, value: 3 },
  ],
};
const OVERVIEW = {
  currency: "USD",
  metrics: [
    { id: "active_subscriptions", value: 22 },
    { id: "mrr", value: 112.4 },
    { id: "revenue", value: 101.31 },
    { id: "broken", value: null },
  ],
};

const noSleep = { sleep: async () => {} };

test("revenuecat: segmented chart maps measures and stores to our keys, with dims", () => {
  const points = parseChart(REVENUE_SEGMENTED, { segment: "store", measures: { Revenue: "revenue", Transactions: "transactions" } });
  assert.deepEqual(points, [
    { chart: "revenue", dim: "total", segment: "total", day: "2026-12-01", value: 10 },
    { chart: "transactions", dim: "total", segment: "total", day: "2026-12-01", value: 2 },
    { chart: "revenue", dim: "store", segment: "app_store", day: "2026-12-01", value: 7 },
    { chart: "revenue", dim: "store", segment: "play_store", day: "2026-12-01", value: 3 },
  ]);
});

test("revenuecat: products split into id and label, zeros dropped, totals skipped when asked", () => {
  const body = {
    measures: [{ display_name: "Proceeds" }],
    segments: [{ display_name: "Total", is_total: true }, { display_name: "20 Coins (com.simnetiq.smscode.coins20)" }, { display_name: "vpn_premium_yearly_20off" }, { display_name: "Monthly (vpn_premium_monthly:base)" }],
    values: [
      { cohort: DAY1, measure: 0, segment: 0, value: 9 },
      { cohort: DAY1, measure: 0, segment: 1, value: 5 },
      { cohort: DAY1, measure: 0, segment: 2, value: 0 },
      { cohort: DAY1, measure: 0, segment: 3, value: 4 },
    ],
  };
  const labels: Record<string, string> = {};
  const points = parseChart(body, { segment: "product_id", total: false, measures: { Proceeds: "proceeds" } }, labels);
  assert.deepEqual(points, [
    { chart: "proceeds", dim: "product", segment: "com.simnetiq.smscode.coins20", day: "2026-12-01", value: 5 },
    { chart: "proceeds", dim: "product", segment: "vpn_premium_monthly:base", day: "2026-12-01", value: 4 },
  ]);
  assert.deepEqual(labels, { "com.simnetiq.smscode.coins20": "20 Coins", "vpn_premium_monthly:base": "Monthly" });
  assert.deepEqual(productSegment("vpn_premium_yearly_20off"), { id: "vpn_premium_yearly_20off", name: null });
});

test("revenuecat: countries keep their names", () => {
  const body = { measures: [{ display_name: "New Customers" }], segments: [{ display_name: "Total", is_total: true }, { display_name: "Côte d'Ivoire" }], values: [{ cohort: DAY2, measure: 0, segment: 1, value: 3 }] };
  assert.deepEqual(parseChart(body, { segment: "country", measures: { "New Customers": "customers_new" } }), [{ chart: "customers_new", dim: "country", segment: "Côte d'Ivoire", day: "2026-12-02", value: 3 }]);
});

test("revenuecat: unsegmented chart keeps only the measures asked for", () => {
  const churn = {
    measures: [{ display_name: "Actives" }, { display_name: "Churned Actives" }],
    values: [
      { cohort: DAY2, measure: 0, value: 22 },
      { cohort: DAY2, measure: 1, value: 2 },
    ],
  };
  assert.deepEqual(parseChart(churn, { measures: { "Churned Actives": "churned_actives" } }), [{ chart: "churned_actives", dim: "total", segment: "total", day: "2026-12-02", value: 2 }]);
});

test("revenuecat: overview drops non-numbers and keeps the currency", () => {
  assert.deepEqual(parseOverview(OVERVIEW), { overview: { active_subscriptions: 22, mrr: 112.4, revenue: 101.31 }, currency: "USD" });
});

test("revenuecat: config needs both env vars per project", () => {
  const { projects, missing } = readRcConfig({ REVENUECAT_DOPPLER_PROJECT_ID: "p1", REVENUECAT_DOPPLER_API_KEY: "sk_1", REVENUECAT_SMSCODE_PROJECT_ID: "p2" });
  assert.deepEqual(projects, [{ slug: "doppler", projectId: "p1", apiKey: "sk_1" }]);
  assert.deepEqual(missing, ["smscode"]);
});

test("revenuecat: later runs re-read 35 days", () => {
  assert.deepEqual(rcRecentWindow("2026-12-04"), { from: "2026-10-30", to: "2026-12-04" });
});

test("revenuecat: store names become ids", () => {
  assert.equal(segmentId("App Store"), "app_store");
  assert.equal(segmentId("Total"), "total");
});

test("revenuecat: client spaces requests and retries a 429 once after Retry-After", async () => {
  let clock = 0;
  const waits: number[] = [];
  const statuses = [429, 200, 200];
  const fetcher = (async () => {
    const status = statuses.shift() ?? 200;
    return status === 429 ? new Response("{}", { status, headers: { "retry-after": "7" } }) : Response.json({ ok: true });
  }) as unknown as typeof fetch;
  const getJson = rcClient({ slug: "doppler", projectId: "p", apiKey: "sk_x" }, { fetcher, now: () => clock, sleep: async (ms) => { waits.push(ms); clock += ms; } });
  await getJson("/a");
  await getJson("/b");
  // The retry waits 7 s as told; then each request waits out the rest of the 2.6 s gap.
  assert.deepEqual(waits, [7000, 2600]);
});

const MONTHLY_REVENUE = {
  measures: [{ display_name: "Revenue" }, { display_name: "Transactions" }],
  values: [
    { cohort: Date.parse("2026-09-01T00:00:00Z") / 1000, measure: 0, value: 0 },
    { cohort: Date.parse("2026-10-01T00:00:00Z") / 1000, measure: 0, value: 12 },
    { cohort: Date.parse("2026-11-01T00:00:00Z") / 1000, measure: 0, value: 30 },
  ],
};

function fakeFetch(fail?: string): { fetcher: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const fetcher = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    assert.match(String((init?.headers as Record<string, string>).Authorization), /^Bearer sk_/);
    if (fail && url.includes(fail)) return new Response(JSON.stringify({ type: "authorization_error" }), { status: 403 });
    if (url.includes("/metrics/overview")) return Response.json(OVERVIEW);
    if (url.includes("/charts/revenue?") && url.includes("resolution=2")) return Response.json(MONTHLY_REVENUE);
    if (url.includes("/charts/revenue?")) return Response.json(REVENUE_SEGMENTED);
    return Response.json({ measures: [{ display_name: "MRR" }], values: [{ cohort: DAY1, measure: 0, value: 5 }] });
  }) as typeof fetch;
  return { fetcher, calls };
}

test("revenuecat: one pull reads the overview and every chart spec, daily, and keeps one row per key", async () => {
  const { fetcher, calls } = fakeFetch();
  const pull = await pullRcProject({ slug: "doppler", projectId: "c0686435", apiKey: "sk_x" }, { from: "2026-11-01", to: "2026-12-04" }, { fetcher, ...noSleep });
  assert.equal(calls.length, RC_SPECS.length + 1);
  assert.ok(calls.every((url) => url.startsWith("https://api.revenuecat.com/v2/projects/c0686435/")));
  assert.ok(calls.some((url) => url.includes("/charts/revenue?") && url.includes("segment=country") && url.includes("limit_num_segments=25")));
  assert.ok(calls.some((url) => decodeURIComponent(url).includes('"revenue_type":"proceeds"')));
  assert.ok(calls.find((url) => url.includes("/charts/mrr?"))?.includes("start_date=2026-11-01"));
  assert.equal(pull.currency, "USD");
  assert.deepEqual(pull.failed, []);
  assert.ok(pull.days.some((d) => d.chart === "mrr" && d.value === 5));
  const keys = pull.days.map((d) => `${d.chart}|${d.dim}|${d.segment}|${d.day}`);
  assert.equal(new Set(keys).size, keys.length);
});

test("revenuecat: one chart failing is listed and the rest still come back", async () => {
  const { fetcher } = fakeFetch("/charts/trial_conversion");
  const pull = await pullRcProject({ slug: "doppler", projectId: "p", apiKey: "sk_x" }, { from: "2026-11-01", to: "2026-12-04" }, { fetcher, ...noSleep });
  assert.deepEqual(pull.failed, ["trial_conversion:http_403_authorization_error"]);
  assert.ok(pull.days.length > 0);
});

function memoryStore(state: Record<string, { last_ok_at: string | null; first_day: string | null }> = {}) {
  const commits: Parameters<RcSyncStore["commit"]>[0][] = [];
  const store: RcSyncStore = {
    state: async () => state,
    commit: async (payload) => {
      commits.push(payload);
      return payload.ok ? payload.days.length : 0;
    },
  };
  return { store, commits };
}

const ENV = { REVENUECAT_DOPPLER_PROJECT_ID: "good", REVENUECAT_DOPPLER_API_KEY: "sk_1", REVENUECAT_SMSCODE_PROJECT_ID: "bad", REVENUECAT_SMSCODE_API_KEY: "sk_2" };

test("revenuecat: sync without keys does nothing", async () => {
  const { store, commits } = memoryStore();
  const result = await runRcSync(store, { env: {} });
  assert.equal(result.outcome, "revenuecat_unconfigured");
  assert.equal(commits.length, 0);
});

test("revenuecat: a project without a first day is read from its first month with revenue, and the day is recorded", async () => {
  const { store, commits } = memoryStore();
  const { fetcher, calls } = fakeFetch();
  await runRcSync(store, { env: { REVENUECAT_DOPPLER_PROJECT_ID: "good", REVENUECAT_DOPPLER_API_KEY: "sk_1" }, fetcher, ...noSleep, today: new Date("2026-12-04T12:00:00Z") });
  assert.ok(calls[0].includes("start_date=2018-01-01") && calls[0].includes("resolution=2"));
  assert.ok(calls.find((url) => url.includes("/charts/mrr?"))?.includes("start_date=2026-10-01"));
  assert.equal(commits[0].ok && commits[0].first_day, "2026-10-01");
});

test("revenuecat: a known first day means only the last 35 days are read", async () => {
  const { store, commits } = memoryStore({ doppler: { last_ok_at: "2026-12-04T10:00:00Z", first_day: "2025-01-01" } });
  const { fetcher, calls } = fakeFetch();
  await runRcSync(store, { env: { REVENUECAT_DOPPLER_PROJECT_ID: "good", REVENUECAT_DOPPLER_API_KEY: "sk_1" }, fetcher, ...noSleep, today: new Date("2026-12-04T12:00:00Z") });
  assert.ok(!calls.some((url) => url.includes("start_date=2018-01-01")));
  assert.ok(calls.find((url) => url.includes("/charts/mrr?"))?.includes("start_date=2026-10-30"));
  assert.equal(commits[0].ok && commits[0].first_day, undefined);
});

test("revenuecat: a backfill with a failed chart does not record the first day", async () => {
  const { store, commits } = memoryStore();
  const { fetcher } = fakeFetch("/charts/churn");
  const result = await runRcSync(store, { env: { REVENUECAT_DOPPLER_PROJECT_ID: "good", REVENUECAT_DOPPLER_API_KEY: "sk_1" }, fetcher, ...noSleep, today: new Date("2026-12-04T12:00:00Z") });
  assert.equal(result.outcome, "partial");
  assert.deepEqual(result.failedCharts, { doppler: ["churn:http_403_authorization_error"] });
  assert.equal(commits[0].ok && commits[0].first_day, undefined);
});

test("revenuecat: one project failing is recorded and the other still syncs", async () => {
  const { store, commits } = memoryStore();
  const { fetcher } = fakeFetch("/projects/bad/");
  const result = await runRcSync(store, { env: ENV, fetcher, ...noSleep, today: new Date("2026-12-04T12:00:00Z") });
  assert.equal(result.outcome, "partial");
  assert.deepEqual(result.projects, { doppler: "ok", smscode: "http_403_authorization_error" });
  assert.deepEqual(commits.map((c) => [c.project, c.ok]).sort(), [["doppler", true], ["smscode", false]]);
});
