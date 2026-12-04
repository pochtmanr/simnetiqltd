import "server-only";
import { createSecretClient } from "@/lib/business-os/db/client";
import { londonDate } from "@/lib/business-os/finance/london";
import { pullRcProject, rcWindow, readRcConfig, RcError, type RcPull } from "@/lib/business-os/providers/revenuecat";

export type RcSyncStore = {
  state(): Promise<Record<string, string | null>>;
  commit(payload: { project: string; ok: true; overview: RcPull["overview"]; currency: string | null; days: RcPull["days"] } | { project: string; ok: false; error: string }): Promise<number>;
};

export type RcSyncResult = { outcome: "ok" | "partial" | "failed" | "revenuecat_unconfigured"; rows: number; projects: Record<string, string> };

/** Pulls every configured RevenueCat project. One project failing is recorded and never stops the other. */
export async function runRcSync(store: RcSyncStore, options: { env?: Record<string, string | undefined>; fetcher?: typeof fetch; now?: Date } = {}): Promise<RcSyncResult> {
  const { projects } = readRcConfig(options.env);
  if (projects.length === 0) return { outcome: "revenuecat_unconfigured", rows: 0, projects: {} };
  const state = await store.state();
  const today = londonDate(options.now ?? new Date());
  let rows = 0;
  const outcomes: Record<string, string> = {};
  for (const project of projects) {
    try {
      const pull = await pullRcProject(project, rcWindow(state[project.slug] ?? null, today), options.fetcher);
      rows += await store.commit({ project: project.slug, ok: true, ...pull });
      outcomes[project.slug] = "ok";
    } catch (error) {
      const code = error instanceof RcError ? error.code : "unavailable";
      outcomes[project.slug] = code;
      await store.commit({ project: project.slug, ok: false, error: code }).catch(() => 0);
    }
  }
  const ok = Object.values(outcomes).filter((value) => value === "ok").length;
  return { outcome: ok === projects.length ? "ok" : ok > 0 ? "partial" : "failed", rows, projects: outcomes };
}

function rcStore(): RcSyncStore {
  const db = () => createSecretClient().schema("business_os");
  return {
    async state() {
      const result = await db().rpc("rc_state");
      if (result.error) throw new Error(result.error.message);
      return (result.data ?? {}) as Record<string, string | null>;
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
