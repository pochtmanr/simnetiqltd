import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import recordsFixture from "@/contracts/business-os/v1/fixtures/positive/finance-records-sale-refund-reversal.json";
import overviewFixture from "@/contracts/business-os/v1/fixtures/positive/overview-partial-coverage.json";
import analyticsFixture from "@/contracts/business-os/v1/fixtures/positive/analytics-ga4-daily-page.json";
import { hash, json, ownerId, readerId, withLedger } from "@/tests/business-os/finance/ledger";
import type { SyncStore } from "@/lib/business-os/sync/worker";
import { runSyncTick } from "@/lib/business-os/sync/worker";

const pullsSql = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations/20260929180000_project_pulls.sql"),
  "utf8",
);
const reconciliationSql = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations/20260929210000_reconciliation.sql"),
  "utf8",
);

const retentionSql = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations/20261128160000_sync_retention.sql"),
  "utf8",
);

const phaseSql = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations/20261128170000_snapshot_phase.sql"),
  "utf8",
);

const observabilitySql = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations/20261204120000_sync_observability.sql"),
  "utf8",
);

const ownerSql = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations/20261204130000_sync_function_owner.sql"),
  "utf8",
);

const staleRetireSql = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/migrations/20261210120000_snapshot_stale_retire.sql"),
  "utf8",
);

const analyticsRetireSql = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../../supabase/business-os/deferred/20261210160000_imported_analytics_retire.sql"),
  "utf8",
);

const capabilities = {
  contract_version: "business-os.contract.v1",
  project_id: "doppler",
  environment: "production",
  formula_versions: ["unconfigured"],
  fx_policy_version: "gbp-unconfigured",
  timezone: "Europe/London",
};

async function withSync() {
  const db = await withLedger();
  await db.exec(pullsSql);
  await db.exec(reconciliationSql);
  await db.exec(retentionSql);
  await db.exec(phaseSql);
  await db.exec(observabilitySql);
  await db.exec(ownerSql);
  await db.exec(staleRetireSql);
  return db;
}

async function enable(db: PGlite, slug: string, datasets: string[], environment = "production") {
  const registered = await db.query<{ id: string }>(
    `select business_os.register_source_connection(
      $1::uuid,
      (select id from business_os.projects where slug = $2),
      $3,
      'https://source.example',
      'source-key-1',
      'BUSINESS_OS_SOURCE_DOPPLER_PRODUCTION'
    ) as id`,
    [ownerId, slug, environment],
  );
  const id = registered.rows[0].id;
  const body = { ...capabilities, project_id: slug, environment };
  const datasetSql = datasets.map((dataset) => `'${dataset.replaceAll("'", "")}'`).join(", ");
  await db.query(
    `select business_os.enable_source_connection(
      $1::uuid, $2::uuid, $3::jsonb, array[${datasetSql}]::text[], 'purchase', 100,
      '2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z'
    )`,
    [ownerId, id, JSON.stringify(body)],
  );
  return id;
}

function store(db: PGlite): SyncStore {
  return {
    async claim(workerId) {
      const rows = await db.query<{ result: unknown }>(
        `select business_os.claim_sync_lease($1, 60) as result`,
        [workerId],
      );
      return json(rows.rows[0]?.result);
    },
    async commitRecords(connectionId, workerId, page) {
      const rows = await db.query<{ result: unknown }>(
        `select business_os.commit_records_page($1::uuid, $2, $3::jsonb) as result`,
        [connectionId, workerId, JSON.stringify(page)],
      );
      return json(rows.rows[0]?.result);
    },
    async commitSnapshot(connectionId, workerId, page) {
      const rows = await db.query<{ result: unknown }>(
        `select business_os.commit_snapshot_page($1::uuid, $2, $3::jsonb) as result`,
        [connectionId, workerId, JSON.stringify(page)],
      );
      return json(rows.rows[0]?.result);
    },
    async resync(connectionId, workerId, endpoint, run) {
      const rows = await db.query<{ result: unknown }>(
        `select business_os.begin_resync($1::uuid, $2, $3, $4::jsonb) as result`,
        [connectionId, workerId, endpoint, run ? JSON.stringify(run) : null],
      );
      return json(rows.rows[0]?.result);
    },
    async fail(failure) {
      await db.query(
        `select business_os.record_sync_failure($1::uuid, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
        [
          failure.connectionId,
          failure.workerId,
          failure.endpoint,
          failure.code,
          failure.detail,
          failure.retrySeconds,
          failure.markStale,
          JSON.stringify(failure.run),
          failure.scope,
        ],
      );
    },
  };
}

/** Makes every connection and dataset due now, as if their backoff had passed. */
async function due(db: PGlite) {
  await db.exec(`update business_os.source_connections set next_attempt_at = null`);
  await db.exec(`update business_os.sync_cursors set next_attempt_at = null`);
}

function sale(overrides: Record<string, unknown> = {}) {
  return {
    project_slug: "doppler",
    environment: "production",
    external_object_id: "invoice-1",
    event_kind: "sale",
    external_adjustment_id: "",
    revision: 1,
    record_type: "sale",
    recognition_basis: "purchase",
    posting: true,
    posting_role: "primary",
    economic_transaction_id: "econ-1",
    counts_as_new_revenue: true,
    original_amount: "10.00",
    original_currency: "GBP",
    quality: "actual",
    occurred_at: "2026-05-01T12:00:00Z",
    formula_version: "unconfigured",
    content_hash: hash(1),
    status: "posted",
    record_id: "sale-1",
    change_sequence: "10",
    debit_account: "clearing-gbp",
    credit_account: "revenue-gbp",
    ...overrides,
  };
}

function recordsPage(records: unknown[], overrides: Record<string, unknown> = {}) {
  return {
    endpoint: "finance/records",
    snapshot_id: "snap-1",
    high_watermark: "100",
    query_binding_sha256: hash(9),
    data_as_of: "2026-05-02T00:00:00Z",
    has_more: false,
    next_cursor: null,
    checkpoint: "ckpt-1",
    records,
    quarantine: [],
    ...overrides,
  };
}

async function claim(db: PGlite, workerId: string) {
  const rows = await db.query<{ result: unknown }>(
    `select business_os.claim_sync_lease($1, 60) as result`,
    [workerId],
  );
  return json<{ connection_id: string; endpoint: string; cursor: string | null; phase: string; initial_from: string } | null>(
    rows.rows[0]?.result,
  );
}

async function commit(db: PGlite, connectionId: string, workerId: string, page: unknown) {
  const rows = await db.query<{ result: unknown }>(
    `select business_os.commit_records_page($1::uuid, $2, $3::jsonb) as result`,
    [connectionId, workerId, JSON.stringify(page)],
  );
  return json<{ committed: boolean; quarantined?: number }>(rows.rows[0]?.result);
}

async function cursorOf(db: PGlite, connectionId: string) {
  const rows = await db.query<{ cursor: string | null; checkpoint: string | null; initial_from: string; phase: string }>(
    `select cursor, checkpoint, initial_from::text, phase
     from business_os.sync_cursors where connection_id = $1`,
    [connectionId],
  );
  return rows.rows[0];
}

async function observationCount(db: PGlite) {
  const rows = await db.query<{ count: string }>(`select count(*)::text as count from business_os.source_observations`);
  return Number(rows.rows[0].count);
}

test("the pulls migration refuses the marketing database", async () => {
  const db = new PGlite();
  await db.exec(`create table public.marketing_contacts (id int);`);
  await assert.rejects(() => db.exec(pullsSql), /marketing_contacts/);
});

test("a second worker cannot claim a leased connection, and an expired lease resumes the same cursor", async () => {
  const db = await withSync();
  const doppler = await enable(db, "doppler", ["finance/records"]);
  const sms = await enable(db, "smscode", ["finance/records"]);
  const first = await claim(db, "worker-one");
  const second = await claim(db, "worker-two");
  assert.ok(first);
  assert.ok(second);
  assert.notEqual(first?.connection_id, second?.connection_id);
  assert.equal(await claim(db, "worker-rest"), null);
  await db.query(
    `update business_os.source_connections set lease_until = clock_timestamp() - interval '1 second' where id = $1`,
    [first?.connection_id],
  );
  const resumed = await claim(db, "worker-next");
  assert.equal(resumed?.connection_id, first?.connection_id);
  assert.equal((await cursorOf(db, first?.connection_id ?? doppler)).cursor, null);
  assert.ok(sms);
});

test("a failed page does not advance the cursor or keep partial facts", async () => {
  const db = await withSync();
  const id = await enable(db, "doppler", ["finance/records"]);
  const leased = await claim(db, "worker-one");
  assert.equal(leased?.connection_id, id);
  await assert.rejects(
    () => commit(db, id, "worker-one", recordsPage([sale(), sale({
      record_id: "sale-2",
      external_object_id: "invoice-2",
      economic_transaction_id: "econ-2",
      content_hash: hash(2),
      change_sequence: "11",
      original_amount: "1.2.3",
    })])),
    /amount_invalid/,
  );
  assert.equal(await observationCount(db), 0);
  assert.equal((await cursorOf(db, id)).cursor, null);
  assert.equal((await cursorOf(db, id)).checkpoint, null);
});

test("duplicate replay, a void revision, a hash conflict, and a foreign project do not double-post", async () => {
  const db = await withSync();
  const id = await enable(db, "doppler", ["finance/records"]);
  await claim(db, "worker-one");
  const page = recordsPage([
    sale(),
    sale({
      revision: 2,
      status: "void",
      supersedes_revision: 1,
      change_sequence: "11",
      content_hash: hash(2),
      posting: false,
    }),
  ]);
  assert.equal((await commit(db, id, "worker-one", page)).committed, true);
  assert.equal(await observationCount(db), 2);
  const statuses = await db.query<{ revision: number; status: string }>(
    `select revision, status from business_os.source_observations order by revision`,
  );
  assert.deepEqual(statuses.rows, [
    { revision: 1, status: "void" },
    { revision: 2, status: "void" },
  ]);
  const openRevenue = await db.query<{ count: string }>(
    `select count(*)::text as count from business_os.financial_entries
     where status = 'posted' and reversal_of is null`,
  );
  assert.equal(Number(openRevenue.rows[0].count), 0);

  await claim(db, "worker-two");
  assert.equal((await commit(db, id, "worker-two", page)).committed, true);
  assert.equal(await observationCount(db), 2);

  await claim(db, "worker-hash");
  const conflict = await commit(db, id, "worker-hash", recordsPage([
    sale({ content_hash: hash(3) }),
  ]));
  assert.equal(conflict.committed, false);
  assert.equal(conflict.quarantined, 1);
  const hashRow = await db.query<{ content_hash: string }>(
    `select content_hash from business_os.source_observations where revision = 1`,
  );
  assert.equal(hashRow.rows[0].content_hash, hash(1));
  assert.equal((await cursorOf(db, id)).checkpoint, "ckpt-1");

  await due(db);
  await claim(db, "worker-bind");
  const bound = await commit(db, id, "worker-bind", recordsPage([
    sale({ project_slug: "smscode", record_id: "other-1", external_object_id: "other-1", economic_transaction_id: "econ-9", content_hash: hash(4) }),
  ]));
  assert.equal(bound.committed, false);
  const reasons = await db.query<{ reason: string; detail: string }>(
    `select reason, detail from business_os.import_quarantine order by created_at`,
  );
  assert.equal(reasons.rows.some((row) => row.reason === "hash_conflict"), true);
  assert.equal(reasons.rows.some((row) => row.detail === "project_mismatch"), true);
});

test("a 410 resync drops the cursor, keeps the original range, and dedups the overlap", async () => {
  const db = await withSync();
  const id = await enable(db, "doppler", ["finance/records"]);
  await claim(db, "worker-one");
  await commit(db, id, "worker-one", recordsPage([sale()]));
  await claim(db, "worker-two");
  const resync = await db.query<{ result: unknown }>(
    `select business_os.begin_resync($1::uuid, 'worker-two', 'finance/records') as result`,
    [id],
  );
  const body = json<{ initial_from: string; initial_to: string }>(resync.rows[0].result);
  assert.equal(body.initial_from, "2026-01-01T00:00:00Z");
  assert.equal(body.initial_to, "2026-02-01T00:00:00Z");
  assert.equal((await cursorOf(db, id)).cursor, null);
  assert.equal((await cursorOf(db, id)).phase, "backfill");
  await claim(db, "worker-next");
  await commit(db, id, "worker-next", recordsPage([sale()]));
  assert.equal(await observationCount(db), 1);
});

test("source outage keeps the last snapshot and marks it stale, and analytics do not post", async () => {
  const db = await withSync();
  const id = await enable(db, "doppler", ["overview", "analytics/ga4_overview_daily"]);
  const overviewClaim = await claim(db, "worker-one");
  assert.equal(overviewClaim?.endpoint, "analytics/ga4_overview_daily");
  await db.query(
    `select business_os.commit_snapshot_page($1::uuid, 'worker-one', $2::jsonb)`,
    [id, JSON.stringify({
      endpoint: "analytics/ga4_overview_daily",
      has_more: false,
      next_cursor: null,
      grain: "ga4_overview_daily",
      timezone: "Europe/London",
      coverage: "partial",
      body: analyticsFixture,
    })],
  );
  const entries = await db.query<{ count: string }>(`select count(*)::text as count from business_os.financial_entries`);
  assert.equal(Number(entries.rows[0].count), 0);

  const next = await claim(db, "worker-two");
  assert.equal(next?.endpoint, "overview");
  await db.query(
    `select business_os.commit_snapshot_page($1::uuid, 'worker-two', $2::jsonb)`,
    [id, JSON.stringify({
      endpoint: "overview",
      has_more: false,
      next_cursor: null,
      grain: "period",
      timezone: "Europe/London",
      coverage: "partial",
      cutoff_from: "2026-09-26T23:00:00Z",
      cutoff_to: "2026-09-27T23:00:00Z",
      body: overviewFixture,
    })],
  );
  await claim(db, "worker-out");
  await db.query(
    `select business_os.record_sync_failure($1::uuid, 'worker-out', 'overview', 'source_unavailable', 'source_unavailable', 60, true)`,
    [id],
  );
  const snapshots = await db.query<{ dataset: string; status: string }>(
    `select dataset, status from business_os.imported_snapshots order by dataset`,
  );
  assert.deepEqual(snapshots.rows, [
    { dataset: "analytics/ga4_overview_daily", status: "current" },
    { dataset: "overview", status: "stale" },
  ]);
});

test("a timeout after the response is received does not advance the cursor, and the replay posts once", async () => {
  const db = await withSync();
  await enable(db, "doppler", ["finance/records"]);
  const sync = store(db);
  let commits = 0;
  const pulling = async () => ({ kind: "ok" as const, body: recordsFixture, paths: ["/api/business-os/v1/finance/records"] });
  const flaky: SyncStore = {
    ...sync,
    async commitRecords(connectionId, workerId, page) {
      commits += 1;
      if (commits === 1) throw new Error("timeout");
      return sync.commitRecords(connectionId, workerId, page);
    },
  };
  const first = await runSyncTick(flaky, {
    workerId: "worker-one",
    secretFor: () => "test-secret",
    pull: pulling,
  });
  assert.equal(first.claimed && first.outcome, "commit_failed");
  assert.equal(await observationCount(db), 0);
  await due(db);
  const second = await runSyncTick(sync, {
    workerId: "worker-two",
    secretFor: () => "test-secret",
    pull: pulling,
  });
  assert.equal(second.claimed && second.outcome, "committed");
  assert.equal(await observationCount(db), recordsFixture.records.length);
  const third = await runSyncTick(sync, {
    workerId: "worker-rest",
    secretFor: () => "test-secret",
    pull: pulling,
  });
  assert.equal(third.claimed && third.outcome, "committed");
  assert.equal(await observationCount(db), recordsFixture.records.length);
});

test("read-only members can inspect sync rows and cannot register a connection", async () => {
  const db = await withSync();
  await enable(db, "doppler", ["finance/records"]);
  await assert.rejects(
    () => db.query(
      `select business_os.register_source_connection(
        $1::uuid,
        (select id from business_os.projects where slug = 'doppler'),
        'staging',
        'https://source.example',
        'source-key-2',
        'BUSINESS_OS_SOURCE_DOPPLER_STAGING'
      )`,
      [readerId],
    ),
    /owner_required/,
  );
  await db.exec("begin");
  await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [readerId]);
  await db.exec("set local role authenticated");
  const visible = await db.query(`select id from business_os.source_connections`);
  await db.exec("commit");
  assert.equal(visible.rows.length, 1);
  await db.exec("begin");
  await db.exec("set local role anon");
  await assert.rejects(() => db.exec(`insert into business_os.source_connections default values`));
  await db.exec("rollback");
});

test("pruning removes old superseded snapshots and run rows and keeps current data", async () => {
  const db = await withSync();
  const id = await enable(db, "doppler", ["analytics/ga4_overview_daily"]);
  for (const snapshot of ["snap-old", "snap-mid", "snap-new"]) {
    await claim(db, `worker-${snapshot}`);
    await db.query(`select business_os.commit_snapshot_page($1::uuid, $2, $3::jsonb)`, [
      id,
      `worker-${snapshot}`,
      JSON.stringify({
        endpoint: "analytics/ga4_overview_daily",
        has_more: false,
        next_cursor: null,
        grain: "ga4_overview_daily",
        timezone: "Europe/London",
        coverage: "partial",
        body: { ...analyticsFixture, snapshot_id: snapshot },
      }),
    ]);
  }
  // Age the first copy and its runs past the window; the second superseded copy stays inside it.
  await db.query(`update business_os.imported_snapshots set created_at = now() - interval '40 days' where snapshot_id = 'snap-old'`);
  await db.query(`update business_os.sync_runs set started_at = now() - interval '40 days' where worker_id = 'worker-snap-old'`);
  const before = await db.query<{ count: string }>(`select count(*)::text as count from business_os.sync_runs`);

  const pruned = json<{ snapshots: number; runs: number }>(
    (await db.query<{ result: unknown }>(`select business_os.prune_sync_history(30) as result`)).rows[0].result,
  );
  assert.equal(pruned.snapshots, 1);
  assert.ok(pruned.runs >= 1);
  const left = await db.query<{ snapshot_id: string; status: string }>(
    `select snapshot_id, status from business_os.imported_snapshots order by snapshot_id`,
  );
  assert.deepEqual(left.rows, [
    { snapshot_id: "snap-mid", status: "retained" },
    { snapshot_id: "snap-new", status: "current" },
  ]);
  const after = await db.query<{ count: string }>(`select count(*)::text as count from business_os.sync_runs`);
  assert.equal(Number(after.rows[0].count), Number(before.rows[0].count) - pruned.runs);
  await assert.rejects(db.query(`select business_os.prune_sync_history(1)`), /retention_invalid/);
});

test("a several-page dataset keeps its phase while paging, so every page asks for the same window", async () => {
  const db = await withSync();
  const id = await enable(db, "doppler", ["analytics/ga4_overview_daily"]);
  const page = (snapshot: string, hasMore: boolean) =>
    JSON.stringify({
      endpoint: "analytics/ga4_overview_daily",
      has_more: hasMore,
      next_cursor: hasMore ? "next-page" : null,
      grain: "ga4_overview_daily",
      timezone: "Europe/London",
      coverage: "partial",
      body: { ...analyticsFixture, snapshot_id: snapshot },
    });
  const phase = async () =>
    (await db.query<{ phase: string }>(`select phase from business_os.sync_cursors where connection_id = $1::uuid`, [id])).rows[0].phase;

  await claim(db, "worker-aaaa");
  await db.query(`select business_os.commit_snapshot_page($1::uuid, 'worker-aaaa', $2::jsonb)`, [id, page("first", true)]);
  assert.equal(await phase(), "backfill");
  await claim(db, "worker-bbbb");
  await db.query(`select business_os.commit_snapshot_page($1::uuid, 'worker-bbbb', $2::jsonb)`, [id, page("first", false)]);
  assert.equal(await phase(), "incremental");

  // The next pass starts in the incremental window and must stay in it for its second page.
  const next = await claim(db, "worker-cccc");
  assert.equal(next?.phase, "incremental");
  await db.query(`select business_os.commit_snapshot_page($1::uuid, 'worker-cccc', $2::jsonb)`, [id, page("second", true)]);
  assert.equal(await phase(), "incremental");
  const follow = await claim(db, "worker-dddd");
  assert.equal(follow?.phase, "incremental");
  assert.equal(follow?.cursor, "next-page");
});

function gscPage(snapshot: string, rows: unknown[], hasMore: boolean, nextCursor: string | null = null) {
  return {
    ...analyticsFixture,
    report: "gsc_dimension_rows",
    provider: "gsc",
    snapshot_id: snapshot,
    rows,
    page: { limit: 2, has_more: hasMore, next_cursor: nextCursor, complete_property_total: true },
  };
}

test("a failing dataset backs off on its own while the others keep syncing, and health keeps its error", async () => {
  const db = await withSync();
  const id = await enable(db, "doppler", ["analytics/ga4_overview_daily", "analytics/gsc_dimension_rows", "overview"]);
  const sync = store(db);
  const seen: string[] = [];
  const pull = async (input: { claim: { endpoint: string } }) => {
    seen.push(input.claim.endpoint);
    if (input.claim.endpoint === "analytics/gsc_dimension_rows") {
      return {
        kind: "outage" as const,
        code: "source_rejected",
        retryAfterSeconds: 900,
        detail: "HTTP 400 — malformed_parameter: Cursor is malformed.",
        scope: "dataset" as const,
        paths: [],
        requestPath: "/api/business-os/v1/analytics/report?report=gsc_dimension_rows",
        httpStatus: 400,
        durationMs: 42,
        cursorSent: false,
        cursorDropped: false,
        window: null,
      };
    }
    const body = input.claim.endpoint === "overview" ? overviewFixture : analyticsFixture;
    return { kind: "ok" as const, body, paths: [], requestPath: null, httpStatus: 200, durationMs: 5, cursorSent: false, cursorDropped: false, window: null };
  };
  for (let i = 0; i < 6; i += 1) {
    await runSyncTick(sync, { workerId: `worker-${i}xxxx`, secretFor: () => "s", pull: pull as never });
    await db.exec(`update business_os.source_connections set next_attempt_at = null`);
  }
  // The failing dataset ran once; the others took the remaining ticks instead of it.
  assert.equal(seen.filter((endpoint) => endpoint === "analytics/gsc_dimension_rows").length, 1);
  assert.ok(seen.filter((endpoint) => endpoint !== "analytics/gsc_dimension_rows").length >= 2);

  const cursor = await db.query<{ failure_count: number; due: boolean; last_error_code: string }>(
    `select failure_count, next_attempt_at > now() as due, last_error_code from business_os.sync_cursors
     where connection_id = $1 and endpoint = 'analytics/gsc_dimension_rows'`,
    [id],
  );
  assert.deepEqual(cursor.rows[0], { failure_count: 1, due: true, last_error_code: "source_rejected" });

  const health = await db.query<{ status: string; last_error_code: string; last_error_detail: string; failing_datasets: number }>(
    `select status, last_error_code, last_error_detail, failing_datasets from business_os.source_health where connection_id = $1`,
    [id],
  );
  assert.deepEqual(health.rows[0], {
    status: "degraded",
    last_error_code: "source_rejected",
    last_error_detail: "HTTP 400 — malformed_parameter: Cursor is malformed.",
    failing_datasets: 1,
  });

  const runs = await db.query<{ status: string; http_status: number | null; duration_ms: number | null; error_detail: string | null }>(
    `select status, http_status, duration_ms, error_detail from business_os.sync_runs where endpoint = 'analytics/gsc_dimension_rows'`,
  );
  assert.deepEqual(runs.rows, [
    { status: "failed", http_status: 400, duration_ms: 42, error_detail: "HTTP 400 — malformed_parameter: Cursor is malformed." },
  ]);
  const leased = await db.query<{ count: string }>(`select count(*)::text as count from business_os.sync_runs where status = 'leased'`);
  assert.equal(leased.rows[0].count, "0");
});

test("a paged snapshot keeps every page's rows, and a new pass drops rows from an unfinished one", async () => {
  const db = await withSync();
  const id = await enable(db, "doppler", ["analytics/gsc_dimension_rows"]);
  const commitPage = async (worker: string, body: Record<string, unknown>, first: boolean) => {
    await claim(db, worker);
    const page = body.page as { has_more: boolean; next_cursor: string | null };
    await db.query(`select business_os.commit_snapshot_page($1::uuid, $2, $3::jsonb)`, [
      id,
      worker,
      JSON.stringify({
        endpoint: "analytics/gsc_dimension_rows",
        has_more: page.has_more,
        next_cursor: page.next_cursor,
        grain: "gsc_dimension_rows",
        first_page: first,
        window_from: "2026-12-01T00:00:00Z",
        window_to: "2027-01-01T00:00:00Z",
        body,
      }),
    ]);
  };
  const stored = async () =>
    (await db.query<{ rows: unknown[] }>(
      `select body -> 'rows' as rows from business_os.imported_snapshots where connection_id = $1 and status = 'current'`,
      [id],
    )).rows[0]?.rows;

  await commitPage("worker-p1xx", gscPage("s1", [{ n: 1 }, { n: 2 }], true, "c2"), true);
  const window = await db.query<{ cursor_from: string }>(
    `select to_char(cursor_from at time zone 'UTC', 'YYYY-MM-DD') as cursor_from from business_os.sync_cursors where connection_id = $1`,
    [id],
  );
  assert.equal(window.rows[0].cursor_from, "2026-12-01");
  await commitPage("worker-p2xx", gscPage("s1", [{ n: 3 }], false), false);
  assert.deepEqual(await stored(), [{ n: 1 }, { n: 2 }, { n: 3 }]);

  // An unfinished pass, then the cursor is dropped and a new pass starts from page one.
  await commitPage("worker-p3xx", gscPage("s2", [{ n: 9 }], true, "c9"), true);
  await commitPage("worker-p4xx", gscPage("s3", [{ n: 4 }], true, "c5"), true);
  await commitPage("worker-p5xx", gscPage("s3", [{ n: 5 }], false), false);
  assert.deepEqual(await stored(), [{ n: 4 }, { n: 5 }]);
});

test("a cursor the source refuses is dropped and the run says why", async () => {
  const db = await withSync();
  const id = await enable(db, "doppler", ["analytics/gsc_dimension_rows"]);
  await db.query(
    `update business_os.sync_cursors set phase = 'incremental', cursor = 'stale-cursor',
       cursor_from = '2026-11-01T00:00:00Z', cursor_to = '2026-12-01T00:00:00Z', pending_rows = '[{"n":1}]'
     where connection_id = $1`,
    [id],
  );
  // A cursor bound to the current window, so the request carries it, and the source refuses it.
  const { londonWindow } = await import("@/lib/business-os/finance/london");
  const month = londonWindow("month", new Date());
  await db.query(`update business_os.sync_cursors set cursor_from = $2, cursor_to = $3 where connection_id = $1`, [
    id,
    month.from,
    month.to,
  ]);
  const { pullSigned } = await import("@/lib/business-os/sync/pull");
  const urls: string[] = [];
  const result = await runSyncTick(store(db), {
    workerId: "worker-refused",
    secretFor: () => "s",
    pull: (input) =>
      pullSigned(input, {
        sleep: async () => {},
        fetchImpl: async (url) => {
          urls.push(url);
          return new Response(JSON.stringify({ error: { code: "malformed_parameter", message: "Cursor is malformed." } }), { status: 400 });
        },
      }),
  });
  assert.equal(result.claimed && result.outcome, "resync");
  assert.match(urls[0], /cursor=stale-cursor/);
  const cursor = await db.query<{ cursor: string | null; pending_rows: unknown; next_attempt_at: string | null }>(
    `select cursor, pending_rows, next_attempt_at from business_os.sync_cursors where connection_id = $1`,
    [id],
  );
  assert.deepEqual(cursor.rows[0], { cursor: null, pending_rows: null, next_attempt_at: null });
  const run = await db.query<{ status: string; error_code: string; error_detail: string; http_status: number }>(
    `select status, error_code, error_detail, http_status from business_os.sync_runs`,
  );
  assert.deepEqual(run.rows, [
    { status: "resync", error_code: "cursor_rejected", error_detail: "HTTP 400 — malformed_parameter: Cursor is malformed.", http_status: 400 },
  ]);
});

test("a run whose worker died is closed as abandoned by the next prune", async () => {
  const db = await withSync();
  await enable(db, "doppler", ["overview"]);
  await claim(db, "worker-dead");
  await db.query(`update business_os.sync_runs set started_at = now() - interval '20 minutes'`);
  const pruned = json<{ abandoned: number }>(
    (await db.query<{ result: unknown }>(`select business_os.prune_sync_history(30) as result`)).rows[0].result,
  );
  assert.equal(pruned.abandoned, 1);
  const rows = await db.query<{ status: string }>(`select status from business_os.sync_runs`);
  assert.deepEqual(rows.rows, [{ status: "abandoned" }]);
});

test("the alert state lists failing datasets and remembers what was announced", async () => {
  const db = await withSync();
  const id = await enable(db, "doppler", ["overview"]);
  await claim(db, "worker-alert");
  await db.query(
    `select business_os.record_sync_failure($1::uuid, 'worker-alert', 'overview', 'source_error', 'HTTP 500', 120, true)`,
    [id],
  );
  const state = json<Array<{ project: string; status: string; failing: Array<{ endpoint: string; failure_count: number }> }>>(
    (await db.query<{ result: unknown }>(`select business_os.sync_alert_state() as result`)).rows[0].result,
  );
  assert.equal(state[0].failing[0].endpoint, "overview");
  assert.equal(state[0].failing[0].failure_count, 1);
  await db.query(`select business_os.mark_sync_alerted($1::uuid, 'failing')`, [id]);
  const after = json<Array<{ alerted_status: string }>>(
    (await db.query<{ result: unknown }>(`select business_os.sync_alert_state() as result`)).rows[0].result,
  );
  assert.equal(after[0].alerted_status, "failing");
});

function overviewPage(snapshot: string) {
  return JSON.stringify({
    endpoint: "overview",
    has_more: false,
    next_cursor: null,
    grain: "period",
    timezone: "Europe/London",
    coverage: "partial",
    body: { ...overviewFixture, snapshot_id: snapshot },
  });
}

async function snapshotStatuses(db: PGlite) {
  return (
    await db.query<{ snapshot_id: string; status: string }>(
      `select snapshot_id, status from business_os.imported_snapshots order by snapshot_id`,
    )
  ).rows;
}

test("after an outage, the next snapshot retires the stale copy instead of leaving it beside the current one", async () => {
  const db = await withSync();
  const id = await enable(db, "doppler", ["overview"]);
  await claim(db, "worker-first");
  await db.query(`select business_os.commit_snapshot_page($1::uuid, 'worker-first', $2::jsonb)`, [id, overviewPage("snap-old")]);
  await due(db);
  await claim(db, "worker-out");
  await db.query(
    `select business_os.record_sync_failure($1::uuid, 'worker-out', 'overview', 'source_unavailable', 'source_unavailable', 60, true)`,
    [id],
  );
  assert.deepEqual(await snapshotStatuses(db), [{ snapshot_id: "snap-old", status: "stale" }]);

  await due(db);
  await claim(db, "worker-back");
  await db.query(`select business_os.commit_snapshot_page($1::uuid, 'worker-back', $2::jsonb)`, [id, overviewPage("snap-new")]);
  assert.deepEqual(await snapshotStatuses(db), [
    { snapshot_id: "snap-new", status: "current" },
    { snapshot_id: "snap-old", status: "retained" },
  ]);
});

test("the stale fix retires stale copies left beside a current copy or a newer stale copy", async () => {
  const db = await withSync();
  const overview = await enable(db, "doppler", ["overview"]);
  const sms = await enable(db, "smscode", ["overview"]);
  const insert = (connection: string, snapshot: string, status: string, age: string) =>
    db.query(
      `insert into business_os.imported_snapshots (organization_id, connection_id, dataset, snapshot_id, body, status, created_at)
       select organization_id, id, 'overview', $2, '{}'::jsonb, $3, now() - $4::interval
       from business_os.source_connections where id = $1::uuid`,
      [connection, snapshot, status, age],
    );
  // The bug: an old stale copy left beside the current one.
  await insert(overview, "d-stale", "stale", "2 days");
  await insert(overview, "d-current", "current", "1 day");
  // Two stale copies: only the newest stays stale. A lone stale copy stays stale.
  await insert(sms, "s-older", "stale", "3 days");
  await insert(sms, "s-newer", "stale", "1 day");
  await db.exec(staleRetireSql);
  assert.deepEqual(await snapshotStatuses(db), [
    { snapshot_id: "d-current", status: "current" },
    { snapshot_id: "d-stale", status: "retained" },
    { snapshot_id: "s-newer", status: "stale" },
    { snapshot_id: "s-older", status: "retained" },
  ]);
});

test("retiring imported analytics keeps the other datasets and drops the analytics cursors", async () => {
  const db = await withSync();
  const id = await enable(db, "doppler", ["overview", "analytics/ga4_overview_daily"]);
  await claim(db, "worker-ga4x");
  await db.query(`select business_os.commit_snapshot_page($1::uuid, 'worker-ga4x', $2::jsonb)`, [
    id,
    JSON.stringify({
      endpoint: "analytics/ga4_overview_daily",
      has_more: false,
      next_cursor: null,
      grain: "ga4_overview_daily",
      timezone: "Europe/London",
      coverage: "partial",
      body: analyticsFixture,
    }),
  ]);
  await db.exec(analyticsRetireSql);
  const conn = await db.query<{ enabled_datasets: string[] }>(
    `select enabled_datasets from business_os.source_connections where id = $1`,
    [id],
  );
  assert.deepEqual(conn.rows[0].enabled_datasets, ["overview"]);
  const cursors = await db.query<{ endpoint: string }>(`select endpoint from business_os.sync_cursors where connection_id = $1`, [id]);
  assert.deepEqual(cursors.rows, [{ endpoint: "overview" }]);
  const snapshots = await db.query<{ dataset: string; status: string }>(`select dataset, status from business_os.imported_snapshots`);
  assert.deepEqual(snapshots.rows, [{ dataset: "analytics/ga4_overview_daily", status: "retained" }]);
});
