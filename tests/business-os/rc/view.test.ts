import assert from "node:assert/strict";
import test from "node:test";
import { periodValue, previousWindow, rcBuckets, rcDelta, rcSeries, rcSplit, rcStale, type RcDay } from "@/lib/business-os/rc/view";

const d = (project: string, chart: string, day: string, value: number, segment = "total"): RcDay => ({ project, chart, segment, day, value });
const DAYS: RcDay[] = [
  d("doppler", "revenue", "2026-12-01", 5),
  d("doppler", "revenue", "2026-12-02", 7),
  d("smscode", "revenue", "2026-12-02", 20),
  d("smscode", "revenue", "2026-12-02", 20, "app_store"),
  d("doppler", "mrr", "2026-12-01", 100),
  d("doppler", "mrr", "2026-12-02", 112),
  d("smscode", "mrr", "2026-12-02", 0),
  d("doppler", "revenue", "2026-11-15", 30),
];

test("rc view: flows add up, stocks take the last day", () => {
  assert.equal(periodValue(DAYS, "revenue", "2026-12-01", "2026-12-31"), 32);
  assert.equal(periodValue(DAYS, "revenue", "2026-12-01", "2026-12-31", ["smscode"]), 20);
  assert.equal(periodValue(DAYS, "mrr", "2026-12-01", "2026-12-31"), 112);
  assert.equal(periodValue(DAYS, "revenue", "2026-12-01", "2026-12-31", ["smscode"], "app_store"), 20);
  assert.equal(periodValue(DAYS, "trials", "2026-12-01", "2026-12-31"), null);
});

test("rc view: previous window has the same length", () => {
  assert.deepEqual(previousWindow("2026-12-01", "2026-12-31"), { prevFrom: "2026-10-31", prevTo: "2026-11-30" });
  assert.equal(periodValue(DAYS, "revenue", "2026-10-31", "2026-11-30"), 30);
});

test("rc view: delta needs a non-zero previous value", () => {
  assert.equal(rcDelta(32, 30), 7);
  assert.equal(rcDelta(5, 0), null);
  assert.equal(rcDelta(null, 3), null);
});

test("rc view: days for a month, months for a year", () => {
  assert.equal(rcBuckets("2026-12-01", "2026-12-31").length, 31);
  const year = rcBuckets("2026-01-01", "2026-12-31");
  assert.equal(year.length, 12);
  assert.deepEqual(year[1], { key: "2026-02", from: "2026-02-01", to: "2026-02-28" });
});

test("rc view: series by project and by store", () => {
  const byProject = rcSeries(DAYS, "revenue", "2026-12-01", "2026-12-02", "project");
  assert.deepEqual(byProject.keys, ["doppler", "smscode"]);
  assert.deepEqual(byProject.values.doppler, [5, 7]);
  assert.deepEqual(byProject.values.smscode, [null, 20]);
  const byStore = rcSeries(DAYS, "revenue", "2026-12-01", "2026-12-02", "segment", ["smscode"]);
  assert.deepEqual(byStore.keys, ["app_store"]);
  assert.deepEqual(byStore.values.app_store, [null, 20]);
});

test("rc view: stale after two hours", () => {
  const p = { slug: "doppler", configured: true, currency: "USD", overview: {}, fetchedAt: "2026-12-04T09:00:00Z", lastRunAt: null, lastError: null };
  assert.equal(rcStale([p], new Date("2026-12-04T10:30:00Z")), false);
  assert.equal(rcStale([p], new Date("2026-12-04T11:30:00Z")), true);
});

test("rc view: split shares the period total by app, biggest first, adding to 100", () => {
  assert.deepEqual(rcSplit(DAYS, "revenue", "2026-12-01", "2026-12-31", ["doppler", "smscode"]), [
    { slug: "smscode", value: 20, share: 63 },
    { slug: "doppler", value: 12, share: 37 },
  ]);
  // An app with nothing in the window still shows, at 0%.
  assert.deepEqual(rcSplit(DAYS, "revenue", "2026-11-01", "2026-11-30", ["doppler", "smscode"]), [
    { slug: "doppler", value: 30, share: 100 },
    { slug: "smscode", value: 0, share: 0 },
  ]);
  assert.deepEqual(rcSplit(DAYS, "revenue", "2027-01-01", "2027-01-31", ["doppler", "smscode"]), []);
});
