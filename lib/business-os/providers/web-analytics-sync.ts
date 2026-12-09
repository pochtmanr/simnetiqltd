import "server-only";
import { createSecretClient } from "@/lib/business-os/db/client";
import { pullGa4 } from "@/lib/business-os/providers/google-analytics";
import { GoogleApiError, googleAccessToken, readGoogleSaConfig } from "@/lib/business-os/providers/google-sa";
import { pullGsc } from "@/lib/business-os/providers/search-console";
import type { WebCommitPayload, WebErrorCode, WebProvider, WebStateRow } from "@/lib/business-os/web/types";

/** A site×provider is pulled at most this often unless forced ("Sync now"). */
/** A little under 3 hours, so the 30-minute providers tick does not push each pull to 3.5 hours. */
export const WEB_MIN_INTERVAL_MS = 3 * 60 * 60 * 1000 - 10 * 60 * 1000;

export type WebSyncStore = {
  state(): Promise<WebStateRow[]>;
  commit(payload: WebCommitPayload): Promise<number>;
};

export type WebSyncResult = {
  outcome: "ok" | "partial" | "failed" | "google_unconfigured" | "idle";
  sites: Record<string, { ga4?: string; gsc?: string }>;
};

type Job = { site: WebStateRow; provider: WebProvider };

function due(lastRunAt: string | null, now: Date, force: boolean): boolean {
  if (force || !lastRunAt) return true;
  const last = Date.parse(lastRunAt);
  return !Number.isFinite(last) || now.getTime() - last >= WEB_MIN_INTERVAL_MS;
}

const errorCode = (error: unknown): WebErrorCode => (error instanceof GoogleApiError ? error.code : "google_unavailable");

/**
 * Pulls GA4 and Search Console for every enabled site with one service account token.
 * Every site×provider runs in parallel and records its own outcome; one failing never stops the others.
 */
export async function runWebSync(
  store: WebSyncStore,
  options: { env?: Record<string, string | undefined>; fetcher?: typeof fetch; now?: Date; force?: boolean } = {},
): Promise<WebSyncResult> {
  const config = readGoogleSaConfig(options.env);
  if (!config) return { outcome: "google_unconfigured", sites: {} };
  const now = options.now ?? new Date();
  const force = options.force ?? false;
  const fetcher = options.fetcher ?? fetch;
  const jobs: Job[] = (await store.state()).flatMap((site) => [
    ...(site.ga4_property_id && due(site.ga4_last_run_at, now, force) ? [{ site, provider: "ga4" as const }] : []),
    ...(site.gsc_site_url && due(site.gsc_last_run_at, now, force) ? [{ site, provider: "gsc" as const }] : []),
  ]);
  if (jobs.length === 0) return { outcome: "idle", sites: {} };

  const sites: WebSyncResult["sites"] = {};
  const note = (job: Job, outcome: string) => {
    sites[job.site.slug] = { ...sites[job.site.slug], [job.provider]: outcome };
  };

  let token: string;
  try {
    token = await googleAccessToken(config, fetcher, Math.floor(now.getTime() / 1000));
  } catch (error) {
    const code = errorCode(error);
    await Promise.all(
      jobs.map(async (job) => {
        note(job, code);
        await store.commit({ site: job.site.slug, provider: job.provider, ok: false, error: code }).catch(() => 0);
      }),
    );
    return { outcome: "failed", sites };
  }

  const results = await Promise.all(
    jobs.map(async (job) => {
      let payload: WebCommitPayload;
      try {
        if (job.provider === "ga4") {
          const pull = await pullGa4(job.site, token, now, fetcher);
          payload = { site: job.site.slug, provider: "ga4", ok: true, timezone: pull.timezone, reports: pull.reports };
        } else {
          const pull = await pullGsc(job.site, token, now, fetcher);
          payload = { site: job.site.slug, provider: "gsc", ok: true, reports: pull.reports };
        }
      } catch (error) {
        const code = errorCode(error);
        note(job, code);
        await store.commit({ site: job.site.slug, provider: job.provider, ok: false, error: code }).catch(() => 0);
        return false;
      }
      try {
        await store.commit(payload);
      } catch {
        note(job, "store_unavailable");
        return false;
      }
      note(job, "ok");
      return true;
    }),
  );
  const ok = results.filter(Boolean).length;
  return { outcome: ok === jobs.length ? "ok" : ok > 0 ? "partial" : "failed", sites };
}

export function webStore(): WebSyncStore {
  const db = () => createSecretClient().schema("business_os");
  return {
    async state() {
      const result = await db().rpc("web_state");
      if (result.error) throw new Error(result.error.message);
      return (Array.isArray(result.data) ? result.data : []) as WebStateRow[];
    },
    async commit(payload) {
      const result = await db().rpc("web_commit", { payload });
      if (result.error) throw new Error(result.error.message);
      return Number(result.data ?? 0);
    },
  };
}

export function syncWebAnalytics(options: { force?: boolean; fetcher?: typeof fetch } = {}): Promise<WebSyncResult> {
  return runWebSync(webStore(), options);
}
