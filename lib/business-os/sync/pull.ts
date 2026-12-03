import { queryFor, type PullClaim } from "@/lib/business-os/sync/query";
import { signGet } from "@/lib/business-os/sync/sign";

/** What the tick knows about the request, kept on the run row. */
export type PullMeta = {
  paths: string[];
  /** Last request target sent, with a long cursor shortened. Signatures travel in headers, never here. */
  requestPath: string | null;
  httpStatus: number | null;
  durationMs: number;
  /** True when the request carried a page cursor. */
  cursorSent: boolean;
  /** True when a stored cursor was left out because the window moved. */
  cursorDropped: boolean;
  window: { from: string; to: string } | null;
};

export type PullOk = PullMeta & { kind: "ok"; body: unknown };
export type PullRetry = PullMeta & { kind: "retry"; retryAfterSeconds: number; detail: string };
export type PullOutage = PullMeta & {
  kind: "outage";
  code: string;
  retryAfterSeconds: number;
  /** Human-readable reason: HTTP status plus the source's own error code and message. */
  detail: string;
  /** "connection" when the whole source is affected (unreachable, key refused), else "dataset". */
  scope: "dataset" | "connection";
};
export type PullResync = PullMeta & { kind: "resync"; code: string; detail: string };
export type PullResult = PullOk | PullRetry | PullOutage | PullResync;

type FetchImpl = (url: string, init: { method: string; headers: Record<string, string>; redirect: "manual"; signal: AbortSignal }) => Promise<Response>;

const DEFAULT_ATTEMPTS = 3;
// A year of daily finance takes Doppler about 12 s. Three attempts must still fit inside the 90 s lease.
const DEFAULT_TIMEOUT_MS = 18_000;
const DEFAULT_INLINE_WAIT_MS = 2_000;

function retryAfterSeconds(header: string | null): number | null {
  if (!header || !/^[1-9][0-9]*$/.test(header.trim())) return null;
  return Number(header.trim());
}

function backoffSeconds(attempt: number): number {
  return Math.min(2 ** attempt, 60);
}

/** Longest wait the database accepts for a retry. */
export const MAX_RETRY_SECONDS = 86_400;

export function clampRetry(seconds: number): number {
  if (!Number.isFinite(seconds)) return 60;
  return Math.min(Math.max(Math.round(seconds), 1), MAX_RETRY_SECONDS);
}

/** Keeps the request readable on the run row: a long cursor is shortened. */
export function displayPath(urlPath: string): string {
  const shortened = urlPath.replace(/([?&]cursor=)([^&]{16})[^&]+/, "$1$2…");
  return shortened.length > 600 ? `${shortened.slice(0, 599)}…` : shortened;
}

/** Reads `{ error: { code, message } }` or `{ code, message }` from an error body, capped. */
async function sourceError(response: Response): Promise<string> {
  let text = "";
  try {
    text = (await response.text()).slice(0, 4000);
  } catch {
    return "";
  }
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const inner = (parsed.error && typeof parsed.error === "object" ? parsed.error : parsed) as Record<string, unknown>;
    const code = typeof inner.code === "string" ? inner.code : typeof parsed.error === "string" ? parsed.error : "";
    const message = typeof inner.message === "string" ? inner.message : "";
    return [code, message].filter(Boolean).join(": ").slice(0, 400);
  } catch {
    return text.replace(/\s+/g, " ").trim().slice(0, 200);
  }
}

function describe(status: number, source: string): string {
  return source ? `HTTP ${status} — ${source}` : `HTTP ${status}`;
}

function errorName(error: unknown): string {
  if (error instanceof Error) return error.name === "Error" ? error.message : `${error.name}: ${error.message}`;
  return String(error);
}

async function defaultSleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function pullSigned(
  input: {
    claim: PullClaim;
    baseUrl: string;
    keyId: string;
    secret: string;
  },
  options: {
    fetchImpl?: FetchImpl;
    now?: () => number;
    timeoutMs?: number;
    maxAttempts?: number;
    inlineWaitMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<PullResult> {
  if (!input.baseUrl.startsWith("https://") || input.baseUrl.includes("@")) {
    throw new Error("base_url_invalid");
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const maxAttempts = options.maxAttempts ?? DEFAULT_ATTEMPTS;
  const inlineWaitMs = options.inlineWaitMs ?? DEFAULT_INLINE_WAIT_MS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const paths: string[] = [];
  const query = queryFor(input.claim);
  const { path, pairs } = query;
  const started = options.now?.() ?? Date.now();
  let requestPath: string | null = null;
  let httpStatus: number | null = null;
  const meta = (): PullMeta => ({
    paths,
    requestPath,
    httpStatus,
    durationMs: Math.max(0, (options.now?.() ?? Date.now()) - started),
    cursorSent: query.cursorSent,
    cursorDropped: query.cursorDropped,
    window: query.window,
  });
  let lastFailure = "";

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const signed = signGet({
      secret: input.secret,
      keyId: input.keyId,
      path,
      query: pairs,
      now: options.now?.(),
    });
    paths.push(signed.urlPath);
    requestPath = displayPath(signed.urlPath);
    let response: Response;
    try {
      response = await fetchImpl(`${input.baseUrl}${signed.urlPath}`, {
        method: "GET",
        headers: signed.headers,
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      lastFailure = name === "TimeoutError" || name === "AbortError"
        ? `No answer within ${Math.round(timeoutMs / 1000)} s (attempt ${attempt} of ${maxAttempts})`
        : `Could not reach the source: ${errorName(error)}`;
      if (attempt < maxAttempts) {
        const waitMs = Math.min(200 * 2 ** (attempt - 1), inlineWaitMs);
        if (waitMs > 0) await sleep(waitMs);
        continue;
      }
      return { ...meta(), kind: "outage", code: "timeout", retryAfterSeconds: 60, detail: lastFailure, scope: "connection" };
    }
    httpStatus = response.status;
    if (response.status >= 300 && response.status < 400) {
      return {
        ...meta(),
        kind: "outage",
        code: "redirect_rejected",
        retryAfterSeconds: 60,
        detail: `HTTP ${response.status} redirect to ${response.headers.get("location") ?? "(no location)"} refused`,
        scope: "connection",
      };
    }
    if (response.status === 200) {
      try {
        const body = await response.json();
        return { ...meta(), kind: "ok", body };
      } catch (error) {
        lastFailure = `HTTP 200 but the body is not JSON: ${errorName(error)}`;
        if (attempt < maxAttempts) continue;
        return { ...meta(), kind: "outage", code: "bad_response", retryAfterSeconds: 300, detail: lastFailure, scope: "dataset" };
      }
    }
    if (response.status === 410) {
      return { ...meta(), kind: "resync", code: "cursor_expired", detail: describe(410, await sourceError(response)) };
    }
    if (response.status === 429 || response.status === 503) {
      const headerWait = retryAfterSeconds(response.headers.get("retry-after"));
      const wait = clampRetry(headerWait ?? backoffSeconds(attempt));
      const inline = headerWait === null || wait * 1000 <= inlineWaitMs;
      if (attempt < maxAttempts && inline) {
        await sleep(Math.min(wait, Math.max(inlineWaitMs / 1000, 0)) * 1000);
        continue;
      }
      const detail = describe(response.status, await sourceError(response));
      if (response.status === 429) return { ...meta(), kind: "retry", retryAfterSeconds: wait, detail };
      return { ...meta(), kind: "outage", code: "source_unavailable", retryAfterSeconds: wait, detail, scope: "connection" };
    }
    const detail = describe(response.status, await sourceError(response));
    if (response.status === 401 || response.status === 403) {
      return { ...meta(), kind: "outage", code: "source_auth", retryAfterSeconds: 3600, detail, scope: "connection" };
    }
    if (response.status >= 400 && response.status < 500) {
      // A source refuses a cursor that no longer fits (expired, other window) with a 4xx.
      // Dropping it and starting the pass again is the only way forward.
      if (query.cursorSent) return { ...meta(), kind: "resync", code: "cursor_rejected", detail };
      return { ...meta(), kind: "outage", code: "source_rejected", retryAfterSeconds: 900, detail, scope: "dataset" };
    }
    return { ...meta(), kind: "outage", code: "source_error", retryAfterSeconds: 120, detail, scope: "dataset" };
  }
  return { ...meta(), kind: "outage", code: "timeout", retryAfterSeconds: 60, detail: lastFailure || "No answer", scope: "connection" };
}
