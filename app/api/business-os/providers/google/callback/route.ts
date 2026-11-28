import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { isSecureRequest } from "@/lib/business-os/auth/http";
import { loadIdentity } from "@/lib/business-os/auth/session";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { GOOGLE_DRIVE, exchangeCode } from "@/lib/business-os/providers/google-drive";
import { GOOGLE_STATE_COOKIE, GOOGLE_STATE_PATH, googleReady } from "@/lib/business-os/providers/google-drive-connect";
import { seal } from "@/lib/business-os/providers/seal";

export const dynamic = "force-dynamic";

function sameState(cookie: string | undefined, param: string | null): boolean {
  if (!cookie || !param) return false;
  const left = Buffer.from(cookie);
  const right = Buffer.from(param);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Google redirects here after consent. The state must match the cookie set when
 * the owner clicked Connect, and the signed-in user must still be the owner.
 * The refresh token is sealed before it is stored.
 */
export async function GET(request: NextRequest) {
  const back = (status: string) => {
    // A relative Location: behind the proxy `request.url` is the internal address, not the public host.
    const response = new NextResponse(null, { status: 303, headers: { Location: `/admin?section=documents&drive=${encodeURIComponent(status)}` } });
    response.cookies.set(GOOGLE_STATE_COOKIE, "", { path: GOOGLE_STATE_PATH, maxAge: 0, secure: isSecureRequest(request), httpOnly: true, sameSite: "lax" });
    return response;
  };
  const params = request.nextUrl.searchParams;
  if (!sameState(request.cookies.get(GOOGLE_STATE_COOKIE)?.value, params.get("state"))) return back("state_mismatch");
  const code = params.get("code");
  if (!code) return back(params.get("error") ? "declined" : "code_missing");

  const identity = await loadIdentity().catch(() => null);
  if (!identity || identity.kind !== "ready" || identity.profile.role !== "owner") return back("owner_required");
  const ready = googleReady();
  if ("missing" in ready) return back(ready.missing);

  let refreshToken: string;
  try {
    refreshToken = (await exchangeCode(ready.config, code)).refreshToken;
  } catch {
    return back("exchange_failed");
  }
  const saved = await readFinanceRpc("save_provider_token", {
    actor_id: identity.profile.userId,
    target_provider: GOOGLE_DRIVE,
    sealed_token: seal(refreshToken, GOOGLE_DRIVE, ready.key),
  });
  return back("error" in saved ? "save_failed" : "connected");
}
