import assert from "node:assert/strict";
import test from "node:test";
import { defaultTags, parseExternalServers, regionFlag } from "@/lib/business-os/servers/inventory";
import { announcementText, digestText } from "@/lib/business-os/servers/messages";
import { costProblem, diffIncidents, serverProblems, serverStatus, summarizeCosts, type Known, type Reading } from "@/lib/business-os/servers/rules";

const reading = (patch: Partial<Reading> = {}): Reading => ({
  key: "vm-1",
  source: "azure",
  name: "vpn-se",
  size: "Standard_B2ts_v2",
  power: "running",
  cpu: [10, 12, 11],
  memFree: [60, 60, 60],
  netIn: 1_000_000,
  flowsRate: 5,
  cpuCredits: 100,
  probeOk: true,
  ddos: false,
  ...patch,
});

const known = (patch: Partial<Known> = {}): Known => ({ key: "vm-1", expectedOff: false, last: { netIn: 1_000_000, flowsRate: 5, probeOk: true }, baseline: { netIn: 2_000_000, flowsRate: 10 }, ...patch });

const kinds = (r: Reading, k?: Known) => serverProblems(r, k).map((problem) => problem.kind);

test("a healthy server has no problems and is live", () => {
  assert.deepEqual(kinds(reading(), known()), []);
  assert.equal(serverStatus(reading(), known(), []), "live");
});

test("a stopped VM is down unless it is normally off", () => {
  const off = reading({ power: "deallocated", cpu: [], memFree: [] });
  assert.deepEqual(kinds(off, known()), ["down"]);
  assert.equal(serverStatus(off, known(), serverProblems(off, known())), "down");
  assert.deepEqual(kinds(off, known({ expectedOff: true })), []);
  assert.equal(serverStatus(off, known({ expectedOff: true }), []), "off");
});

test("one failed probe is not enough; two in a row is down", () => {
  assert.deepEqual(kinds(reading({ probeOk: false }), known()), []);
  assert.deepEqual(kinds(reading({ probeOk: false }), known({ last: { netIn: 1, flowsRate: 1, probeOk: false } })), ["down"]);
});

test("Azure's DDoS flag is critical and replaces the flood guess", () => {
  const huge = reading({ ddos: true, flowsRate: 50_000 });
  const k = known({ last: { netIn: 1, flowsRate: 50_000, probeOk: true } });
  assert.deepEqual(kinds(huge, k), ["ddos"]);
  assert.equal(serverStatus(huge, k, serverProblems(huge, k)), "down");
});

test("flood needs 5x the baseline, above the noise floor, two ticks running", () => {
  const surge = reading({ flowsRate: 1000 });
  assert.deepEqual(kinds(surge, known()), [], "previous tick was normal");
  const k = known({ last: { netIn: 1_000_000, flowsRate: 900, probeOk: true } });
  assert.deepEqual(kinds(surge, k), ["flood"]);
  assert.equal(serverProblems(surge, k)[0].params.metric, "flows");
  // 5x a tiny baseline is still under the floor of 200 new flows a second.
  assert.deepEqual(kinds(reading({ flowsRate: 150 }), known({ last: { netIn: 1, flowsRate: 150, probeOk: true } })), []);
  // No baseline yet (first day): never a flood.
  assert.deepEqual(kinds(surge, { ...k, baseline: null }), []);
});

test("CPU over 90% on average across 15 minutes is overload; a single spike is not", () => {
  assert.deepEqual(kinds(reading({ cpu: [95, 96, 97] }), known()), ["overload"]);
  assert.deepEqual(kinds(reading({ cpu: [20, 30, 99] }), known()), []);
  assert.deepEqual(kinds(reading({ memFree: [8, 7, 9] }), known()), ["overload"]);
});

test("CPU credits only count on burstable sizes", () => {
  assert.deepEqual(kinds(reading({ cpuCredits: 5 }), known()), ["throttle"]);
  assert.deepEqual(kinds(reading({ cpuCredits: 0, size: "Standard_D4s_v5" }), known()), []);
});

test("costs: month-to-date, last month, forecast and spikes", () => {
  const rows = [];
  for (let day = 1; day <= 30; day += 1) rows.push({ day: `2026-11-${String(day).padStart(2, "0")}`, resourceGroup: "core", amount: 2 });
  for (let day = 1; day <= 10; day += 1) rows.push({ day: `2026-12-${String(day).padStart(2, "0")}`, resourceGroup: "core", amount: 2 });
  // Day before "today" minus one = last complete day (Dec 8): a spike in one group.
  rows.push({ day: "2026-12-08", resourceGroup: "vpn-mx", amount: 6 });
  rows.push({ day: "2026-12-08", resourceGroup: "tiny", amount: 3 }, { day: "2026-12-07", resourceGroup: "tiny", amount: 0.5 });
  for (let day = 1; day <= 7; day += 1) rows.push({ day: `2026-12-0${day}`, resourceGroup: "vpn-mx", amount: 1 });
  const summary = summarizeCosts(rows, "USD", "2026-12-10");
  assert.equal(summary.lastMonth, 60);
  assert.equal(summary.monthToDate, 20 + 6 + 7 + 3.5);
  assert.deepEqual(summary.spikes.map((spike) => spike.resourceGroup), ["vpn-mx"]);
  assert.ok(summary.forecast > summary.monthToDate);
  assert.equal(costProblem(summary)?.params.reason, "forecast");
  const calm = summarizeCosts(rows.filter((row) => row.resourceGroup === "core"), "USD", "2026-12-10");
  assert.equal(calm.forecast, 18 + 2 * 22);
  assert.equal(costProblem(calm), null);
});

test("incidents open once, resolve only when evaluated, and leave unchecked ones alone", () => {
  const open = [
    { id: "a", key: "vm-1", kind: "overload" as const },
    { id: "b", key: "vm-2", kind: "down" as const },
    { id: "c", key: null, kind: "cost" as const },
  ];
  const result = diffIncidents([{ key: "vm-1", kind: "throttle", params: {} }], open, { keys: new Set(["vm-1"]), cost: false, collector: true });
  assert.deepEqual(result.open.map((item) => [item.key, item.kind, item.severity]), [["vm-1", "throttle", "warning"]]);
  assert.deepEqual(result.resolve, ["a"]);
  const again = diffIncidents([{ key: "vm-1", kind: "overload", params: {} }], open, { keys: new Set(["vm-1", "vm-2"]), cost: true, collector: true });
  assert.deepEqual(again.open, []);
  assert.deepEqual(again.resolve.sort(), ["b", "c"]);
});

test("inventory: first tags by resource group, flags, and nodes outside Azure", () => {
  assert.deepEqual(defaultTags("doppler-vpn-se").tags, ["VPN", "Doppler"]);
  assert.equal(defaultTags("doppler-win-test").expectedOff, true);
  assert.deepEqual(defaultTags("MONTI_GROUP").tags, ["Client", "Monti"]);
  assert.equal(regionFlag("japaneast"), "🇯🇵");
  assert.equal(regionFlag(null), "🌐");
  const parsed = parseExternalServers(JSON.stringify([{ key: "nl", name: "doppler-nl", host: "example.test", port: 8443, flag: "🇳🇱" }, { key: "BAD KEY", name: "x", host: "y" }, { name: "no-key" }]));
  assert.equal(parsed.length, 1);
  assert.deepEqual(parsed[0].tags, ["VPN"]);
  assert.deepEqual(parseExternalServers("not json"), []);
});

test("Telegram texts never carry money amounts", () => {
  const now = new Date("2026-12-02T10:00:00Z");
  const cost = announcementText({ id: "1", event: "opened", kind: "cost", severity: "warning", params: { reason: "forecast", percent: 40 }, server: null, openedAt: now.toISOString() }, now);
  assert.match(cost, /40% above last month/);
  assert.doesNotMatch(cost, /[$£€]|\d+\.\d{2}/);
  const resolved = announcementText({ id: "2", event: "resolved", kind: "down", severity: "critical", params: { reason: "probe" }, server: "vpn-mx", openedAt: "2026-12-02T09:35:00Z" }, now);
  assert.match(resolved, /^🟢 Resolved after 25 min: vpn-mx/);
  const digest = digestText({ live: 16, total: 17, open: [{ server: "vpn-mx", kind: "down" }], forecast: 120, lastMonth: 100 });
  assert.match(digest, /16\/17 live/);
  assert.match(digest, /\+20% against last month/);
  assert.doesNotMatch(digest, /[$£€]/);
});
