import assert from "node:assert/strict";
import test from "node:test";
import { parseChart, parseOverview, rcWindow, readRcConfig, segmentId, pullRcProject } from "@/lib/business-os/providers/revenuecat";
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

test("revenuecat: segmented chart maps measures and stores to our keys", () => {
  const points = parseChart(REVENUE_SEGMENTED, { Revenue: "revenue", Transactions: "transactions" });
  assert.deepEqual(points, [
    { chart: "revenue", segment: "total", day: "2026-12-01", value: 10 },
    { chart: "transactions", segment: "total", day: "2026-12-01", value: 2 },
    { chart: "revenue", segment: "app_store", day: "2026-12-01", value: 7 },
    { chart: "revenue", segment: "play_store", day: "2026-12-01", value: 3 },
  ]);
});

test("revenuecat: unsegmented chart keeps only the measures asked for", () => {
  const churn = {
    measures: [{ display_name: "Actives" }, { display_name: "Churn Rate" }],
    values: [
      { cohort: DAY2, measure: 0, value: 22 },
      { cohort: DAY2, measure: 1, value: 1.5 },
    ],
  };
  assert.deepEqual(parseChart(churn, { "Churn Rate": "churn_rate" }), [{ chart: "churn_rate", segment: "total", day: "2026-12-02", value: 1.5 }]);
});

test("revenuecat: overview drops non-numbers and keeps the currency", () => {
  assert.deepEqual(parseOverview(OVERVIEW), { overview: { active_subscriptions: 22, mrr: 112.4, revenue: 101.31 }, currency: "USD" });
});

test("revenuecat: config needs both env vars per project", () => {
  const { projects, missing } = readRcConfig({ REVENUECAT_DOPPLER_PROJECT_ID: "p1", REVENUECAT_DOPPLER_API_KEY: "sk_1", REVENUECAT_SMSCODE_PROJECT_ID: "p2" });
  assert.deepEqual(projects, [{ slug: "doppler", projectId: "p1", apiKey: "sk_1" }]);
  assert.deepEqual(missing, ["smscode"]);
});

test("revenuecat: first run backfills two years, later runs re-read 35 days", () => {
  assert.deepEqual(rcWindow(null, "2026-12-04"), { from: "2024-12-04", to: "2026-12-04" });
  assert.deepEqual(rcWindow("2026-12-04T10:00:00Z", "2026-12-04"), { from: "2026-10-30", to: "2026-12-04" });
});

test("revenuecat: store names become ids", () => {
  assert.equal(segmentId("App Store"), "app_store");
  assert.equal(segmentId("Total"), "total");
});

function fakeFetch(fail?: string): { fetcher: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const fetcher = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    assert.match(String((init?.headers as Record<string, string>).Authorization), /^Bearer sk_/);
    if (fail && url.includes(fail)) return new Response(JSON.stringify({ type: "authorization_error" }), { status: 403 });
    if (url.includes("/metrics/overview")) return Response.json(OVERVIEW);
    if (url.includes("/charts/revenue")) return Response.json(REVENUE_SEGMENTED);
    return Response.json({ measures: [{ display_name: "MRR" }], values: [{ cohort: DAY1, measure: 0, value: 5 }] });
  }) as typeof fetch;
  return { fetcher, calls };
}

test("revenuecat: one pull reads the overview and six charts with the window", async () => {
  const { fetcher, calls } = fakeFetch();
  const pull = await pullRcProject({ slug: "doppler", projectId: "c0686435", apiKey: "sk_x" }, { from: "2026-11-01", to: "2026-12-04" }, fetcher);
  assert.equal(calls.length, 7);
  assert.ok(calls.every((url) => url.startsWith("https://api.revenuecat.com/v2/projects/c0686435/")));
  assert.ok(calls.find((url) => url.includes("/charts/revenue?"))?.includes("segment=store"));
  assert.ok(calls.find((url) => url.includes("/charts/mrr?"))?.includes("start_date=2026-11-01"));
  assert.equal(pull.currency, "USD");
  assert.ok(pull.days.some((d) => d.chart === "mrr" && d.value === 5));
});

function memoryStore(lastOk: Record<string, string | null> = {}) {
  const commits: Parameters<RcSyncStore["commit"]>[0][] = [];
  const store: RcSyncStore = {
    state: async () => lastOk,
    commit: async (payload) => {
      commits.push(payload);
      return payload.ok ? payload.days.length : 0;
    },
  };
  return { store, commits };
}

test("revenuecat: sync without keys does nothing", async () => {
  const { store, commits } = memoryStore();
  const result = await runRcSync(store, { env: {} });
  assert.equal(result.outcome, "revenuecat_unconfigured");
  assert.equal(commits.length, 0);
});

test("revenuecat: one project failing is recorded and the other still syncs", async () => {
  const { store, commits } = memoryStore();
  const { fetcher } = fakeFetch("/projects/bad/");
  const env = { REVENUECAT_DOPPLER_PROJECT_ID: "good", REVENUECAT_DOPPLER_API_KEY: "sk_1", REVENUECAT_SMSCODE_PROJECT_ID: "bad", REVENUECAT_SMSCODE_API_KEY: "sk_2" };
  const result = await runRcSync(store, { env, fetcher, now: new Date("2026-12-04T12:00:00Z") });
  assert.equal(result.outcome, "partial");
  assert.deepEqual(result.projects, { doppler: "ok", smscode: "http_403_authorization_error" });
  assert.deepEqual(commits.map((c) => [c.project, c.ok]), [["doppler", true], ["smscode", false]]);
});
