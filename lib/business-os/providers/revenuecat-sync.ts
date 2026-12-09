import "server-only";
import { createSecretClient } from "@/lib/business-os/db/client";
import { londonDate } from "@/lib/business-os/finance/london";
import { findFirstDay, pullRcProject, rcClient, rcRecentWindow, readRcConfig, RcError, type RcClientOptions, type RcPull } from "@/lib/business-os/providers/revenuecat";

export type RcProjectState = { last_ok_at: string | null; first_day: string | null };
export type RcCommit =
  | { project: string; ok: true; overview: RcPull["overview"]; currency: string | null; labels: RcPull["labels"]; days: RcPull["days"]; first_day?: string }
  | { project: string; ok: false; error: string };

export type RcSyncStore = {
  state(): Promise<Record<string, RcProjectState>>;
  commit(payload: RcCommit): Promise<number>;
};

export type RcSyncResult = { outcome: "ok" | "partial" | "failed" | "revenuecat_unconfigured"; rows: number; projects: Record<string, string>; failedCharts?: Record<string, string[]> };

/**
 * Pulls every configured RevenueCat project, in parallel (each has its own key and rate limit).
 * A project without a first day has its whole history read, from the first month with revenue;
 * the first day is only recorded when every chart came back, so a gap is filled on the next run.
 * One project failing is recorded and never stops the other.
 */
export async function runRcSync(store: RcSyncStore, options: RcClientOptions & { env?: Record<string, string | undefined>; today?: Date } = {}): Promise<RcSyncResult> {
  const { projects } = readRcConfig(options.env);
  if (projects.length === 0) return { outcome: "revenuecat_unconfigured", rows: 0, projects: {} };
  const state = await store.state();
  const today = londonDate(options.today ?? new Date());
  const outcomes: Record<string, string> = {};
  const failedCharts: Record<string, string[]> = {};
  const rows = await Promise.all(
    projects.map(async (project) => {
      try {
        const getJson = rcClient(project, options);
        const known = state[project.slug]?.first_day ?? null;
        const recent = rcRecentWindow(today);
        let window = recent;
        let firstDay: string | undefined;
        if (!known) {
          firstDay = (await findFirstDay(getJson, today)) ?? recent.from;
          if (firstDay < recent.from) window = { from: firstDay, to: today };
        }
        const pull = await pullRcProject(project, window, { getJson });
        if (pull.failed.length) failedCharts[project.slug] = pull.failed;
        const written = await store.commit({
          project: project.slug,
          ok: true,
          overview: pull.overview,
          currency: pull.currency,
          labels: pull.labels,
          days: pull.days,
          ...(firstDay && pull.failed.length === 0 ? { first_day: firstDay } : {}),
        });
        outcomes[project.slug] = pull.failed.length ? "partial" : "ok";
        return written;
      } catch (error) {
        const code = error instanceof RcError ? error.code : "unavailable";
        outcomes[project.slug] = code;
        await store.commit({ project: project.slug, ok: false, error: code }).catch(() => 0);
        return 0;
      }
    }),
  );
  const ok = Object.values(outcomes).filter((value) => value === "ok").length;
  const some = Object.values(outcomes).filter((value) => value === "ok" || value === "partial").length;
  return {
    outcome: ok === projects.length ? "ok" : some > 0 ? "partial" : "failed",
    rows: rows.reduce((sum, n) => sum + n, 0),
    projects: outcomes,
    ...(Object.keys(failedCharts).length ? { failedCharts } : {}),
  };
}

function rcStore(): RcSyncStore {
  const db = () => createSecretClient().schema("business_os");
  return {
    async state() {
      const result = await db().rpc("rc_state");
      if (result.error) throw new Error(result.error.message);
      return (result.data ?? {}) as Record<string, RcProjectState>;
    },
    async commit(payload) {
      const result = await db().rpc("rc_commit", { payload });
      if (result.error) throw new Error(result.error.message);
      return Number(result.data ?? 0);
    },
  };
}

export function syncRevenueCat(fetcher?: typeof fetch): Promise<RcSyncResult> {
  return runRcSync(rcStore(), { fetcher });
}
