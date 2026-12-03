import assert from "node:assert/strict";
import test from "node:test";
import { decideSyncAlerts, runSyncAlerts, type AlertSource } from "@/lib/business-os/sync/alerts";

const now = new Date("2026-12-03T21:30:00Z");

function source(overrides: Partial<AlertSource> = {}): AlertSource {
  return {
    connection_id: "conn-1",
    project: "Doppler",
    environment: "production",
    status: "ok",
    last_success_at: "2026-12-03T21:25:00Z",
    alerted_status: null,
    failing: [],
    ...overrides,
  };
}

const failingDataset = {
  endpoint: "analytics/gsc_dimension_rows",
  failure_count: 4,
  failing_since: "2026-12-03T21:00:00Z",
  error_code: "source_rejected",
  error_detail: "HTTP 400 — malformed_parameter: Cursor is malformed.",
};

test("one failure is not an alert; three in a row or fifteen minutes is, and it is sent once", () => {
  const fresh = { ...failingDataset, failure_count: 1, failing_since: "2026-12-03T21:25:00Z" };
  assert.deepEqual(decideSyncAlerts([source({ failing: [fresh] })], now), []);

  const [opened] = decideSyncAlerts([source({ failing: [failingDataset] })], now);
  assert.equal(opened.next, "failing");
  assert.match(opened.text, /^🔴 Doppler · Production: 1 dataset is failing to sync\./);
  assert.match(opened.text, /analytics\/gsc_dimension_rows: HTTP 400 — malformed_parameter: Cursor is malformed\. \(4 tries, failing for 30 min\)/);
  assert.match(opened.text, /section=integrations/);

  const longAgo = { ...failingDataset, failure_count: 1, failing_since: "2026-12-03T21:10:00Z" };
  assert.equal(decideSyncAlerts([source({ failing: [longAgo] })], now)[0]?.next, "failing");

  assert.deepEqual(decideSyncAlerts([source({ failing: [failingDataset], alerted_status: "failing" })], now), []);
});

test("recovery and staleness are announced on change only", () => {
  const [recovered] = decideSyncAlerts([source({ alerted_status: "failing" })], now);
  assert.equal(recovered.next, "ok");
  assert.equal(recovered.text, "🟢 Doppler · Production is syncing again.");

  const [stale] = decideSyncAlerts([source({ last_success_at: "2026-12-03T12:00:00Z" })], now);
  assert.equal(stale.next, "stale");
  assert.match(stale.text, /no successful sync for 10 h/);

  // Never synced yet is not stale: there is nothing old to warn about.
  assert.deepEqual(decideSyncAlerts([source({ last_success_at: null })], now), []);
});

test("a state is recorded only after someone was told", async () => {
  const marked: string[] = [];
  const base = {
    now,
    state: async () => [source({ failing: [failingDataset] })],
    mark: async (id: string, next: string) => {
      marked.push(`${id}:${next}`);
    },
    recipients: async () => ["111", "222"],
  };
  assert.deepEqual(await runSyncAlerts({ ...base, send: null }), { sent: 0, changed: 0 });
  assert.deepEqual(await runSyncAlerts({ ...base, send: async () => "failed" }), { sent: 0, changed: 1 });
  assert.deepEqual(marked, []);
  assert.deepEqual(await runSyncAlerts({ ...base, send: async (chat) => (chat === "111" ? "sent" : "failed") }), { sent: 1, changed: 1 });
  assert.deepEqual(marked, ["conn-1:failing"]);
});
