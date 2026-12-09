import { pemFromEnv, signRs256 } from "@/lib/business-os/providers/jwt";
import type { WebErrorCode, WebProvider } from "@/lib/business-os/web/types";

const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const SCOPES = "https://www.googleapis.com/auth/analytics.readonly https://www.googleapis.com/auth/webmasters.readonly";
const TIMEOUT_MS = 15_000;

export type GoogleSaConfig = { clientEmail: string; privateKey: string };

/** The one service account that reads GA4 and Search Console for every site. */
export function readGoogleSaConfig(env: NodeJS.ProcessEnv | Record<string, string | undefined> = process.env): GoogleSaConfig | null {
  const clientEmail = env.GOOGLE_SA_CLIENT_EMAIL?.trim();
  const privateKey = env.GOOGLE_SA_PRIVATE_KEY?.trim();
  if (!clientEmail || !privateKey) return null;
  return { clientEmail, privateKey: pemFromEnv(privateKey) };
}

export class GoogleApiError extends Error {
  constructor(public code: WebErrorCode, public status?: number) {
    super(code);
  }
}

function serviceDisabled(json: unknown): boolean {
  const error = (json as { error?: { message?: unknown; details?: unknown } } | null)?.error;
  if (!error || typeof error !== "object") return false;
  const details = Array.isArray(error.details) ? error.details : [];
  if (details.some((item) => (item as { reason?: unknown } | null)?.reason === "SERVICE_DISABLED")) return true;
  return typeof error.message === "string" && /has not been used|disabled/i.test(error.message);
}

/** Maps a failed Google response to the code the Sources tab explains. "token" is the OAuth token endpoint. */
export function classifyGoogleError(provider: WebProvider | "token", status: number, json: unknown): WebErrorCode {
  if (status === 429) return "rate_limited";
  if (status >= 500) return "google_unavailable";
  if (provider === "token") return status === 400 || status === 401 ? "google_key_invalid" : "google_unavailable";
  if (status === 401) return "google_key_invalid";
  if (status === 403) return serviceDisabled(json) ? `${provider}_api_disabled` : `${provider}_no_access`;
  if (provider === "ga4" && status === 404) return "ga4_property_missing";
  if (provider === "ga4" && status === 400) return "ga4_bad_request";
  if (provider === "gsc" && status === 404) return "gsc_no_access";
  return "response_invalid";
}

/** One Google call: network failures and timeouts become google_unavailable, error statuses are classified. */
export async function googleJson(provider: WebProvider | "token", url: string, init: RequestInit, fetcher: typeof fetch = fetch): Promise<unknown> {
  let response: Response;
  try {
    response = await fetcher(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch {
    throw new GoogleApiError("google_unavailable");
  }
  if (!response.ok) {
    let json: unknown = null;
    try {
      json = await response.json();
    } catch {
      // Not JSON; the status alone decides.
    }
    throw new GoogleApiError(classifyGoogleError(provider, response.status, json), response.status);
  }
  try {
    return await response.json();
  } catch {
    throw new GoogleApiError("response_invalid", response.status);
  }
}

/** A one-hour access token for both read-only scopes (JWT bearer grant). */
export async function googleAccessToken(config: GoogleSaConfig, fetcher: typeof fetch = fetch, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string> {
  let assertion: string;
  try {
    assertion = signRs256(
      { iss: config.clientEmail, scope: SCOPES, aud: TOKEN_ENDPOINT, iat: nowSeconds, exp: nowSeconds + 3600 },
      config.privateKey,
    );
  } catch {
    throw new GoogleApiError("google_key_invalid");
  }
  const json = await googleJson(
    "token",
    TOKEN_ENDPOINT,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    },
    fetcher,
  );
  const token = (json as { access_token?: unknown } | null)?.access_token;
  if (typeof token !== "string" || !token) throw new GoogleApiError("response_invalid");
  return token;
}
