import { NextRequest } from "next/server";
import { gateWrite, jsonError, mapAuthError, mapRpcError } from "@/lib/business-os/auth/http";
import { passwordSignIn, passwordUserId } from "@/lib/business-os/auth/password-sign-in";
import { createSecretClient } from "@/lib/business-os/db/client";
import { requireBusinessOsConfig } from "@/lib/business-os/env";
import { hashInviteToken, isInviteToken, passwordProblem } from "@/lib/business-os/team/tokens";

/**
 * Uses an invite link. A new address gets an account with the chosen password; an
 * address that already has an account must give its current password. Then signs in.
 */
export async function POST(request: NextRequest) {
  const blocked = gateWrite(request, "invite_accept");
  if (blocked) return blocked;
  let body: { token?: unknown; email?: unknown; password?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  if (!isInviteToken(body.token)) return jsonError("invite_invalid", 410);
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) return jsonError("invalid_body", 400);
  if (typeof body.password !== "string") return jsonError("invalid_body", 400);
  const password = body.password;
  const tokenHash = hashInviteToken(body.token);

  try {
    const config = requireBusinessOsConfig();
    const admin = createSecretClient(config);
    const peek = await admin.schema("business_os").rpc("peek_invite", { invite_token_hash: tokenHash });
    if (peek.error || !Array.isArray(peek.data) || peek.data.length === 0) return jsonError("invite_invalid", 410);

    // An address that already has an account joins with its current password.
    let userId = await passwordUserId(config, email, password);
    if (!userId) {
      const problem = passwordProblem(password);
      if (problem) return jsonError(`password_${problem}`, 400);
      const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (created.error && /already|registered|exists/i.test(created.error.message)) return jsonError("existing_account", 401);
      userId = created.data.user?.id ?? null;
    }
    if (!userId) return jsonError("unavailable", 500);

    const accepted = await admin.schema("business_os").rpc("accept_invite", { invite_token_hash: tokenHash, member_id: userId });
    const failure = mapRpcError(accepted.error);
    if (failure) return failure;
    return await passwordSignIn(request, config, email, password);
  } catch (error) {
    return mapAuthError(error);
  }
}

