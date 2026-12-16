import "server-only";
import { randomBytes } from "node:crypto";
import { ACCOUNT_ENDPOINTS } from "@/lib/business-os/accounts/types";
import { signPost } from "@/lib/business-os/sync/sign-post";

/**
 * Account actions Business OS takes in a product: grant a plan, reset the free
 * quota, delete the account. Each call is an HMAC-signed POST to the product's
 * `/api/business-os/actions` (physics verifies it with BOS_ACTION_KEYS) with a
 * fresh idempotency key; the product logs it, the route here audits it.
 */

export type AccountAction =
  | { action: "grant_plan"; plan: "starter" | "pro"; until: string }
  | { action: "reset_free_quota" }
  | { action: "delete_account"; confirmEmail: string };

export type AccountActionError =
  | "unconfigured"
  | "unauthorized"
  | "product_unconfigured"
  | "account_missing"
  | "paid_plan_active"
  | "confirm_mismatch"
  | "conflict"
  | "source_unavailable";

export type AccountActionResult = { result: Record<string, unknown> } | { error: AccountActionError; status: number };

/** Where each product's action key lives. The base URL is the product's accounts endpoint origin. */
export const ACCOUNT_ACTION_KEYS: Record<string, { keyIdEnv: string; secretEnv: string }> = {
  physics: { keyIdEnv: "ACTIONS_PHYSICS_KEY_ID", secretEnv: "ACTIONS_PHYSICS_SECRET" },
};

const ACTION_PATH = "/api/business-os/actions";
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The request body → an action, or null. `until` must be a real day, today (UTC) to a year ahead. */
export function parseAccountAction(body: Record<string, unknown>, now = new Date()): AccountAction | null {
  if (body.action === "reset_free_quota") return { action: "reset_free_quota" };
  if (body.action === "delete_account") {
    return typeof body.confirmEmail === "string" && body.confirmEmail.trim() && body.confirmEmail.length <= 320
      ? { action: "delete_account", confirmEmail: body.confirmEmail.trim() }
      : null;
  }
  if (body.action !== "grant_plan" || (body.plan !== "starter" && body.plan !== "pro")) return null;
  const until = body.until;
  if (typeof until !== "string" || !DATE.test(until)) return null;
  const day = new Date(`${until}T00:00:00.000Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== until) return null;
  const today = now.toISOString().slice(0, 10);
  const limit = new Date(now);
  limit.setUTCFullYear(limit.getUTCFullYear() + 1);
  if (until < today || day.getTime() > limit.getTime()) return null;
  return { action: "grant_plan", plan: body.plan, until };
}

/** What the audit row says about the action: no email, ever. */
export function auditReason(input: AccountAction, outcome: string): string {
  return input.action === "grant_plan" ? `${input.plan} until ${input.until}: ${outcome}` : outcome;
}

export async function runAccountAction(
  project: string,
  accountId: string,
  input: AccountAction,
  actor: string,
  options: { env?: Record<string, string | undefined>; fetcher?: typeof fetch; now?: number } = {},
): Promise<AccountActionResult> {
  const env = options.env ?? process.env;
  const source = Object.hasOwn(ACCOUNT_ENDPOINTS, project) ? ACCOUNT_ENDPOINTS[project] : undefined;
  const keys = Object.hasOwn(ACCOUNT_ACTION_KEYS, project) ? ACCOUNT_ACTION_KEYS[project] : undefined;
  const keyId = keys ? env[keys.keyIdEnv]?.trim() : undefined;
  const secret = keys ? env[keys.secretEnv]?.trim() : undefined;
  if (!source || !keyId || !secret) return { error: "unconfigured", status: 503 };

  const params = input.action === "grant_plan" ? { plan: input.plan, until: input.until } : {};
  const body = JSON.stringify({
    action: input.action,
    userId: accountId,
    idempotencyKey: `bos_${randomBytes(18).toString("base64url")}`,
    actor,
    ...params,
  });
  const { headers } = signPost({ secret, keyId, path: ACTION_PATH, body, now: options.now });
  let response: Response;
  try {
    response = await (options.fetcher ?? fetch)(`${new URL(source.url).origin}${ACTION_PATH}`, {
      method: "POST",
      headers,
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return { error: "source_unavailable", status: 502 };
  }
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (response.ok && payload?.ok === true) return { result: payload };
  const code = typeof payload?.error === "string" ? payload.error : "";
  if (response.status === 401) return { error: "unauthorized", status: 502 };
  if (response.status === 503) return { error: "product_unconfigured", status: 502 };
  if (response.status === 404 && code === "ACCOUNT_MISSING") return { error: "account_missing", status: 404 };
  if (response.status === 409 && code === "PAID_PLAN_ACTIVE") return { error: "paid_plan_active", status: 409 };
  if (response.status === 409) return { error: "conflict", status: 409 };
  return { error: "source_unavailable", status: 502 };
}
