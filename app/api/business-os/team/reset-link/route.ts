import { NextRequest, NextResponse } from "next/server";
import { assertOwner, assertStepUp } from "@/lib/business-os/auth/authorize";
import { gateWrite, jsonError, mapAuthError, mapRpcError, publicOrigin } from "@/lib/business-os/auth/http";
import { loadIdentity } from "@/lib/business-os/auth/session";
import { createSecretClient } from "@/lib/business-os/db/client";
import { resetUrl } from "@/lib/business-os/team/tokens";

/** A one-time password reset link for a member, for the owner to pass on by hand. */
export async function POST(request: NextRequest) {
  const blocked = gateWrite(request, "team");
  if (blocked) return blocked;
  let body: { membershipId?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  if (typeof body.membershipId !== "string") return jsonError("invalid_body", 400);
  try {
    const identity = await loadIdentity();
    if (identity.kind !== "ready") return jsonError("unauthenticated", 401);
    assertOwner(identity.profile.role);
    assertStepUp(identity.profile.assurance);
    const admin = createSecretClient();
    const found = await admin.schema("business_os").rpc("member_email_for_owner", {
      actor_id: identity.profile.userId,
      membership_id: body.membershipId,
    });
    const failure = mapRpcError(found.error);
    if (failure) return failure;
    if (typeof found.data !== "string") return jsonError("forbidden", 403);
    const linked = await admin.auth.admin.generateLink({ type: "recovery", email: found.data });
    const hashed = linked.data?.properties?.hashed_token;
    if (linked.error || !hashed) return jsonError("unavailable", 500);
    return NextResponse.json({ url: resetUrl(publicOrigin(request), hashed) });
  } catch (error) {
    return mapAuthError(error);
  }
}
