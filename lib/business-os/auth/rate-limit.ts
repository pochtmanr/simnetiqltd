import "server-only";

const buckets = new Map<string, { count: number; resetAt: number }>();

export const RATE_WINDOW_MS = 10 * 60 * 1000;

export const RATE_LIMITS = {
  login: 10,
  mfa: 10,
  telegram_link: 5,
  telegram_exchange: 10,
  telegram_code_send: 5,
  telegram_code_verify: 10,
  step_up_approve: 20,
  /** The waiting dialog polls every two seconds for up to five minutes. */
  step_up_status: 400,
  integration: 20,
  sync: 20,
  finance: 30,
  operations: 30,
  /** Questions to Claude; each one costs tokens. */
  ask: 40,
  /** Each upload is two calls; a folder of files arrives in one burst. */
  files: 300,
  /** Invites, removals and owner-made reset links. */
  team: 30,
  password: 10,
  /** Each one may send an email. */
  password_forgot: 5,
  invite_accept: 10,
  refresh: 30,
  logout: 30,
  /** The blog editor saves a draft a few seconds after each pause in typing. */
  blog: 120,
} as const;

export type RateBucket = keyof typeof RATE_LIMITS;

/** Per-instance limiter. A later shared store can replace the map without changing callers. */
export function consumeRateLimit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const entry = buckets.get(key);
  if (!entry || now > entry.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}
