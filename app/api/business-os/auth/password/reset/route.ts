import { NextRequest, NextResponse } from "next/server";
import { gateWrite, jsonError, mapAuthError } from "@/lib/business-os/auth/http";
import { createPublishableClient, createSecretClient } from "@/lib/business-os/db/client";
import { requireBusinessOsConfig } from "@/lib/business-os/env";
import { passwordProblem } from "@/lib/business-os/team/tokens";

/** Sets a new password from a one-time reset link. The person then signs in as usual. */
export async function POST(request: NextRequest) {
  const blocked = gateWrite(request, "password");
  if (blocked) return blocked;
  let body: { token?: unknown; password?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  if (typeof body.token !== "string" || !body.token || body.token.length > 200) return jsonError("invalid_body", 400);
  const problem = passwordProblem(body.password);
  if (problem) return jsonError(`password_${problem}`, 400);
  try {
    const config = requireBusinessOsConfig();
    const verified = await createPublishableClient(config).auth.verifyOtp({ token_hash: body.token, type: "recovery" });
    const userId = verified.data.user?.id;
    if (verified.error || !userId) return jsonError("link_invalid", 410);
    const updated = await createSecretClient(config).auth.admin.updateUserById(userId, { password: body.password as string });
    if (updated.error) return jsonError("unavailable", 500);
    return NextResponse.json({ status: "changed" });
  } catch (error) {
    return mapAuthError(error);
  }
}
