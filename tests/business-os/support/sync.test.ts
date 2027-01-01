import assert from "node:assert/strict";
import test from "node:test";
import { SUPPORT_PRODUCTS } from "@/lib/business-os/support/products";
import { runSupportSync, SUPPORT_MIN_INTERVAL_MS, type SupportSyncState, type SupportSyncStore } from "@/lib/business-os/providers/support-sync";
import type { SupportCommitPayload } from "@/lib/business-os/support/types";

const NOW = new Date("2026-12-28T12:00:00Z");
const ENV = { ACCOUNTS_PHYSICS_TOKEN: "secret-token" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ticket = (n: number, at: string, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  number: n,
  created_at: at,
  user_id: null,
  email: `user${n}@example.test`,
  name: null,
  category: "account",
  message: `Message ${n}`,
  locale: "en",
  source: "web",
  ...extra,
});

function store(state: Record<string, SupportSyncState> = {}) {
  const commits: SupportCommitPayload[] = [];
  const value: SupportSyncStore = { state: async () => state, commit: async (payload) => (commits.push(payload), payload.tickets?.length ?? 0) };
  return { value, commits };
}

test("a pull asks for tickets after the stored cursor and follows next until it ends", async () => {
  const calls: string[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer secret-token");
    const url = new URL(String(input));
    calls.push(url.pathname + url.search);
    return url.searchParams.get("after") === "2026-12-01T00:00:00Z"
      ? json({ project: "physics", tickets: [ticket(1, "2026-12-10T10:00:00.123456+00:00")], count: 1, next: "2026-12-10T10:00:00.123456+00:00" })
      : json({ project: "physics", tickets: [ticket(2, "2026-12-11T10:00:00+00:00", { category: "refund_please" }), { id: "broken" }], count: 2, next: null });
  }) as typeof fetch;
  const { value, commits } = store({ physics: { lastRunAt: null, cursor: "2026-12-01T00:00:00Z" } });
  assert.deepEqual(await runSupportSync(value, { env: ENV, fetcher, now: NOW }), { outcome: "ok", projects: { physics: "ok" }, added: 2, skipped: 1 });
  assert.deepEqual(calls, [
    "/api/internal/business-os/support?after=2026-12-01T00%3A00%3A00Z&limit=200",
    "/api/internal/business-os/support?after=2026-12-10T10%3A00%3A00.123456%2B00%3A00&limit=200",
  ]);
  assert.deepEqual(commits[0].tickets?.map((row) => [row.number, row.category]), [[1, "account"], [2, "other"]]);
});

test("the first pull sends no cursor", async () => {
  const calls: string[] = [];
  const fetcher = (async (input: string | URL | Request) => (calls.push(new URL(String(input)).search), json({ tickets: [], count: 0, next: null }))) as typeof fetch;
  const { value, commits } = store();
  assert.equal((await runSupportSync(value, { env: ENV, fetcher, now: NOW })).outcome, "ok");
  assert.deepEqual(calls, ["?limit=200"]);
  assert.deepEqual(commits, [{ project: "physics", ok: true, tickets: [], backfill: true }]);
});

test("without a token nothing is asked; a recent run is skipped unless forced; failures are recorded", async () => {
  const fetcher = (async () => json({ error: "UNAUTHENTICATED" }, 401)) as typeof fetch;
  assert.equal((await runSupportSync(store().value, { env: {}, fetcher, now: NOW })).outcome, "unconfigured");
  const recent = { physics: { lastRunAt: new Date(NOW.getTime() - SUPPORT_MIN_INTERVAL_MS + 30_000).toISOString(), cursor: null } };
  assert.equal((await runSupportSync(store(recent).value, { env: ENV, fetcher, now: NOW })).outcome, "idle");
  const forced = store(recent);
  assert.deepEqual(await runSupportSync(forced.value, { env: ENV, fetcher, now: NOW, force: true }), { outcome: "failed", projects: { physics: "unauthorized" }, added: 0, skipped: 0 });
  assert.deepEqual(forced.commits, [{ project: "physics", ok: false, error: "unauthorized" }]);
  const invalid = (async () => json({ rows: [] })) as typeof fetch;
  assert.deepEqual((await runSupportSync(store().value, { env: ENV, fetcher: invalid, now: NOW })).projects, { physics: "response_invalid" });
});

test("one product failing does not stop the other", async () => {
  SUPPORT_PRODUCTS.other = { ...SUPPORT_PRODUCTS.physics, origin: "https://other.example.test", tokenEnv: "ACCOUNTS_OTHER_TOKEN" };
  try {
    const fetcher = (async (input: string | URL | Request) =>
      new URL(String(input)).host === "other.example.test" ? json({}, 500) : json({ tickets: [ticket(3, "2026-12-12T10:00:00Z")], count: 1, next: null })) as typeof fetch;
    const { value, commits } = store();
    const result = await runSupportSync(value, { env: { ...ENV, ACCOUNTS_OTHER_TOKEN: "t" }, fetcher, now: NOW });
    assert.deepEqual(result, { outcome: "partial", projects: { physics: "ok", other: "source_unavailable" }, added: 1, skipped: 0 });
    assert.deepEqual(commits.find((commit) => commit.project === "other"), { project: "other", ok: false, error: "source_unavailable" });
  } finally {
    delete SUPPORT_PRODUCTS.other;
  }
});

test("a response naming another project cannot put tickets into this inbox", async () => {
  const { value, commits } = store();
  const result = await runSupportSync(value, { env: ENV, fetcher: async () => json({ project: "other", tickets: [ticket(1, NOW.toISOString())] }) });
  assert.equal(result.projects.physics, "response_invalid");
  assert.deepEqual(commits, [{ project: "physics", ok: false, error: "response_invalid" }]);
});
