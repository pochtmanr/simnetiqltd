import { NextRequest, NextResponse } from "next/server";
import { gateWrite, jsonError, publicOrigin } from "@/lib/business-os/auth/http";
import { createSecretClient } from "@/lib/business-os/db/client";
import { resetUrl } from "@/lib/business-os/team/tokens";
import { sendEmailTo } from "@/lib/smtp";

/**
 * Emails a reset link to a member. Always answers the same way, so the form cannot be
 * used to learn which addresses have access.
 */
export async function POST(request: NextRequest) {
  const blocked = gateWrite(request, "password_forgot");
  if (blocked) return blocked;
  let body: { email?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!email || email.length > 320) return jsonError("invalid_body", 400);
  try {
    const admin = createSecretClient();
    const member = await admin.schema("business_os").rpc("member_user_by_email", { lookup_email: email });
    if (!member.error && typeof member.data === "string") {
      const linked = await admin.auth.admin.generateLink({ type: "recovery", email });
      const hashed = linked.data?.properties?.hashed_token;
      if (!linked.error && hashed) {
        const url = resetUrl(publicOrigin(request), hashed);
        await sendEmailTo({
          to: email,
          subject: "Reset your Simnetiq Business OS password",
          text: `Someone asked to reset the password for this address on Simnetiq Business OS.\n\nSet a new password here (the link works once and expires within an hour):\n${url}\n\nIf this wasn't you, ignore this email; your password stays the same.`,
        });
      }
    }
  } catch (error) {
    console.error("[business-os] forgot password", error instanceof Error ? error.message : "failed");
  }
  return NextResponse.json({ status: "sent_if_member" });
}
