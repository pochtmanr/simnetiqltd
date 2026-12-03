import assert from "node:assert/strict";
import test from "node:test";
import type { CostSummary } from "@/lib/business-os/servers/rules";
import { runServersTick, type FleetItem, type ServersDeps, type ServersState } from "@/lib/business-os/servers/tick";

const item = (patch: Partial<FleetItem> = {}): FleetItem => ({
  key: "vm-1",
  source: "azure",
  name: "vpn-se",
  size: "Standard_B2ts_v2",
  power: "running",
  cpu: [10, 10, 10],
  memFree: [50, 50, 50],
  netIn: 1000,
  flowsRate: 1,
  cpuCredits: 100,
  probeOk: true,
  ddos: false,
  resourceGroup: "doppler-vpn-se",
  location: "swedencentral",
  flag: "🇸🇪",
  provider: "Azure",
  tags: ["VPN"],
  expectedOff: false,
  ...patch,
});

const calm: CostSummary = { currency: "USD", monthToDate: 10, lastMonth: 100, forecast: 90, spikes: [] };

function harness(options: { state?: Partial<ServersState>; items?: FleetItem[]; fleetFails?: boolean; now?: Date; telegram?: boolean; notify?: { event: "opened" | "resolved" }[] }) {
  const commits: Record<string, unknown>[] = [];
  const sent: string[] = [];
  const marked: string[][] = [];
  let costReads = 0;
  const deps: ServersDeps = {
    now: options.now ?? new Date("2026-12-02T08:00:00Z"),
    state: async () => ({ servers: [], open: [], watch: null, ...options.state }),
    readFleet: async () => {
      if (options.fleetFails) throw new Error("azure_403");
      return { items: options.items ?? [item()], complete: true };
    },
    readCosts: async () => {
      costReads += 1;
      return { summary: calm, days: [] };
    },
    commit: async (payload) => {
      commits.push(payload);
      const opened = (payload.open as { kind: string }[]).map((entry, index) => ({
        id: `n${index}`,
        event: "opened" as const,
        kind: entry.kind as never,
        severity: "critical" as const,
        params: {},
        server: "vpn-se",
        openedAt: new Date().toISOString(),
      }));
      return { notify: opened };
    },
    markNotified: async (ids) => {
      marked.push(ids);
    },
    recipients: async () => ["111"],
    send: options.telegram === false ? null : async (_chat, text) => {
      sent.push(text);
      return "sent";
    },
  };
  return { deps, commits, sent, marked, costReads: () => costReads };
}

test("a healthy tick stores the server as live, reads costs once per 6 hours, sends nothing before 9:00", async () => {
  const h = harness({});
  const result = await runServersTick(h.deps);
  assert.equal(result.ok, true);
  assert.equal(h.costReads(), 1);
  const servers = h.commits[0].servers as { status: string; cpu: number }[];
  assert.equal(servers[0].status, "live");
  assert.equal(servers[0].cpu, 10);
  assert.deepEqual(h.sent, []);

  const recent = harness({ state: { watch: { failures: 0, costsAt: "2026-12-02T05:00:00Z", digestOn: null, forecast: null, lastMonth: null } } });
  await runServersTick(recent.deps);
  assert.equal(recent.costReads(), 0);
});

test("a new incident is announced once and marked as notified", async () => {
  const h = harness({ items: [item({ power: "stopped", cpu: [], memFree: [] })] });
  await runServersTick(h.deps);
  assert.deepEqual((h.commits[0].open as { kind: string }[]).map((entry) => entry.kind), ["down"]);
  assert.equal(h.sent.length, 1);
  assert.match(h.sent[0], /vpn-se/);
  assert.deepEqual(h.marked, [["n0"]]);
});

test("Azure failing three ticks in a row opens a collector incident", async () => {
  const second = harness({ fleetFails: true, state: { watch: { failures: 1, costsAt: null, digestOn: null, forecast: null, lastMonth: null } } });
  await runServersTick(second.deps);
  assert.equal(second.commits[0].ok, false);
  assert.deepEqual(second.commits[0].open, []);
  assert.equal(second.costReads(), 0);

  const third = harness({ fleetFails: true, state: { watch: { failures: 2, costsAt: null, digestOn: null, forecast: null, lastMonth: null } } });
  await runServersTick(third.deps);
  assert.deepEqual((third.commits[0].open as { kind: string }[]).map((entry) => entry.kind), ["collector"]);
});

test("a failed Azure read does not resolve server incidents it could not check", async () => {
  const h = harness({ fleetFails: true, state: { open: [{ id: "x", key: "vm-1", kind: "down" }], watch: { failures: 0, costsAt: null, digestOn: null, forecast: null, lastMonth: null } } });
  await runServersTick(h.deps);
  assert.deepEqual(h.commits[0].resolve, []);
});

test("the digest goes out once a day after 9:00 London time, with no money in it", async () => {
  const at = new Date("2026-12-02T09:05:00Z");
  const h = harness({ now: at });
  await runServersTick(h.deps);
  assert.equal(h.commits[0].digestOn, "2026-12-02");
  assert.equal(h.sent.length, 1);
  assert.match(h.sent[0], /1\/1 live/);
  assert.doesNotMatch(h.sent[0], /\$/);

  const done = harness({ now: at, state: { watch: { failures: 0, costsAt: at.toISOString(), digestOn: "2026-12-02", forecast: 90, lastMonth: 100 } } });
  await runServersTick(done.deps);
  assert.equal(done.commits[0].digestOn, undefined);
  assert.equal(done.sent.length, 0);
});

test("without Telegram, incidents are still stored", async () => {
  const h = harness({ telegram: false, items: [item({ ddos: true })] });
  await runServersTick(h.deps);
  assert.deepEqual((h.commits[0].open as { kind: string }[]).map((entry) => entry.kind), ["ddos"]);
  assert.deepEqual(h.marked, []);
});

test("a server seen for the first time is judged with its default 'normally off'", async () => {
  const h = harness({ items: [item({ key: "vm-test", name: "win-test", power: "deallocated", cpu: [], memFree: [], expectedOff: true, tags: ["Test"] })] });
  await runServersTick(h.deps);
  assert.deepEqual(h.commits[0].open, []);
  assert.equal((h.commits[0].servers as { status: string }[])[0].status, "off");
});
