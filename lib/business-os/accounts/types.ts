/**
 * Registered accounts of a product, as its own internal endpoint reports them.
 * Pure: no server-only imports, so client components and tests can use it.
 */

/** Products whose accounts Business OS pulls: where to ask and which env var holds the bearer token. */
export const ACCOUNT_ENDPOINTS: Record<string, { url: string; tokenEnv: string }> = {
  physics: { url: "https://physics.it.com/api/internal/business-os/accounts", tokenEnv: "ACCOUNTS_PHYSICS_TOKEN" },
};

export type AccountSummary = {
  registered: number;
  new7d: number;
  new30d: number;
  active7d: number;
  active30d: number;
  /** On a paid plan with an active status. */
  paying: number;
  lastSignupAt: string | null;
  byProvider: Record<string, number>;
  byPlan: Record<string, number>;
  paidByBillingProvider: Record<string, number>;
  /** Sign-ups per UTC day, last 90 days; days without sign-ups are absent. */
  signupsDaily: { date: string; count: number }[];
};

export type AccountRegistration = { open: boolean; methods: Record<string, string[]> };

export type AccountSource = {
  projectSlug: string;
  summary: AccountSummary | null;
  registration: AccountRegistration | null;
  lastRunAt: string | null;
  lastOkAt: string | null;
  lastError: string | null;
};

export type AccountRow = {
  id: string;
  email: string | null;
  provider: string | null;
  plan: string | null;
  status: string | null;
  billingProvider: string | null;
  createdAt: string | null;
  lastSignInAt: string | null;
};

export type AccountsErrorCode = "unconfigured" | "unauthorized" | "source_unavailable" | "response_invalid" | "store_unavailable";

/** Argument of `business_os.accounts_commit(payload jsonb) returns integer` (accounts written). */
export type AccountsCommitPayload = {
  project: string;
  ok: boolean;
  error?: string;
  summary?: Record<string, unknown>;
  registration?: Record<string, unknown>;
  rows?: Record<string, unknown>[];
};
