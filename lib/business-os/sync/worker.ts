import { mapRecordsPage, snapshotPage } from "@/lib/business-os/sync/map";
import { clampRetry, pullSigned, type PullResult } from "@/lib/business-os/sync/pull";
import { contractErrors, schemaForEndpoint } from "@/lib/business-os/sync/validate";

export type SyncClaim = {
  connection_id: string;
  /** The run row the claim opened; the outcome closes it. */
  run_id?: string | null;
  attempt?: number | null;
  project_slug: string;
  environment: string;
  source_environment: string;
  base_url: string;
  key_id: string;
  secret_reference: string;
  endpoint: string;
  cursor: string | null;
  cursor_from?: string | null;
  cursor_to?: string | null;
  phase?: string | null;
  checkpoint?: string | null;
  initial_from: string;
  initial_to: string;
  page_limit: number;
  recognition_basis: string;
  timezone: string;
};

/** Facts about the request, written onto the run row. */
export type RunMeta = {
  id: string | null;
  http_status: number | null;
  duration_ms: number | null;
  request_path: string | null;
  code?: string;
  detail?: string;
};

export type SyncFailure = {
  connectionId: string;
  workerId: string;
  endpoint: string;
  code: string;
  retrySeconds: number;
  markStale: boolean;
  /** What went wrong in words: HTTP status, the source's message, the database error. */
  detail: string;
  /** "connection" backs off the whole source; "dataset" only this dataset. */
  scope: "dataset" | "connection";
  run: RunMeta;
};

export type SyncStore = {
  claim(workerId: string): Promise<SyncClaim | null>;
  commitRecords(connectionId: string, workerId: string, page: unknown): Promise<unknown>;
  commitSnapshot(connectionId: string, workerId: string, page: unknown): Promise<unknown>;
  resync(connectionId: string, workerId: string, endpoint: string, run?: RunMeta): Promise<unknown>;
  fail(failure: SyncFailure): Promise<void>;
};

function detailOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return String(error);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

export async function runSyncTick(
  store: SyncStore,
  input: {
    workerId: string;
    secretFor: (reference: string) => string | null;
    pull?: typeof pullSigned;
  },
): Promise<{ claimed: false } | { claimed: true; outcome: string; endpoint: string }> {
  const claim = await store.claim(input.workerId);
  if (!claim) return { claimed: false };
  const done = (outcome: string) => ({ claimed: true as const, outcome, endpoint: claim.endpoint });
  const runId = claim.run_id ?? null;
  const fail = (
    code: string,
    retrySeconds: number,
    markStale: boolean,
    detail: string,
    scope: "dataset" | "connection",
    run: Partial<RunMeta> = {},
  ) =>
    store.fail({
      connectionId: claim.connection_id,
      workerId: input.workerId,
      endpoint: claim.endpoint,
      code,
      retrySeconds: clampRetry(retrySeconds),
      markStale,
      detail: detail.slice(0, 1000),
      scope,
      run: { id: runId, http_status: null, duration_ms: null, request_path: null, ...run },
    });

  const secret = input.secretFor(claim.secret_reference);
  if (!secret) {
    await fail("source_secret_missing", 3600, false, `Environment variable ${claim.secret_reference} is not set on the server`, "connection");
    return done("source_secret_missing");
  }
  const pull = input.pull ?? pullSigned;
  let result: PullResult;
  try {
    result = await pull({
      claim,
      baseUrl: claim.base_url,
      keyId: claim.key_id,
      secret,
    });
  } catch (error) {
    // A bad endpoint address or dataset name: configuration, not the network.
    await fail("pull_error", 3600, false, `Could not build the request: ${detailOf(error)}`, "dataset");
    return done("pull_error");
  }
  const run: RunMeta = {
    id: runId,
    http_status: result.httpStatus,
    duration_ms: result.durationMs,
    request_path: result.requestPath,
  };
  if (result.kind === "resync") {
    await store.resync(claim.connection_id, input.workerId, claim.endpoint, { ...run, code: result.code, detail: result.detail });
    return done("resync");
  }
  if (result.kind === "retry") {
    await fail("rate_limited", result.retryAfterSeconds, false, result.detail, "connection", run);
    return done("rate_limited");
  }
  if (result.kind === "outage") {
    await fail(result.code, result.retryAfterSeconds, true, result.detail, result.scope, run);
    return done(result.code);
  }
  const schema = schemaForEndpoint(claim.endpoint);
  if (!schema) {
    await fail("schema", 3600, false, `No contract schema for ${claim.endpoint}`, "dataset", run);
    return done("schema");
  }
  let problems: string[];
  try {
    problems = contractErrors(schema, result.body);
  } catch (error) {
    problems = [`validator failed: ${detailOf(error)}`];
  }
  const body = asRecord(result.body);
  if (problems.length > 0 || !body) {
    await fail("schema", 3600, false, `Response does not match the contract: ${problems.join("; ") || "not an object"}`, "dataset", run);
    return done("schema");
  }
  if (claim.endpoint === "finance/records") {
    const mapped = mapRecordsPage(body as Parameters<typeof mapRecordsPage>[0], claim);
    try {
      await store.commitRecords(claim.connection_id, input.workerId, {
        endpoint: claim.endpoint,
        snapshot_id: body.snapshot_id,
        high_watermark: body.high_watermark,
        query_binding_sha256: body.query_binding_sha256,
        data_as_of: body.data_as_of,
        has_more: (body.page as { has_more: boolean }).has_more,
        next_cursor: (body.page as { next_cursor: string | null }).next_cursor,
        checkpoint: (body.page as { next_sync_checkpoint: string | null }).next_sync_checkpoint,
        records: mapped.records,
        quarantine: mapped.quarantine,
        run,
      });
    } catch (error) {
      await fail("commit_failed", 60, false, `Saving the page failed: ${detailOf(error)}`, "dataset", run);
      return done("commit_failed");
    }
    return done(mapped.quarantine.length > 0 ? "quarantine" : "committed");
  }
  try {
    await store.commitSnapshot(claim.connection_id, input.workerId, {
      ...snapshotPage(claim.endpoint, body),
      first_page: !result.cursorSent,
      window_from: result.window?.from ?? null,
      window_to: result.window?.to ?? null,
      run,
    });
  } catch (error) {
    await fail("commit_failed", 60, false, `Saving the page failed: ${detailOf(error)}`, "dataset", run);
    return done("commit_failed");
  }
  return done("committed");
}
