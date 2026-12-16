import "server-only";
import { ACCOUNT_ENDPOINTS } from "@/lib/business-os/accounts/types";

/**
 * One account in a product, fetched live from the product's internal endpoint
 * (`<accounts url>/<id>`, same bearer token) for the account drawer. Never stored.
 */

export type AccountDetail = {
  id: string;
  email: string | null;
  provider: string | null;
  createdAt: string | null;
  lastSignInAt: string | null;
  billing: {
    plan: string | null;
    status: string | null;
    provider: string | null;
    tokensAllowance: number | null;
    tokensUsed: number | null;
    freeQuestionsUsed: number | null;
    cycleStart: string | null;
    cycleEnd: string | null;
    nextChargeAt: string | null;
    canceledAt: string | null;
    appleExpiresAt: string | null;
  } | null;
  ask30d: { messages: number | null; tokensIn: number | null; tokensOut: number | null; costUsd: number | null; webSearches: number | null } | null;
  conversations: number | null;
  attempts: number | null;
  attemptsCorrect: number | null;
  saves: number | null;
  lastActivityAt: string | null;
  orders: { plan: string | null; amountCents: number | null; currency: string | null; state: string | null; createdAt: string | null }[];
};

export type AccountDetailResult = { account: AccountDetail } | { error: "unconfigured" | "unauthorized" | "account_missing" | "source_unavailable" | "response_invalid"; status: number };

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

function num(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

/** The product's account object (snake_case) → detail. Null when it has no id. */
export function parseAccountDetail(value: unknown): AccountDetail | null {
  const body = record(value);
  const id = text(body?.id);
  if (!body || !id) return null;
  const billing = record(body.billing);
  const ask = record(body.ask_30d);
  return {
    id,
    email: text(body.email),
    provider: text(body.provider),
    createdAt: text(body.created_at),
    lastSignInAt: text(body.last_sign_in_at),
    billing: billing
      ? {
          plan: text(billing.plan),
          status: text(billing.status),
          provider: text(billing.provider),
          tokensAllowance: num(billing.tokens_allowance),
          tokensUsed: num(billing.tokens_used),
          freeQuestionsUsed: num(billing.free_questions_used),
          cycleStart: text(billing.cycle_start),
          cycleEnd: text(billing.cycle_end),
          nextChargeAt: text(billing.next_charge_at),
          canceledAt: text(billing.canceled_at),
          appleExpiresAt: text(billing.apple_expires_at),
        }
      : null,
    ask30d: ask ? { messages: num(ask.messages), tokensIn: num(ask.tokens_in), tokensOut: num(ask.tokens_out), costUsd: num(ask.cost_usd), webSearches: num(ask.web_searches) } : null,
    conversations: num(body.conversations),
    attempts: num(body.attempts),
    attemptsCorrect: num(body.attempts_correct),
    saves: num(body.saves),
    lastActivityAt: text(body.last_activity_at),
    orders: (Array.isArray(body.orders) ? body.orders : []).flatMap((item) => {
      const row = record(item);
      return row ? [{ plan: text(row.plan), amountCents: num(row.amount_cents), currency: text(row.currency), state: text(row.state), createdAt: text(row.created_at) }] : [];
    }),
  };
}

export async function fetchAccountDetail(
  project: string,
  id: string,
  options: { env?: Record<string, string | undefined>; fetcher?: typeof fetch } = {},
): Promise<AccountDetailResult> {
  const source = Object.hasOwn(ACCOUNT_ENDPOINTS, project) ? ACCOUNT_ENDPOINTS[project] : undefined;
  const token = source ? (options.env ?? process.env)[source.tokenEnv]?.trim() : undefined;
  if (!source || !token) return { error: "unconfigured", status: 503 };
  let response: Response;
  try {
    response = await (options.fetcher ?? fetch)(`${source.url}/${encodeURIComponent(id)}`, {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { error: "source_unavailable", status: 502 };
  }
  if (response.status === 401 || response.status === 403) return { error: "unauthorized", status: 502 };
  if (response.status === 404) return { error: "account_missing", status: 404 };
  if (!response.ok) return { error: "source_unavailable", status: 502 };
  const account = parseAccountDetail(record(await response.json().catch(() => null))?.account);
  return account ? { account } : { error: "response_invalid", status: 502 };
}
