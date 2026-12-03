import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { RunDetail, SyncActivity, SyncKpis } from "@/components/business-os/admin/sections/sync-monitor";
import type { SyncMonitorData, SyncRunRow } from "@/lib/business-os/sync/load";
import { datasetState, runDisplayStatus, summarizeSync } from "@/lib/business-os/sync/present";
import { bosStaticMarkup } from "../bos-render";

const now = new Date();
const minutesAgo = (n: number) => new Date(now.getTime() - n * 60_000).toISOString();

const failedRun: SyncRunRow = {
  id: "r1",
  connectionId: "c1",
  endpoint: "analytics/gsc_dimension_rows",
  status: "failed",
  attempt: 4,
  errorCode: "source_rejected",
  errorDetail: "HTTP 400 — malformed_parameter: Cursor is malformed.",
  httpStatus: 400,
  durationMs: 164,
  requestPath: "/api/business-os/v1/analytics/report?cursor=eyJ2IjoxLCJwcm9q…&from=2026-12-01T00:00:00Z",
  workerId: "cronw-1a2b3c4d",
  startedAt: minutesAgo(3),
  finishedAt: minutesAgo(3),
};

const data: SyncMonitorData = {
  datasets: [
    { connectionId: "c1", endpoint: "analytics/gsc_dimension_rows", phase: "incremental", coveredThrough: minutesAgo(4000), lastSuccessAt: minutesAgo(4000), lastAttemptAt: minutesAgo(3), nextAttemptAt: new Date(now.getTime() + 30 * 60_000).toISOString(), failureCount: 4, failingSince: minutesAgo(4000), lastErrorCode: "source_rejected", lastErrorDetail: failedRun.errorDetail, paging: true },
    { connectionId: "c1", endpoint: "finance/daily", phase: "incremental", coveredThrough: minutesAgo(10), lastSuccessAt: minutesAgo(10), lastAttemptAt: minutesAgo(10), nextAttemptAt: null, failureCount: 0, failingSince: null, lastErrorCode: null, lastErrorDetail: null, paging: false },
  ],
  runs: [
    failedRun,
    { ...failedRun, id: "r2", endpoint: "finance/daily", status: "committed", errorCode: null, errorDetail: null, httpStatus: 200, startedAt: minutesAgo(10) },
    { ...failedRun, id: "r3", endpoint: "overview", status: "leased", errorCode: null, errorDetail: null, httpStatus: null, durationMs: null, startedAt: minutesAgo(30), finishedAt: null },
  ],
  health: [{ connectionId: "c1", status: "degraded", lastSuccessAt: minutesAgo(10), lastErrorCode: "source_rejected", lastErrorDetail: failedRun.errorDetail, lastErrorAt: minutesAgo(3), lagSeconds: 240_000, failingDatasets: 1 }],
};

test("dataset states, run statuses and the summary read the stored facts", () => {
  if ("error" in data) throw new Error("fixture");
  assert.equal(datasetState(data.datasets[0], now), "failing");
  assert.equal(datasetState(data.datasets[1], now), "live");
  assert.equal(datasetState({ ...data.datasets[1], lastSuccessAt: minutesAgo(60 * 30) }, now), "stale");
  assert.equal(runDisplayStatus(data.runs[2], now), "abandoned", "an open run from half an hour ago is not still running");
  assert.equal(runDisplayStatus({ ...data.runs[2], startedAt: minutesAgo(1) }, now), "leased");
  const summary = summarizeSync(data, ["c1"], now);
  assert.deepEqual(
    { healthy: summary.healthy, failing: summary.failingDatasets, total: summary.totalDatasets, rate: summary.successRate },
    { healthy: 0, failing: 1, total: 2, rate: 33 },
  );
});

test("the sync activity shows each dataset's state, the real error and the runs", async () => {
  const html = await bosStaticMarkup(createElement(SyncActivity, { data, sources: [{ connectionId: "c1", name: "Doppler", environment: "production" }] }));
  assert.match(html, /Doppler datasets/);
  assert.match(html, /Analytics · gsc dimension rows/);
  assert.match(html, /Failing · 1/);
  assert.match(html, /Source refused the request/);
  assert.match(html, /Cursor is malformed/);
  assert.match(html, /HTTP 400/);
  assert.match(html, /164 ms/);
  assert.match(html, /Abandoned/);
  assert.doesNotMatch(html, />Running</, "no ghost Running rows");
});

test("the run detail lists every fact and the KPIs summarize the sources", async () => {
  const detail = await bosStaticMarkup(createElement(RunDetail, { run: failedRun, now, locale: "en", t: (path: string) => path }));
  for (const fact of ["400", "source_rejected", "cronw-1a2b3c4d", "Cursor is malformed", "/api/business-os/v1/analytics/report"]) assert.match(detail, new RegExp(fact));

  const kpis = await bosStaticMarkup(createElement(SyncKpis, { data, enabledConnectionIds: ["c1"] }));
  assert.match(kpis, /0\/1/);
  assert.match(kpis, /Needs a look/);
  assert.match(kpis, /3 days/);
  assert.match(kpis, /33%/);

  assert.match(await bosStaticMarkup(createElement(SyncActivity, { data: { error: "unavailable" }, sources: [{ connectionId: "c1", name: "Doppler", environment: "production" }] })), /Sync runs are unavailable/);
});
