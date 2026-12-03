import "server-only";
import { userDb } from "@/lib/business-os/brain/read";

/** One dataset of one source: where its paging stands and whether it is failing. */
export type SyncDatasetRow = {
  connectionId: string;
  endpoint: string;
  phase: "backfill" | "incremental";
  coveredThrough: string | null;
  lastSuccessAt: string | null;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
  failureCount: number;
  failingSince: string | null;
  lastErrorCode: string | null;
  lastErrorDetail: string | null;
  /** A page cursor is stored: the dataset is part-way through a multi-page pass. */
  paging: boolean;
};

export type SyncRunRow = {
  id: string;
  connectionId: string;
  endpoint: string;
  status: string;
  attempt: number;
  errorCode: string | null;
  errorDetail: string | null;
  httpStatus: number | null;
  durationMs: number | null;
  requestPath: string | null;
  workerId: string | null;
  startedAt: string;
  finishedAt: string | null;
};

export type SyncHealthRow = {
  connectionId: string;
  status: string;
  lastSuccessAt: string | null;
  lastErrorCode: string | null;
  lastErrorDetail: string | null;
  lastErrorAt: string | null;
  lagSeconds: number | null;
  failingDatasets: number;
};

export type SyncMonitorData = { datasets: SyncDatasetRow[]; runs: SyncRunRow[]; health: SyncHealthRow[] } | { error: string };

/** Runs shown on the Sources tab. At one tick every 5 minutes this is the last 16 hours or so. */
export const SYNC_RUN_LIMIT = 200;

const str = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

export async function loadSyncMonitor(): Promise<SyncMonitorData> {
  const db = await userDb();
  if (!db) return { error: "unauthenticated" };
  const [cursors, runs, health] = await Promise.all([
    db
      .from("sync_cursors")
      .select("connection_id, endpoint, phase, cursor, covered_through, last_success_at, last_attempt_at, next_attempt_at, failure_count, failing_since, last_error_code, last_error_detail")
      .order("endpoint"),
    db
      .from("sync_runs")
      .select("id, connection_id, endpoint, status, attempt, error_code, error_detail, http_status, duration_ms, request_path, worker_id, started_at, finished_at")
      .order("started_at", { ascending: false })
      .limit(SYNC_RUN_LIMIT),
    db.from("source_health").select("connection_id, status, last_success_at, last_error_code, last_error_detail, last_error_at, lag_seconds, failing_datasets"),
  ]);
  if (cursors.error || runs.error || health.error) return { error: "unavailable" };
  return {
    datasets: (cursors.data ?? []).flatMap((row) => {
      const connectionId = str(row.connection_id);
      const endpoint = str(row.endpoint);
      if (!connectionId || !endpoint) return [];
      return [
        {
          connectionId,
          endpoint,
          phase: row.phase === "incremental" ? "incremental" : "backfill",
          coveredThrough: str(row.covered_through),
          lastSuccessAt: str(row.last_success_at),
          lastAttemptAt: str(row.last_attempt_at),
          nextAttemptAt: str(row.next_attempt_at),
          failureCount: num(row.failure_count) ?? 0,
          failingSince: str(row.failing_since),
          lastErrorCode: str(row.last_error_code),
          lastErrorDetail: str(row.last_error_detail),
          paging: Boolean(str(row.cursor)),
        } satisfies SyncDatasetRow,
      ];
    }),
    runs: (runs.data ?? []).flatMap((row) => {
      const id = str(row.id);
      const connectionId = str(row.connection_id);
      const endpoint = str(row.endpoint);
      const status = str(row.status);
      const startedAt = str(row.started_at);
      if (!id || !connectionId || !endpoint || !status || !startedAt) return [];
      return [
        {
          id,
          connectionId,
          endpoint,
          status,
          attempt: num(row.attempt) ?? 1,
          errorCode: str(row.error_code),
          errorDetail: str(row.error_detail),
          httpStatus: num(row.http_status),
          durationMs: num(row.duration_ms),
          requestPath: str(row.request_path),
          workerId: str(row.worker_id),
          startedAt,
          finishedAt: str(row.finished_at),
        },
      ];
    }),
    health: (health.data ?? []).flatMap((row) => {
      const connectionId = str(row.connection_id);
      const status = str(row.status);
      if (!connectionId || !status) return [];
      return [
        {
          connectionId,
          status,
          lastSuccessAt: str(row.last_success_at),
          lastErrorCode: str(row.last_error_code),
          lastErrorDetail: str(row.last_error_detail),
          lastErrorAt: str(row.last_error_at),
          lagSeconds: num(row.lag_seconds),
          failingDatasets: num(row.failing_datasets) ?? 0,
        },
      ];
    }),
  };
}
