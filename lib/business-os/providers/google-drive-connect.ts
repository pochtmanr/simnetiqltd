import "server-only";
import { NextResponse } from "next/server";
import { jsonError, mapRpcError } from "@/lib/business-os/auth/http";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { GOOGLE_DRIVE, GoogleDriveError, readGoogleConfig, refreshAccess, type GoogleConfig, type GoogleDriveCode } from "@/lib/business-os/providers/google-drive";
import { tokenKey, unseal } from "@/lib/business-os/providers/seal";

/** Cookie holding the consent `state` between the connect click and Google's redirect back. */
export const GOOGLE_STATE_COOKIE = "bos_google_state";
export const GOOGLE_STATE_PATH = "/api/business-os/providers/google";

/** Config and token key together, or the name of what is missing. */
export function googleReady(): { config: GoogleConfig; key: Buffer } | { missing: "google_unconfigured" | "token_key_missing" } {
  const config = readGoogleConfig();
  if (!config) return { missing: "google_unconfigured" };
  try {
    return { config, key: tokenKey() };
  } catch {
    return { missing: "token_key_missing" };
  }
}

/**
 * A fresh access token for the actor's organisation. `connected: false` when no
 * token is stored; `reconnect: true` when the stored one no longer works.
 */
export async function driveAccess(
  actorId: string,
  ready: { config: GoogleConfig; key: Buffer },
): Promise<{ accessToken: string } | { connected: false } | { reconnect: true } | NextResponse> {
  const read = await readFinanceRpc("provider_token_for", { actor_id: actorId, target_provider: GOOGLE_DRIVE });
  if ("error" in read) return mapRpcError(read.error) ?? jsonError("unavailable", 500);
  if (typeof read.data !== "string") return { connected: false };
  let refreshToken: string;
  try {
    refreshToken = unseal(read.data, GOOGLE_DRIVE, ready.key);
  } catch {
    // Sealed with another key: as good as revoked.
    return { reconnect: true };
  }
  try {
    return { accessToken: await refreshAccess(ready.config, refreshToken) };
  } catch (error) {
    if (error instanceof GoogleDriveError && error.code === "reconnect_required") return { reconnect: true };
    return driveErrorResponse(error);
  }
}

const STATUS: Record<GoogleDriveCode, number> = {
  reconnect_required: 409,
  rate_limited: 429,
  unavailable: 502,
  response_invalid: 502,
  drive_file_missing: 404,
  drive_forbidden: 403,
  drive_export_too_large: 413,
  document_too_large: 400,
};

export function driveErrorResponse(error: unknown): NextResponse {
  return error instanceof GoogleDriveError ? jsonError(error.code, STATUS[error.code]) : jsonError("unavailable", 502);
}
