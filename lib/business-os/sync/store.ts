import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { createSecretClient } from "@/lib/business-os/db/client";
import type { AlertSource, SyncAlertDeps } from "@/lib/business-os/sync/alerts";
import type { SyncClaim, SyncStore } from "@/lib/business-os/sync/worker";

function asClaim(value: unknown): SyncClaim | null {
  if (!value || typeof value !== "object") return null;
  return value as SyncClaim;
}

async function rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
  const result = await createSecretClient().schema("business_os").rpc(name, args);
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

/** Longer than three 18 s pull attempts plus their waits, so a slow source cannot lose the lease mid-commit. */
export const SYNC_LEASE_SECONDS = 90;

export function secretStore(): SyncStore {
  return {
    async claim(workerId) {
      return asClaim(await rpc("claim_sync_lease", { worker_id: workerId, lease_seconds: SYNC_LEASE_SECONDS }));
    },
    async commitRecords(connectionId, workerId, page) {
      return rpc("commit_records_page", { target: connectionId, worker_id: workerId, page });
    },
    async commitSnapshot(connectionId, workerId, page) {
      return rpc("commit_snapshot_page", { target: connectionId, worker_id: workerId, page });
    },
    async resync(connectionId, workerId, endpoint, run) {
      return rpc("begin_resync", { target: connectionId, worker_id: workerId, target_endpoint: endpoint, run: run ?? null });
    },
    async fail(failure) {
      await rpc("record_sync_failure", {
        target: failure.connectionId,
        worker_id: failure.workerId,
        target_endpoint: failure.endpoint,
        error_code: failure.code,
        error_detail: failure.detail.slice(0, 1000),
        retry_seconds: failure.retrySeconds,
        mark_stale: failure.markStale,
        run: failure.run,
        scope: failure.scope,
      });
    },
  };
}

/** Days of superseded snapshot copies and sync run rows kept before the tick deletes them. */
export const SYNC_HISTORY_DAYS = 30;

/** Deletes sync history older than the retention window. Current data and sales records are never touched. */
export async function pruneSyncHistory(): Promise<void> {
  await rpc("prune_sync_history", { keep_days: SYNC_HISTORY_DAYS });
}

export function jobAuthorized(header: string | null, secret: string | null): boolean {
  if (!secret) return false;
  const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  const left = createHash("sha256").update(token).digest();
  const right = createHash("sha256").update(secret).digest();
  return timingSafeEqual(left, right);
}

const SECRET_NAME = /^[A-Z][A-Z0-9_]{2,64}$/;

export function readSourceSecret(reference: string): string | null {
  if (!SECRET_NAME.test(reference)) return null;
  const value = process.env[reference]?.trim();
  return value ? value : null;
}

/** Database side of the sync alerts; the decisions live in alerts.ts. */
export function alertDeps(now: Date, send: SyncAlertDeps["send"]): SyncAlertDeps {
  return {
    now,
    send,
    async state() {
      return (await rpc("sync_alert_state", {})) as AlertSource[];
    },
    async mark(connectionId, next) {
      await rpc("mark_sync_alerted", { target: connectionId, next_status: next });
    },
    async recipients() {
      const bot = process.env.BUSINESS_OS_TELEGRAM_BOT_ID?.trim();
      return bot ? ((await rpc("servers_recipients", { bot })) as string[]) : [];
    },
  };
}
