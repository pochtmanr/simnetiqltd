import assert from "node:assert/strict";
import test from "node:test";
import { metricsFromBody } from "@/lib/business-os/servers/azure";

const series = (name: string, data: Record<string, number>[]) => ({ name: { value: name }, timeseries: data.length ? [{ data }] : [] });

test("netIn reads Network In Total, skipping the newest partial bucket", () => {
  const body = { value: [series("Network In Total", [{ total: 10 }, { total: 20 }, { total: 5 }]), series("Network In", [{ total: 1 }, { total: 2 }])] };
  assert.equal(metricsFromBody(body).netIn, 20);
});

test("netIn falls back to Network In when Network In Total is empty (vpn-ca)", () => {
  const body = { value: [series("Network In Total", []), series("Network In", [{ total: 7 }, { total: 9 }, { total: 3 }])] };
  assert.equal(metricsFromBody(body).netIn, 9);
});

test("netIn is null when neither metric has data", () => {
  assert.equal(metricsFromBody({ value: [] }).netIn, null);
});
