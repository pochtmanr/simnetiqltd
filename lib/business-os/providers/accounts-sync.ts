import "server-only";
import { createSecretClient } from "@/lib/business-os/db/client";
import { ACCOUNT_ENDPOINTS, type AccountsCommitPayload, type AccountsErrorCode } from "@/lib/business-os/accounts/types";

/** A product is asked at most this often unless forced ("Sync now"): a little under an hour, so the 30-minute tick lands on every second run. */
export const ACCOUNTS_MIN_INTERVAL_MS = 50 * 60 * 1000;
/** Stops a product that keeps returning a cursor from looping forever: 400 pages of 500 accounts. */
const MAX_PAGES = 400;

export type AccountsSyncStore = {
  /** project slug → when it was last asked. */
  lastRuns(): Promise<Record<string, string | null>>;
  commit(payload: AccountsCommitPayload): Promise<number>;
};

export type AccountsSyncResult = {
  outcome: "ok" | "partial" | "failed" | "unconfigured" | "idle";
  projects: Record<string, string>;
};

class AccountsError extends Error {
  constructor(readonly code: AccountsErrorCode) {
    super(code);
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

async function ask(url: string, token: string, fetcher: typeof fetch): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetcher(url, { headers: { authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new AccountsError("source_unavailable");
  }
  if (response.status === 401 || response.status === 403) throw new AccountsError("unauthorized");
  if (!response.ok) throw new AccountsError("source_unavailable");
  const body = record(await response.json().catch(() => null));
  if (!body) throw new AccountsError("response_invalid");
  return body;
}

/** The summary and every account page of one product. */
export async function pullAccounts(url: string, token: string, fetcher: typeof fetch = fetch): Promise<Pick<AccountsCommitPayload, "summary" | "registration" | "rows">> {
  const head = await ask(`${url}?view=summary`, token, fetcher);
  const summary = record(head.summary);
  if (!summary) throw new AccountsError("response_invalid");
  const rows: Record<string, unknown>[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const body = await ask(`${url}?view=list${after ? `&after=${encodeURIComponent(after)}` : ""}`, token, fetcher);
    if (!Array.isArray(body.rows)) throw new AccountsError("response_invalid");
    for (const row of body.rows) {
      const item = record(row);
      if (item) rows.push(item);
    }
    after = typeof body.next === "string" && body.next ? body.next : null;
    if (!after) return { summary, registration: record(head.registration) ?? undefined, rows };
  }
  throw new AccountsError("response_invalid");
}

/** Pulls every configured product's accounts. Each records its own outcome; one failing never stops the others. */
export async function runAccountsSync(
  store: AccountsSyncStore,
  options: { env?: Record<string, string | undefined>; fetcher?: typeof fetch; now?: Date; force?: boolean } = {},
): Promise<AccountsSyncResult> {
  const env = options.env ?? process.env;
  const now = options.now ?? new Date();
  const configured = Object.entries(ACCOUNT_ENDPOINTS).flatMap(([slug, source]) => {
    const token = env[source.tokenEnv]?.trim();
    return token ? [{ slug, url: source.url, token }] : [];
  });
  if (configured.length === 0) return { outcome: "unconfigured", projects: {} };
  const lastRuns = await store.lastRuns();
  const due = configured.filter(({ slug }) => {
    const last = Date.parse(lastRuns[slug] ?? "");
    return options.force || !Number.isFinite(last) || now.getTime() - last >= ACCOUNTS_MIN_INTERVAL_MS;
  });
  if (due.length === 0) return { outcome: "idle", projects: {} };

  const projects: Record<string, string> = {};
  await Promise.all(
    due.map(async ({ slug, url, token }) => {
      try {
        const pull = await pullAccounts(url, token, options.fetcher);
        try {
          await store.commit({ project: slug, ok: true, ...pull });
          projects[slug] = "ok";
        } catch {
          projects[slug] = "store_unavailable";
        }
      } catch (error) {
        const code: AccountsErrorCode = error instanceof AccountsError ? error.code : "source_unavailable";
        projects[slug] = code;
        await store.commit({ project: slug, ok: false, error: code }).catch(() => 0);
      }
    }),
  );
  const ok = Object.values(projects).filter((value) => value === "ok").length;
  return { outcome: ok === due.length ? "ok" : ok > 0 ? "partial" : "failed", projects };
}

export function accountsStore(): AccountsSyncStore {
  const db = () => createSecretClient().schema("business_os");
  return {
    async lastRuns() {
      const [projects, sources] = await Promise.all([db().from("projects").select("id, slug"), db().from("account_sources").select("project_id, last_run_at")]);
      if (projects.error || sources.error) throw new Error("unavailable");
      const slugById = new Map((projects.data ?? []).map((row) => [String(row.id), String(row.slug)]));
      return Object.fromEntries((sources.data ?? []).flatMap((row) => {
        const slug = slugById.get(String(row.project_id));
        return slug ? [[slug, typeof row.last_run_at === "string" ? row.last_run_at : null]] : [];
      }));
    },
    async commit(payload) {
      const result = await db().rpc("accounts_commit", { payload });
      if (result.error) throw new Error(result.error.message);
      return Number(result.data ?? 0);
    },
  };
}

export function syncAccounts(options: { force?: boolean } = {}): Promise<AccountsSyncResult> {
  return runAccountsSync(accountsStore(), options);
}
