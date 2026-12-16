import "server-only";
import { createSecretClient } from "@/lib/business-os/db/client";
import { ACCOUNT_ENDPOINTS } from "@/lib/business-os/accounts/types";
import type { RequestsCommitPayload, RequestsErrorCode } from "@/lib/business-os/requests/types";

/** A product is asked at most this often unless forced: a little under an hour, so the 30-minute tick lands on every second run. */
export const REQUESTS_MIN_INTERVAL_MS = 50 * 60 * 1000;
/** Stops a product that keeps returning a cursor from looping forever: 50 pages of 200 inbox rows. */
const MAX_INBOX_PAGES = 50;

export type RequestsSyncState = { lastRunAt: string | null; inboxCursor: string | null };

export type RequestsSyncStore = {
  /** project slug → last run and inbox cursor. */
  state(): Promise<Record<string, RequestsSyncState>>;
  commit(payload: RequestsCommitPayload): Promise<number>;
};

export type RequestsSyncResult = {
  outcome: "ok" | "partial" | "failed" | "unconfigured" | "idle";
  projects: Record<string, string>;
};

class RequestsError extends Error {
  constructor(readonly code: RequestsErrorCode) {
    super(code);
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** The content-gaps and inbox endpoints sit next to the accounts endpoint and take the same bearer token. */
export const requestsUrls = (accountsUrl: string) => ({
  gaps: accountsUrl.replace(/\/accounts$/, "/content-gaps"),
  inbox: accountsUrl.replace(/\/accounts$/, "/inbox"),
});

async function ask(url: string, token: string, fetcher: typeof fetch): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetcher(url, { headers: { authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new RequestsError("source_unavailable");
  }
  if (response.status === 401 || response.status === 403) throw new RequestsError("unauthorized");
  if (!response.ok) throw new RequestsError("source_unavailable");
  const body = record(await response.json().catch(() => null));
  if (!body) throw new RequestsError("response_invalid");
  return body;
}

/**
 * The gaps with their demand, plus a "demand" gap for every target visitors
 * asked for that the scan does not list (a mistyped URL, a topic nobody links).
 */
function mergeGaps(body: Record<string, unknown>): Record<string, unknown>[] {
  if (!Array.isArray(body.gaps) || !Array.isArray(body.demand)) throw new RequestsError("response_invalid");
  const gaps = body.gaps.flatMap((gap) => (record(gap) ? [record(gap)!] : []));
  const known = new Set(gaps.map((gap) => gap.target));
  const extra = new Map<string, Record<string, number>>();
  for (const item of body.demand) {
    const row = record(item);
    if (!row || typeof row.target !== "string" || typeof row.kind !== "string" || typeof row.events !== "number" || known.has(row.target)) continue;
    const demand = extra.get(row.target) ?? {};
    demand[row.kind] = (demand[row.kind] ?? 0) + row.events;
    extra.set(row.target, demand);
  }
  return [...gaps, ...[...extra].map(([target, demand]) => ({ type: "demand", target, locale: null, referencedBy: [], refCount: 0, demand }))];
}

/** One product's gaps, inbox totals and the inbox rows after `cursor`. */
export async function pullRequests(
  accountsUrl: string,
  token: string,
  cursor: string | null,
  fetcher: typeof fetch = fetch,
): Promise<Pick<RequestsCommitPayload, "gaps" | "counts" | "inbox">> {
  const urls = requestsUrls(accountsUrl);
  const gaps = mergeGaps(await ask(urls.gaps, token, fetcher));
  const inbox: Record<string, unknown>[] = [];
  let after = cursor;
  for (let page = 0; page < MAX_INBOX_PAGES; page += 1) {
    const body = await ask(`${urls.inbox}${after ? `?after=${encodeURIComponent(after)}` : ""}`, token, fetcher);
    const counts = record(body.counts);
    if (!Array.isArray(body.rows) || !counts) throw new RequestsError("response_invalid");
    for (const row of body.rows) if (record(row)) inbox.push(record(row)!);
    after = typeof body.next === "string" && body.next ? body.next : null;
    if (!after) return { gaps, counts, inbox };
  }
  throw new RequestsError("response_invalid");
}

/** Pulls every configured product's requests. Each records its own outcome; one failing never stops the others. */
export async function runRequestsSync(
  store: RequestsSyncStore,
  options: { env?: Record<string, string | undefined>; fetcher?: typeof fetch; now?: Date; force?: boolean } = {},
): Promise<RequestsSyncResult> {
  const env = options.env ?? process.env;
  const now = options.now ?? new Date();
  const configured = Object.entries(ACCOUNT_ENDPOINTS).flatMap(([slug, source]) => {
    const token = env[source.tokenEnv]?.trim();
    return token ? [{ slug, url: source.url, token }] : [];
  });
  if (configured.length === 0) return { outcome: "unconfigured", projects: {} };
  const state = await store.state();
  const due = configured.filter(({ slug }) => {
    const last = Date.parse(state[slug]?.lastRunAt ?? "");
    return options.force || !Number.isFinite(last) || now.getTime() - last >= REQUESTS_MIN_INTERVAL_MS;
  });
  if (due.length === 0) return { outcome: "idle", projects: {} };

  const projects: Record<string, string> = {};
  await Promise.all(
    due.map(async ({ slug, url, token }) => {
      try {
        const pull = await pullRequests(url, token, state[slug]?.inboxCursor ?? null, options.fetcher);
        try {
          await store.commit({ project: slug, ok: true, ...pull });
          projects[slug] = "ok";
        } catch {
          projects[slug] = "store_unavailable";
        }
      } catch (error) {
        const code: RequestsErrorCode = error instanceof RequestsError ? error.code : "source_unavailable";
        projects[slug] = code;
        await store.commit({ project: slug, ok: false, error: code }).catch(() => 0);
      }
    }),
  );
  const ok = Object.values(projects).filter((value) => value === "ok").length;
  return { outcome: ok === due.length ? "ok" : ok > 0 ? "partial" : "failed", projects };
}

export function requestsStore(): RequestsSyncStore {
  const db = () => createSecretClient().schema("business_os");
  return {
    async state() {
      const [projects, sources] = await Promise.all([db().from("projects").select("id, slug"), db().from("request_sources").select("project_id, last_run_at, inbox_cursor")]);
      if (projects.error || sources.error) throw new Error("unavailable");
      const slugById = new Map((projects.data ?? []).map((row) => [String(row.id), String(row.slug)]));
      return Object.fromEntries((sources.data ?? []).flatMap((row) => {
        const slug = slugById.get(String(row.project_id));
        const text = (value: unknown) => (typeof value === "string" ? value : null);
        return slug ? [[slug, { lastRunAt: text(row.last_run_at), inboxCursor: text(row.inbox_cursor) }]] : [];
      }));
    },
    async commit(payload) {
      const result = await db().rpc("requests_commit", { payload });
      if (result.error) throw new Error(result.error.message);
      return Number(result.data ?? 0);
    },
  };
}

export function syncRequests(options: { force?: boolean } = {}): Promise<RequestsSyncResult> {
  return runRequestsSync(requestsStore(), options);
}
