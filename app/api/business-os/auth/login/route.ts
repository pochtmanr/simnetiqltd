import { NextRequest } from "next/server";
import { gateWrite, jsonError, mapAuthError } from "@/lib/business-os/auth/http";
import { passwordSignIn } from "@/lib/business-os/auth/password-sign-in";
import { requireBusinessOsConfig } from "@/lib/business-os/env";

export async function POST(request: NextRequest) {
  const blocked = gateWrite(request, "login");
  if (blocked) return blocked;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  const email = typeof (body as { email?: unknown }).email === "string" ? (body as { email: string }).email.trim() : "";
  const password = typeof (body as { password?: unknown }).password === "string" ? (body as { password: string }).password : "";
  if (!email || !password) return jsonError("invalid_body", 400);

  try {
    return await passwordSignIn(request, requireBusinessOsConfig(), email, password);
  } catch (error) {
    return mapAuthError(error);
  }
}
