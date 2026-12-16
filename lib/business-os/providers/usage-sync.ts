import "server-only";
import { createSecretClient } from "@/lib/business-os/db/client";
import { ACCOUNT_ENDPOINTS } from "@/lib/business-os/accounts/types";
import type { UsageCommitPayload, UsageErrorCode } from "@/lib/business-os/usage/types";

/** A product is asked at most this often unless forced: a little under an hour, so the 30-minute tick lands on every second run. */
export const USAGE_MIN_INTERVAL_MS = 50 * 60 * 1000;

export type UsageSyncStore = {
  /** project slug → when it was last asked. */
  lastRuns(): Promise<Record<string, string | null>>;
  commit(payload: UsageCommitPayload): Promise<number>;
};

export type UsageSyncResult = {
  outcome: "ok" | "partial" | "failed" | "unconfigured" | "idle";
  projects: Record<string, string>;
};

class UsageError extends Error {
  constructor(readonly code: UsageErrorCode) {
    super(code);
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** The usage endpoint sits next to the accounts endpoint and takes the same bearer token. */
export const usageUrl = (accountsUrl: string) => accountsUrl.replace(/\/accounts$/, "/usage");

/** The last 90 days of one product: daily figures and top lists. */
export async function pullUsage(url: string, token: string, fetcher: typeof fetch = fetch): Promise<Pick<UsageCommitPayload, "from" | "to" | "daily" | "top">> {
  let response: Response;
  try {
    response = await fetcher(url, { headers: { authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new UsageError("source_unavailable");
  }
  if (response.status === 401 || response.status === 403) throw new UsageError("unauthorized");
  if (!response.ok) throw new UsageError("source_unavailable");
  const body = record(await response.json().catch(() => null));
  const top = record(body?.top);
  if (!body || !top || !Array.isArray(body.daily) || typeof body.from !== "string" || typeof body.to !== "string") throw new UsageError("response_invalid");
  return { from: body.from, to: body.to, daily: body.daily.flatMap((row) => (record(row) ? [record(row)!] : [])), top };
}

/** Pulls every configured product's usage. Each records its own outcome; one failing never stops the others. */
export async function runUsageSync(
  store: UsageSyncStore,
  options: { env?: Record<string, string | undefined>; fetcher?: typeof fetch; now?: Date; force?: boolean } = {},
): Promise<UsageSyncResult> {
  const env = options.env ?? process.env;
  const now = options.now ?? new Date();
  const configured = Object.entries(ACCOUNT_ENDPOINTS).flatMap(([slug, source]) => {
    const token = env[source.tokenEnv]?.trim();
    return token ? [{ slug, url: usageUrl(source.url), token }] : [];
  });
  if (configured.length === 0) return { outcome: "unconfigured", projects: {} };
  const lastRuns = await store.lastRuns();
  const due = configured.filter(({ slug }) => {
    const last = Date.parse(lastRuns[slug] ?? "");
    return options.force || !Number.isFinite(last) || now.getTime() - last >= USAGE_MIN_INTERVAL_MS;
  });
  if (due.length === 0) return { outcome: "idle", projects: {} };

  const projects: Record<string, string> = {};
  await Promise.all(
    due.map(async ({ slug, url, token }) => {
      try {
        const pull = await pullUsage(url, token, options.fetcher);
        try {
          await store.commit({ project: slug, ok: true, ...pull });
          projects[slug] = "ok";
        } catch {
          projects[slug] = "store_unavailable";
        }
      } catch (error) {
        const code: UsageErrorCode = error instanceof UsageError ? error.code : "source_unavailable";
        projects[slug] = code;
        await store.commit({ project: slug, ok: false, error: code }).catch(() => 0);
      }
    }),
  );
  const ok = Object.values(projects).filter((value) => value === "ok").length;
  return { outcome: ok === due.length ? "ok" : ok > 0 ? "partial" : "failed", projects };
}

export function usageStore(): UsageSyncStore {
  const db = () => createSecretClient().schema("business_os");
  return {
    async lastRuns() {
      const [projects, sources] = await Promise.all([db().from("projects").select("id, slug"), db().from("usage_sources").select("project_id, last_run_at")]);
      if (projects.error || sources.error) throw new Error("unavailable");
      const slugById = new Map((projects.data ?? []).map((row) => [String(row.id), String(row.slug)]));
      return Object.fromEntries((sources.data ?? []).flatMap((row) => {
        const slug = slugById.get(String(row.project_id));
        return slug ? [[slug, typeof row.last_run_at === "string" ? row.last_run_at : null]] : [];
      }));
    },
    async commit(payload) {
      const result = await db().rpc("usage_commit", { payload });
      if (result.error) throw new Error(result.error.message);
      return Number(result.data ?? 0);
    },
  };
}

export function syncUsage(options: { force?: boolean } = {}): Promise<UsageSyncResult> {
  return runUsageSync(usageStore(), options);
}
