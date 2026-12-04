import { NextRequest, NextResponse } from "next/server";
import { gateWrite, jsonError, mapAuthError } from "@/lib/business-os/auth/http";
import { passwordUserId } from "@/lib/business-os/auth/password-sign-in";
import { loadIdentity } from "@/lib/business-os/auth/session";
import { createSecretClient } from "@/lib/business-os/db/client";
import { requireBusinessOsConfig } from "@/lib/business-os/env";
import { passwordProblem } from "@/lib/business-os/team/tokens";

/** Changes the signed-in member's password after checking the current one. */
export async function POST(request: NextRequest) {
  const blocked = gateWrite(request, "password");
  if (blocked) return blocked;
  let body: { current?: unknown; next?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  if (typeof body.current !== "string" || !body.current) return jsonError("invalid_body", 400);
  const problem = passwordProblem(body.next);
  if (problem) return jsonError(`password_${problem}`, 400);
  try {
    const identity = await loadIdentity();
    if (identity.kind !== "ready") return jsonError("unauthenticated", 401);
    const config = requireBusinessOsConfig();
    const admin = createSecretClient(config);
    const user = await admin.auth.admin.getUserById(identity.profile.userId);
    const email = user.data.user?.email;
    if (user.error || !email) return jsonError("unavailable", 500);
    if ((await passwordUserId(config, email, body.current)) !== identity.profile.userId) return jsonError("invalid_credentials", 401);
    const updated = await admin.auth.admin.updateUserById(identity.profile.userId, { password: body.next as string });
    if (updated.error) return jsonError("unavailable", 500);
    return NextResponse.json({ status: "changed" });
  } catch (error) {
    return mapAuthError(error);
  }
}
