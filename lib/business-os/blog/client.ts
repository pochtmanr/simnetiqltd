import "server-only";
import { ACCOUNT_ENDPOINTS } from "@/lib/business-os/accounts/types";
import { signPost } from "@/lib/business-os/sync/sign-post";

/**
 * The blog of a product, written from Business OS. Each call is an HMAC-signed POST to the
 * product's `/api/business-os/blog` with `{ op, ... }`. The product stores the posts; nothing
 * is kept here. Physics verifies with BOS_BLOG_KEYS, or its account-action keys when that is unset.
 */

/** Where each product's blog key lives; the account-action key is used when it is not set. */
const BLOG_KEYS: Record<string, { keyIdEnv: string; secretEnv: string; fallbackKeyIdEnv: string; fallbackSecretEnv: string }> = {
  physics: {
    keyIdEnv: "BLOG_PHYSICS_KEY_ID",
    secretEnv: "BLOG_PHYSICS_SECRET",
    fallbackKeyIdEnv: "ACTIONS_PHYSICS_KEY_ID",
    fallbackSecretEnv: "ACTIONS_PHYSICS_SECRET",
  },
};

const BLOG_PATH = "/api/business-os/blog";

export type BlogCallResult =
  | { result: Record<string, unknown> }
  | { error: string; status: number; detail?: Record<string, unknown> };

/** The product's own refusals, passed to the editor as they are so it can say what to fix. */
const PRODUCT_ERRORS: Record<string, string> = {
  INVALID_POST: "invalid_post",
  CHECKS_FAILED: "checks_failed",
  SLUG_TAKEN: "slug_taken",
  ENGLISH_FIRST: "english_first",
  NOT_PUBLISHED: "not_published",
  PUBLISHED: "published",
  NOT_FOUND: "not_found",
  TOO_LARGE: "too_large",
  NEEDS_CONFIRM: "step_up_required",
  BAD_REQUEST: "invalid_body",
  UNKNOWN_OP: "invalid_body",
};

/** Show setup errors for supported products even before a key has been installed. */
export function hasBlog(project: string): boolean {
  return Object.hasOwn(BLOG_KEYS, project) && Object.hasOwn(ACCOUNT_ENDPOINTS, project);
}

export function blogConfigured(project: string, env: Record<string, string | undefined> = process.env): boolean {
  return blogKey(project, env) !== null;
}

function blogKey(project: string, env: Record<string, string | undefined>): { origin: string; keyId: string; secret: string } | null {
  const source = Object.hasOwn(ACCOUNT_ENDPOINTS, project) ? ACCOUNT_ENDPOINTS[project] : undefined;
  const keys = Object.hasOwn(BLOG_KEYS, project) ? BLOG_KEYS[project] : undefined;
  if (!source || !keys) return null;
  // A partial dedicated pair is a configuration error. Never mix credentials.
  const dedicated = env[keys.keyIdEnv]?.trim() || env[keys.secretEnv]?.trim();
  const keyId = env[dedicated ? keys.keyIdEnv : keys.fallbackKeyIdEnv]?.trim();
  const secret = env[dedicated ? keys.secretEnv : keys.fallbackSecretEnv]?.trim();
  if (!keyId || !secret) return null;
  // BLOG_<PROJECT>_ORIGIN points the editor at a local copy of the product while it is being built.
  const origin = env[`BLOG_${project.toUpperCase()}_ORIGIN`]?.trim() || new URL(source.url).origin;
  return { origin, keyId, secret };
}

export async function callBlog(
  project: string,
  body: Record<string, unknown>,
  options: { env?: Record<string, string | undefined>; fetcher?: typeof fetch; now?: number; timeoutMs?: number } = {},
): Promise<BlogCallResult> {
  const key = blogKey(project, options.env ?? process.env);
  if (!key) return { error: "unconfigured", status: 503 };
  const raw = JSON.stringify(body);
  const { headers } = signPost({ secret: key.secret, keyId: key.keyId, path: BLOG_PATH, body: raw, now: options.now });
  let response: Response;
  try {
    response = await (options.fetcher ?? fetch)(`${key.origin}${BLOG_PATH}`, {
      method: "POST",
      headers,
      body: raw,
      cache: "no-store",
      signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
    });
  } catch {
    return { error: "source_unavailable", status: 502 };
  }
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (response.ok && payload?.ok === true) return { result: payload };
  if (response.status === 401) return { error: "unauthorized", status: 502 };
  if (response.status === 503) return { error: "product_unconfigured", status: 502 };
  const code = typeof payload?.error === "string" ? PRODUCT_ERRORS[payload.error] : undefined;
  if (code && payload) {
    const detail = Object.fromEntries(Object.entries(payload).filter(([name]) => name !== "ok" && name !== "error"));
    return { error: code, status: response.status === 404 ? 404 : response.status === 413 ? 413 : response.status === 400 ? 400 : 409, detail };
  }
  return { error: "source_unavailable", status: 502 };
}
