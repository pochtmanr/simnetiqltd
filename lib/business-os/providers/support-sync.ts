import "server-only";
import { createSecretClient } from "@/lib/business-os/db/client";
import { ACCOUNT_ENDPOINTS } from "@/lib/business-os/accounts/types";
import { parseIncomingTicket, type SupportCommitPayload, type SupportErrorCode, type SupportIncoming } from "@/lib/business-os/support/types";

/** A product is asked at most this often unless forced: a little under five minutes, so the 5-minute tick lands every time. */
export const SUPPORT_MIN_INTERVAL_MS = 4 * 60 * 1000;
const PAGE_SIZE = 200;
/** Stops a product that keeps returning a cursor from looping forever: 25 pages of 200 tickets. */
const MAX_PAGES = 25;

export type SupportSyncState = { lastRunAt: string | null; cursor: string | null };

export type SupportSyncStore = {
  /** project slug → last run and cursor. */
  state(): Promise<Record<string, SupportSyncState>>;
  /** Returns the number of tickets added. */
  commit(payload: SupportCommitPayload): Promise<number>;
};

export type SupportSyncResult = {
  outcome: "ok" | "partial" | "failed" | "unconfigured" | "idle";
  projects: Record<string, string>;
  /** Tickets stored for the first time. */
  added: number;
  /** Rows the product sent that could not be a ticket. */
  skipped: number;
};

class SupportError extends Error {
  constructor(readonly code: SupportErrorCode) {
    super(code);
  }
}

/** The support endpoint sits next to the accounts endpoint and takes the same bearer token. */
export const supportUrl = (accountsUrl: string) => accountsUrl.replace(/\/accounts$/, "/support");

/** One product's tickets created after `cursor`, oldest first. Malformed rows are skipped and counted. */
export async function pullSupport(accountsUrl: string, token: string, cursor: string | null, fetcher: typeof fetch = fetch): Promise<{ tickets: SupportIncoming[]; skipped: number }> {
  const tickets: SupportIncoming[] = [];
  let skipped = 0;
  let after = cursor;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = new URLSearchParams({ ...(after ? { after } : {}), limit: String(PAGE_SIZE) });
    let response: Response;
    try {
      response = await fetcher(`${supportUrl(accountsUrl)}?${query}`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
    } catch {
      throw new SupportError("source_unavailable");
    }
    if (response.status === 401 || response.status === 403) throw new SupportError("unauthorized");
    if (!response.ok) throw new SupportError("source_unavailable");
    const body = (await response.json().catch(() => null)) as { tickets?: unknown; next?: unknown } | null;
    if (!body || typeof body !== "object" || !Array.isArray(body.tickets)) throw new SupportError("response_invalid");
    for (const row of body.tickets) {
      const ticket = parseIncomingTicket(row);
      if (ticket) tickets.push(ticket);
      else skipped += 1;
    }
    after = typeof body.next === "string" && body.next ? body.next : null;
    if (!after) return { tickets, skipped };
  }
  throw new SupportError("response_invalid");
}

/** Pulls every configured product's new tickets. Each records its own outcome; one failing never stops the others. */
export async function runSupportSync(
  store: SupportSyncStore,
  options: { env?: Record<string, string | undefined>; fetcher?: typeof fetch; now?: Date; force?: boolean } = {},
): Promise<SupportSyncResult> {
  const env = options.env ?? process.env;
  const now = options.now ?? new Date();
  const configured = Object.entries(ACCOUNT_ENDPOINTS).flatMap(([slug, source]) => {
    const token = env[source.tokenEnv]?.trim();
    return token ? [{ slug, url: source.url, token }] : [];
  });
  if (configured.length === 0) return { outcome: "unconfigured", projects: {}, added: 0, skipped: 0 };
  const state = await store.state();
  const due = configured.filter(({ slug }) => {
    const last = Date.parse(state[slug]?.lastRunAt ?? "");
    return options.force || !Number.isFinite(last) || now.getTime() - last >= SUPPORT_MIN_INTERVAL_MS;
  });
  if (due.length === 0) return { outcome: "idle", projects: {}, added: 0, skipped: 0 };

  const projects: Record<string, string> = {};
  let added = 0;
  let skipped = 0;
  await Promise.all(
    due.map(async ({ slug, url, token }) => {
      try {
        const pull = await pullSupport(url, token, state[slug]?.cursor ?? null, options.fetcher);
        skipped += pull.skipped;
        try {
          added += await store.commit({ project: slug, ok: true, tickets: pull.tickets });
          projects[slug] = "ok";
        } catch {
          projects[slug] = "store_unavailable";
        }
      } catch (error) {
        const code: SupportErrorCode = error instanceof SupportError ? error.code : "source_unavailable";
        projects[slug] = code;
        await store.commit({ project: slug, ok: false, error: code }).catch(() => 0);
      }
    }),
  );
  const ok = Object.values(projects).filter((value) => value === "ok").length;
  return { outcome: ok === due.length ? "ok" : ok > 0 ? "partial" : "failed", projects, added, skipped };
}

export function supportStore(): SupportSyncStore {
  const db = () => createSecretClient().schema("business_os");
  return {
    async state() {
      const [projects, sources] = await Promise.all([db().from("projects").select("id, slug"), db().from("support_sources").select("project_id, last_run_at, cursor")]);
      if (projects.error || sources.error) throw new Error("unavailable");
      const slugById = new Map((projects.data ?? []).map((row) => [String(row.id), String(row.slug)]));
      return Object.fromEntries((sources.data ?? []).flatMap((row) => {
        const slug = slugById.get(String(row.project_id));
        const text = (value: unknown) => (typeof value === "string" ? value : null);
        return slug ? [[slug, { lastRunAt: text(row.last_run_at), cursor: text(row.cursor) }]] : [];
      }));
    },
    async commit(payload) {
      const result = await db().rpc("support_commit", { payload });
      if (result.error) throw new Error(result.error.message);
      return Number(result.data ?? 0);
    },
  };
}

export function syncSupport(options: { force?: boolean } = {}): Promise<SupportSyncResult> {
  return runSupportSync(supportStore(), options);
}
