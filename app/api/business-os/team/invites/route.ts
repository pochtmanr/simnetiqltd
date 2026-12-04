import { NextRequest, NextResponse } from "next/server";
import { assertOwner, assertStepUp } from "@/lib/business-os/auth/authorize";
import { gateWrite, jsonError, mapAuthError, mapRpcError, publicOrigin } from "@/lib/business-os/auth/http";
import { loadIdentity } from "@/lib/business-os/auth/session";
import { createSecretClient } from "@/lib/business-os/db/client";
import { hashInviteToken, INVITE_TTL_MS, inviteUrl, isInviteRole, newInviteToken } from "@/lib/business-os/team/tokens";

/** Creates a single-use invite link. The link is returned once and never stored. */
export async function POST(request: NextRequest) {
  const blocked = gateWrite(request, "team");
  if (blocked) return blocked;
  let body: { role?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  if (!isInviteRole(body.role)) return jsonError("invalid_body", 400);
  try {
    const identity = await loadIdentity();
    if (identity.kind !== "ready") return jsonError("unauthenticated", 401);
    assertOwner(identity.profile.role);
    assertStepUp(identity.profile.assurance);
    const token = newInviteToken();
    const expiresAt = new Date(Date.now() + INVITE_TTL_MS).toISOString();
    const created = await createSecretClient().schema("business_os").rpc("create_invite", {
      actor_id: identity.profile.userId,
      invite_role: body.role,
      invite_token_hash: hashInviteToken(token),
      invite_expires_at: expiresAt,
    });
    const failure = mapRpcError(created.error);
    if (failure) return failure;
    return NextResponse.json({ id: created.data, url: inviteUrl(publicOrigin(request), token), role: body.role, expiresAt });
  } catch (error) {
    return mapAuthError(error);
  }
}
