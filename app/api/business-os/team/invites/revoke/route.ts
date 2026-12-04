import { NextRequest, NextResponse } from "next/server";
import { assertOwner, assertStepUp } from "@/lib/business-os/auth/authorize";
import { gateWrite, jsonError, mapAuthError, mapRpcError } from "@/lib/business-os/auth/http";
import { loadIdentity } from "@/lib/business-os/auth/session";
import { createSecretClient } from "@/lib/business-os/db/client";

export async function POST(request: NextRequest) {
  const blocked = gateWrite(request, "team");
  if (blocked) return blocked;
  let body: { inviteId?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  if (typeof body.inviteId !== "string") return jsonError("invalid_body", 400);
  try {
    const identity = await loadIdentity();
    if (identity.kind !== "ready") return jsonError("unauthenticated", 401);
    assertOwner(identity.profile.role);
    assertStepUp(identity.profile.assurance);
    const revoked = await createSecretClient().schema("business_os").rpc("revoke_invite", {
      actor_id: identity.profile.userId,
      invite_id: body.inviteId,
    });
    const failure = mapRpcError(revoked.error);
    if (failure) return failure;
    return NextResponse.json({ status: "revoked" });
  } catch (error) {
    return mapAuthError(error);
  }
}
