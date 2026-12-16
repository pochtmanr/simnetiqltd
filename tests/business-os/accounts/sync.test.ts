import assert from "node:assert/strict";
import test from "node:test";
import { accountsAskText, accountsOverview, parseAccountRegistration, parseAccountSummary } from "@/lib/business-os/accounts/summary";
import type { AccountsCommitPayload } from "@/lib/business-os/accounts/types";
import { ACCOUNTS_MIN_INTERVAL_MS, runAccountsSync, type AccountsSyncStore } from "@/lib/business-os/providers/accounts-sync";
import { productsOverview } from "@/lib/business-os/products/overview";

const NOW = new Date("2026-12-09T12:00:00Z");
const ENV = { ACCOUNTS_PHYSICS_TOKEN: "secret-token" };
const SUMMARY = {
  registered: 3,
  new_7d: 1,
  new_30d: 2,
  active_7d: 1,
  active_30d: 3,
  paying: 1,
  last_signup_at: "2026-12-08T10:00:00+00:00",
  by_provider: { google: 2, apple: 1 },
  by_plan: { free: 2, pro: 1 },
  paid_by_billing_provider: { apple: 1 },
  signups_daily: [{ date: "2026-12-08", count: 1 }, { date: "bad", count: 9 }],
};
const REGISTRATION = { open: true, methods: { web: ["google"], ios: ["apple", "google", "email"] } };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function store(lastRuns: Record<string, string | null> = {}) {
  const commits: AccountsCommitPayload[] = [];
  const value: AccountsSyncStore = {
    lastRuns: async () => lastRuns,
    commit: async (payload) => {
      commits.push(payload);
      return payload.rows?.length ?? 0;
    },
  };
  return { value, commits };
}

/** The product, faked: a summary and two list pages joined by a cursor. */
function product(calls: { url: string; auth: string | null }[]) {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push({ url: String(input), auth: new Headers(init?.headers).get("authorization") });
    if (url.searchParams.get("view") === "summary") return json({ project: "physics", registration: REGISTRATION, summary: SUMMARY });
    if (url.searchParams.get("after") === null) return json({ rows: [{ id: "a", email: "a@example.test" }, { id: "b", email: "b@example.test" }], next: "b" });
    return json({ rows: [{ id: "c", email: "c@example.test" }, "junk"], next: null });
  }) as typeof fetch;
}

test("a pull sends the bearer token, follows the cursor and commits the summary with every account", async () => {
  const calls: { url: string; auth: string | null }[] = [];
  const { value, commits } = store();
  const result = await runAccountsSync(value, { env: ENV, fetcher: product(calls), now: NOW });
  assert.deepEqual(result, { outcome: "ok", projects: { physics: "ok" } });
  assert.deepEqual(calls.map((call) => new URL(call.url).search), ["?view=summary", "?view=list", "?view=list&after=b"]);
  assert.ok(calls.every((call) => call.auth === "Bearer secret-token"));
  assert.equal(commits.length, 1);
  assert.equal(commits[0].ok, true);
  assert.deepEqual(commits[0].summary, SUMMARY);
  assert.deepEqual(commits[0].registration, REGISTRATION);
  assert.deepEqual(commits[0].rows?.map((row) => row.id), ["a", "b", "c"]);
});

test("without a token nothing is asked; a recent run is skipped unless forced", async () => {
  const calls: { url: string; auth: string | null }[] = [];
  assert.deepEqual(await runAccountsSync(store().value, { env: {}, fetcher: product(calls), now: NOW }), { outcome: "unconfigured", projects: {} });
  const recent = new Date(NOW.getTime() - ACCOUNTS_MIN_INTERVAL_MS + 60_000).toISOString();
  assert.deepEqual(await runAccountsSync(store({ physics: recent }).value, { env: ENV, fetcher: product(calls), now: NOW }), { outcome: "idle", projects: {} });
  assert.equal(calls.length, 0);
  const forced = await runAccountsSync(store({ physics: recent }).value, { env: ENV, fetcher: product(calls), now: NOW, force: true });
  assert.equal(forced.outcome, "ok");
});

test("a refused token, a dead product and an unreadable answer are each recorded without account rows", async () => {
  const cases: [typeof fetch, string][] = [
    [(async () => json({ error: "UNAUTHENTICATED" }, 401)) as typeof fetch, "unauthorized"],
    [(async () => { throw new Error("down"); }) as typeof fetch, "source_unavailable"],
    [(async () => json({ nothing: true })) as typeof fetch, "response_invalid"],
  ];
  for (const [fetcher, code] of cases) {
    const { value, commits } = store();
    const result = await runAccountsSync(value, { env: ENV, fetcher, now: NOW });
    assert.deepEqual(result, { outcome: "failed", projects: { physics: code } });
    assert.deepEqual(commits, [{ project: "physics", ok: false, error: code }]);
  }
});

test("the summary is parsed defensively and shown to agents with what is missing named", () => {
  const summary = parseAccountSummary(SUMMARY);
  assert.equal(summary?.registered, 3);
  assert.deepEqual(summary?.signupsDaily, [{ date: "2026-12-08", count: 1 }]);
  assert.equal(parseAccountSummary("nope"), null);
  assert.equal(parseAccountRegistration({ methods: {} }), null);
  const sources = [{ projectSlug: "physics", summary, registration: parseAccountRegistration(REGISTRATION), lastRunAt: null, lastOkAt: "2026-12-09T11:00:00Z", lastError: null }];
  assert.equal(accountsOverview(sources, "physics").projects[0].registered, 3);
  assert.deepEqual(accountsOverview(sources, "doppler").projects, []);
  assert.match(accountsAskText(sources), /physics .*3 registered accounts.*Registration is open \(web: google; ios: apple, google, email\)/);

  const products = productsOverview({ web: null, rc: null, accounts: sources, briefs: null, today: "2026-12-09" });
  const physics = products.products.find((item) => item.project === "physics");
  assert.equal(physics?.accounts?.registered, 3);
  assert.equal(physics?.traffic, null);
  assert.ok(physics?.not_connected.some((line) => line.startsWith("Google Analytics")));
  assert.ok(!physics?.not_connected.some((line) => line.startsWith("Accounts")));
  const doppler = products.products.find((item) => item.project === "doppler");
  assert.ok(doppler?.not_connected.includes("Accounts: this product does not report its accounts to Business OS"));
});
