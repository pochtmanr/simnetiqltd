import type { SyncDatasetRow, SyncMonitorData, SyncRunRow } from "@/lib/business-os/sync/load";
import type { BosTranslate } from "@/lib/business-os/t";
import { humanize } from "@/lib/business-os/workspace/format";

/** A dataset with no success for this long is called stale on the Sources tab. */
export const DATASET_STALE_MS = 24 * 3_600_000;
/** A run still open after this long is treated as abandoned in the list. */
export const RUN_RUNNING_MS = 2 * 60_000;

export type DatasetState = "failing" | "stale" | "paging" | "backfill" | "live" | "waiting";

export function datasetState(row: SyncDatasetRow, now: Date): DatasetState {
  if (row.failureCount > 0) return "failing";
  if (!row.lastSuccessAt) return row.lastAttemptAt ? "backfill" : "waiting";
  if (now.getTime() - new Date(row.lastSuccessAt).getTime() > DATASET_STALE_MS) return "stale";
  if (row.paging) return "paging";
  return row.phase === "incremental" ? "live" : "backfill";
}

/** Run status as the list shows it: an open run older than two minutes is abandoned. */
export function runDisplayStatus(run: SyncRunRow, now: Date): string {
  if (run.status === "leased" && now.getTime() - new Date(run.startedAt).getTime() > RUN_RUNNING_MS) return "abandoned";
  return run.status;
}

export function isFailedRun(run: SyncRunRow, now: Date): boolean {
  const status = runDisplayStatus(run, now);
  return status === "failed" || status === "quarantined" || status === "abandoned";
}

export type SyncSummary = {
  healthy: number;
  connected: number;
  failingDatasets: number;
  totalDatasets: number;
  /** Seconds since the oldest dataset's data, over enabled sources. */
  oldestLagSeconds: number | null;
  /** Share of finished runs that committed, 0–100, over the runs loaded. */
  successRate: number | null;
  finishedRuns: number;
};

export function summarizeSync(data: Exclude<SyncMonitorData, { error: string }>, enabledConnectionIds: string[], now: Date): SyncSummary {
  const enabled = new Set(enabledConnectionIds);
  const datasets = data.datasets.filter((row) => enabled.has(row.connectionId));
  const health = data.health.filter((row) => enabled.has(row.connectionId));
  const finished = data.runs.filter((run) => enabled.has(run.connectionId) && runDisplayStatus(run, now) !== "leased");
  const ok = finished.filter((run) => run.status === "committed" || run.status === "resync").length;
  const lags = health.map((row) => row.lagSeconds).filter((lag): lag is number => lag !== null);
  return {
    healthy: health.filter((row) => row.status === "ok").length,
    connected: enabled.size,
    failingDatasets: datasets.filter((row) => row.failureCount > 0).length,
    totalDatasets: datasets.length,
    oldestLagSeconds: lags.length ? Math.max(...lags) : null,
    successRate: finished.length ? Math.round((ok / finished.length) * 100) : null,
    finishedRuns: finished.length,
  };
}

/** Plain-language duration, e.g. "820 ms", "4.2 s", "3 min". */
export function formatDuration(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  return `${Math.round(ms / 60_000)} min`;
}

/**
 * Readable name for an error code; falls back to the code itself for codes added later.
 * Lives here, not in the client component, because the server-rendered Sources page calls it too.
 */
export function errorCodeLabel(code: string | null, t: BosTranslate): string {
  if (!code) return "";
  const path = `sections.sources.errorCode.${code}`;
  const label = t(path);
  return label === path ? humanize(code) : label;
}
