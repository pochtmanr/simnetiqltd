import { createHash, randomBytes } from "node:crypto";

/** Invite links last a week. */
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MIN_PASSWORD_LENGTH = 10;

export type InviteRole = "admin" | "read_only";

export function isInviteRole(value: unknown): value is InviteRole {
  return value === "admin" || value === "read_only";
}

/** 32 random bytes, URL-safe. Shown once; only its hash is stored. */
export function newInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Rejects anything that newInviteToken could not have made before it reaches the database. */
export function isInviteToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export function inviteUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/join/${token}`;
}

/** Our own reset page, fed the hashed token from auth.admin.generateLink. */
export function resetUrl(origin: string, hashedToken: string): string {
  return `${origin.replace(/\/+$/, "")}/reset-password?token=${encodeURIComponent(hashedToken)}`;
}

export function passwordProblem(password: unknown): "too_short" | "too_long" | null {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) return "too_short";
  if (password.length > 128) return "too_long";
  return null;
}
