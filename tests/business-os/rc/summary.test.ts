import assert from "node:assert/strict";
import test from "node:test";
import { appFigures, appKind, breakdown, growth, monthlyRows, valuation } from "@/lib/business-os/rc/summary";
import type { RcAgg, RcMonth } from "@/lib/business-os/rc/view";

const a = (project: string, chart: string, value: number, dim = "total", segment = "total"): RcAgg => ({ project, chart, dim, segment, value });
const AGGS: RcAgg[] = [
  a("smscode", "revenue", 400),
  a("smscode", "proceeds", 280),
  a("smscode", "revenue_gross", 420),
  a("smscode", "transactions", 100),
  a("smscode", "refunded_transactions", 4),
  a("smscode", "customers_new", 2000),
  a("smscode", "paying_customers_7d", 60),
  a("smscode", "ltv_30d", 390),
  a("smscode", "paying_customers_30d", 59),
  a("smscode", "revenue", 300, "product", "com.x.coins20"),
  a("smscode", "transactions", 90, "product", "com.x.coins20"),
  a("smscode", "revenue", 100, "product", "com.x.coins55"),
  a("smscode", "revenue", 50, "country", "France"),
  a("doppler", "revenue", 100),
  a("doppler", "proceeds", 70),
  a("doppler", "mrr", 110),
  a("doppler", "actives", 29),
  a("doppler", "actives_new", 5),
  a("doppler", "churned_actives", 12),
  a("doppler", "trials_started", 20),
  a("doppler", "trials_converted", 4),
  a("doppler", "mrr_new", 24),
  a("doppler", "mrr_churned", 86),
  a("doppler", "revenue", 30, "country", "France"),
];

test("rc summary: rates come from their parts", () => {
  const sms = appFigures(AGGS, ["smscode"]);
  assert.equal(sms.refunds, 20);
  assert.equal(sms.refundRate, 0.04);
  assert.equal(sms.avgTransaction, 4);
  assert.ok(Math.abs((sms.storeFee ?? 0) - 0.3) < 1e-9);
  assert.equal(sms.conversion, 0.03);
  assert.equal(sms.mrr, null);
  const doppler = appFigures(AGGS, ["doppler"]);
  assert.equal(doppler.arr, 1320);
  // Start = 29 − 5 + 12 = 36; churn = 12 / 36.
  assert.ok(Math.abs((doppler.churnRate ?? 0) - 12 / 36) < 1e-9);
  assert.equal(doppler.trialConversion, 0.2);
  assert.equal(doppler.mrrNet, -62);
  assert.equal(appFigures(AGGS).revenue, 500);
});

test("rc summary: breakdowns rank by revenue, label products, sum countries across apps", () => {
  const products = breakdown(AGGS, "product", ["smscode"], { smscode: { "com.x.coins20": "20 Coins" } });
  assert.deepEqual(products.map((r) => [r.label, r.revenue, r.share]), [["20 Coins", 300, 0.75], ["com.x.coins55", 100, 0.25]]);
  assert.ok(Math.abs((products[0].avgPrice ?? 0) - 300 / 90) < 1e-9);
  const countries = breakdown(AGGS, "country");
  assert.deepEqual(countries.map((r) => [r.project, r.segment, r.revenue]), [[null, "France", 80]]);
});

const m = (project: string, chart: string, month: string, value: number): RcMonth => ({ project, chart, month: `${month}-01`, value });

test("rc summary: monthly rows start at the first sale and carry refunds", () => {
  const rows = monthlyRows([m("smscode", "revenue", "2026-09", 0), m("smscode", "revenue", "2026-10", 10), m("smscode", "revenue_gross", "2026-10", 12), m("smscode", "revenue", "2026-11", 20)]);
  assert.deepEqual(rows.map((r) => [r.month, r.revenue, r.refunds]), [["2026-10", 10, 2], ["2026-11", 20, null]]);
});

test("rc summary: TTM, growth and run-rate use finished months only", () => {
  const months: RcMonth[] = [];
  for (let i = 0; i < 24; i += 1) {
    const month = new Date(Date.UTC(2024, 11 + i, 1)).toISOString().slice(0, 7); // 2024-12 … 2026-11
    months.push(m("doppler", "revenue", month, i < 12 ? 10 : 20), m("doppler", "proceeds", month, i < 12 ? 7 : 14));
  }
  months.push(m("doppler", "revenue", "2026-12", 999), m("doppler", "mrr", "2026-12", 50));
  const v = valuation(monthlyRows(months), "2026-12-09");
  assert.equal(v.lastFullMonth, "2026-11");
  assert.equal(v.ttm.revenue, 240);
  assert.equal(v.previousTtm.revenue, 120);
  assert.equal(v.ttmGrowth, 1);
  assert.deepEqual(v.runRate, { revenue: 240, proceeds: 168 });
  assert.equal(v.allTime.revenue, 360 + 999);
  assert.equal(v.arr, 600);
  assert.equal(v.firstMonth, "2024-12");
});

test("rc summary: app kind and growth", () => {
  assert.equal(appKind([m("doppler", "mrr", "2026-11", 100)], "doppler"), "subscription");
  assert.equal(appKind([m("smscode", "mrr", "2026-11", 0)], "smscode"), "purchases");
  assert.equal(growth(12, 10), 0.2);
  assert.equal(growth(5, 0), null);
});
