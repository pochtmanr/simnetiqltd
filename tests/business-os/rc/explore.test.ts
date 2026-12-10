import assert from "node:assert/strict";
import test from "node:test";
import { toCsv, toTsv } from "@/lib/business-os/download";
import { alignRight, changeOf, chartRows, dayAggs, figureMatrix, formatFigure, mergeAggs, monthAggs, monthKeys, prevKey, sortRows, trendView, type RcRow, type RcSeriesSpec, type RcWindow } from "@/lib/business-os/rc/explore";
import { rcBuckets, type RcAgg, type RcDay } from "@/lib/business-os/rc/view";

const d = (project: string, chart: string, day: string, value: number, segment = "total"): RcDay => ({ project, chart, segment, day, value });
const DAYS: RcDay[] = [
  d("doppler", "revenue", "2026-12-01", 5),
  d("doppler", "revenue", "2026-12-02", 7),
  d("doppler", "transactions", "2026-12-02", 2),
  d("smscode", "revenue", "2026-12-02", 20),
  d("smscode", "revenue", "2026-12-02", 20, "app_store"),
  d("smscode", "transactions", "2026-12-02", 8),
  d("doppler", "mrr", "2026-12-01", 100),
  d("doppler", "mrr", "2026-12-02", 112),
  d("doppler", "revenue", "2026-11-30", 30),
];
const window = (from: string, to: string): RcWindow => {
  const buckets = rcBuckets(from, to);
  const aggs = dayAggs(DAYS, buckets);
  return { keys: buckets.map((b) => b.key), aggs, sum: mergeAggs(aggs) };
};
const apps = (figure: RcSeriesSpec["figure"]): RcSeriesSpec[] => [
  { key: "doppler", label: "Doppler VPN", color: 0, figure, projects: ["doppler"] },
  { key: "smscode", label: "SMS Code", color: 1, figure, projects: ["smscode"] },
];
const text = { label: (key: string) => key, caption: "" };

test("rc explore: buckets sum flows, keep the last stock and ignore store splits", () => {
  const [first, second] = dayAggs(DAYS, rcBuckets("2026-12-01", "2026-12-02"));
  const value = (rows: RcAgg[], project: string, chart: string) => rows.find((r) => r.project === project && r.chart === chart)?.value;
  assert.equal(value(first, "doppler", "revenue"), 5);
  assert.equal(value(second, "smscode", "revenue"), 20);
  const months = dayAggs(DAYS, rcBuckets("2026-09-01", "2026-12-31"));
  assert.equal(months.length, 4);
  assert.equal(value(months[3], "doppler", "revenue"), 12);
  assert.equal(value(months[3], "doppler", "mrr"), 112);
  assert.equal(value(months[2], "doppler", "revenue"), 30);
  assert.equal(value(mergeAggs(months), "doppler", "revenue"), 42);
  assert.equal(value(mergeAggs(months), "doppler", "mrr"), 112);
});

test("rc explore: a trend lines the earlier window up from the end and leaves gaps empty", () => {
  const view = trendView(window("2026-12-01", "2026-12-02"), window("2026-11-28", "2026-11-30"), apps("revenue"), { figure: "revenue", projects: null }, text);
  assert.deepEqual(view.labels, ["2026-12-01", "2026-12-02"]);
  // Three earlier days against two: the extra leading day is dropped.
  assert.deepEqual(view.prevLabels, ["2026-11-29", "2026-11-30"]);
  assert.deepEqual(view.current.doppler, [5, 7]);
  assert.deepEqual(view.current.smscode, [null, 20]);
  assert.deepEqual(view.current.total, [5, 27]);
  assert.deepEqual(view.previous.doppler, [null, 30]);
  assert.deepEqual(view.figures.total, { now: 32, before: 30 });
  assert.deepEqual(alignRight([1], 3), [null, null, 1]);
});

test("rc explore: rates are worked out per bucket and for the window, never summed", () => {
  const view = trendView(window("2026-12-01", "2026-12-02"), window("2026-11-29", "2026-11-30"), apps("avgTransaction"), { figure: "avgTransaction", projects: null }, text);
  assert.deepEqual(view.current.doppler, [null, 3.5]);
  assert.deepEqual(view.current.total, [null, 2.7]);
  // 32 revenue over 10 transactions, not 3.5 + 2.5.
  assert.equal(view.figures.total.now, 3.2);
  // The cards' own aggregates win over the buckets' sum when given.
  const whole = { now: [{ project: "doppler", chart: "revenue", dim: "total", segment: "total", value: 50 }], before: [] };
  assert.equal(trendView(window("2026-12-01", "2026-12-02"), window("2026-11-29", "2026-11-30"), apps("revenue"), null, text, whole).figures.doppler.now, 50);
});

test("rc explore: months are read from the monthly history", () => {
  assert.deepEqual(monthKeys("2026-02", 3), ["2025-12", "2026-01", "2026-02"]);
  assert.deepEqual(monthKeys("2026-02", 2, 3), ["2025-10", "2025-11"]);
  const monthly = [
    { project: "doppler", chart: "churned_actives", month: "2026-01-01", value: 2 },
    { project: "doppler", chart: "actives", month: "2026-01-01", value: 20 },
    { project: "doppler", chart: "actives_new", month: "2026-01-01", value: 4 },
  ];
  const aggs = monthAggs(monthly, ["2025-12", "2026-01"]);
  assert.deepEqual(aggs[0], []);
  const view = trendView({ keys: ["2025-12", "2026-01"], aggs, sum: mergeAggs(aggs) }, { keys: [], aggs: [], sum: [] }, apps("churnRate").slice(0, 1), null, text);
  // 20 at the end − 4 new + 2 churned = 18 at the start; 2 of 18 left.
  assert.deepEqual(view.current.doppler, [null, 2 / 18]);
  assert.deepEqual(view.prevLabels, [null, null]);
});

test("rc explore: chart rows carry shares and the earlier window", () => {
  const view = trendView(window("2026-12-01", "2026-12-02"), window("2026-11-29", "2026-11-30"), apps("revenue"), { figure: "revenue", projects: null }, text);
  const rows = chartRows(view, ["doppler", "smscode"], { overlay: ["total"] });
  assert.equal(rows[1].doppler, 7);
  assert.equal(rows[1][prevKey("total")], 30);
  assert.equal(rows[1].prevLabel, "2026-11-30");
  const share = chartRows(view, ["doppler", "smscode"], { share: true });
  assert.equal(share[0].doppler, 100);
  assert.equal(share[0].smscode, null);
  assert.equal(Math.round(share[1].smscode as number), 74);
});

test("rc explore: the figures grid has a header, a row per bucket and the window's totals", () => {
  const trend = { series: apps("revenue").map(({ key, label, color }) => ({ key, label, color })), hasTotal: true };
  const view = trendView(window("2026-12-01", "2026-12-02"), window("2026-11-29", "2026-11-30"), apps("revenue"), { figure: "revenue", projects: null }, text);
  const labels = { period: "Period", total: "Total", previous: (name: string) => `${name} · previous`, change: "Change" };
  const plain = figureMatrix(trend, view, false, labels);
  assert.deepEqual(plain[0], ["Period", "Doppler VPN", "SMS Code", "Total"]);
  assert.deepEqual(plain[2], ["2026-12-02", 7, 20, 27]);
  assert.deepEqual(plain[3], ["Total", 12, 20, 32]);
  const compared = figureMatrix(trend, view, true, labels);
  assert.deepEqual(compared[0], ["Period", "Doppler VPN", "Doppler VPN · previous", "SMS Code", "SMS Code · previous", "Total", "Total · previous", "Change"]);
  assert.deepEqual(compared[2], ["2026-12-02", 7, 30, 20, null, 27, 30, -0.1]);
});

test("rc explore: figures and changes read the way the tab writes them", () => {
  assert.equal(formatFigure(1234.5, "money", "USD"), "$1,234.50");
  assert.equal(formatFigure(1234.4, "count", "USD"), "1,234");
  assert.equal(formatFigure(0.123, "percent", "USD"), "12%");
  assert.equal(formatFigure(0.042, "percent", "USD"), "4.2%");
  assert.equal(formatFigure(null, "money", "USD"), "—");
  assert.deepEqual(changeOf({ now: 110, before: 100 }, true), { percent: 10, tone: "ok" });
  assert.deepEqual(changeOf({ now: 110, before: 100 }, false), { percent: 10, tone: "bad" });
  assert.equal(changeOf({ now: 110, before: 0 }, true), null);
});

test("rc explore: tables sort with empty cells last and the pinned row at the end", () => {
  const row = (key: string, revenue: number | null, pinned = false): RcRow => ({ key, pinned, cells: { name: { text: key, value: key }, revenue: { text: null, value: revenue } } });
  const rows = [row("France", 25), row("Austria", null), row("other", 99, true), row("Germany", 40), row("Belgium", 25)];
  const keys = (list: RcRow[]) => list.map((r) => r.key);
  assert.deepEqual(keys(sortRows(rows, null, "desc")), keys(rows));
  assert.deepEqual(keys(sortRows(rows, "revenue", "desc")), ["Germany", "France", "Belgium", "Austria", "other"]);
  assert.deepEqual(keys(sortRows(rows, "revenue", "asc")), ["France", "Belgium", "Germany", "Austria", "other"]);
  assert.deepEqual(keys(sortRows(rows, "name", "asc")), ["Austria", "Belgium", "France", "Germany", "other"]);
});

test("download: CSV keeps numbers raw, escapes text and opens in Excel", () => {
  const csv = toCsv([
    ["Period", "Revenue, USD"],
    ["Dec 1", -3.5],
    ['"x"', null],
    ["=SUM(A1)", 1],
  ]);
  assert.equal(csv, '﻿Period,"Revenue, USD"\r\nDec 1,-3.5\r\n"""x""",\r\n\'=SUM(A1),1\r\n');
  assert.equal(toTsv([["a\tb", 1], [null, 2]]), "a b\t1\n\t2");
});
