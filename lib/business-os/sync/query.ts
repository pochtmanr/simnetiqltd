import { londonWindow } from "@/lib/business-os/finance/london";

export type PullClaim = {
  endpoint: string;
  cursor: string | null;
  /** `incremental` once the first full pass has been committed. */
  phase?: string | null;
  /** Where the last full pass of records ended; continues from there. */
  checkpoint?: string | null;
  initial_from: string;
  initial_to: string;
  /** The window the stored cursor was minted for; null when unknown (older cursors). */
  cursor_from?: string | null;
  cursor_to?: string | null;
  page_limit: number;
  recognition_basis: string;
  timezone: string;
};

const ANALYTICS = {
  ga4_overview_daily: "ga4",
  ga4_breakdown: "ga4",
  ga4_period_unique_users: "ga4",
  gsc_daily_totals: "gsc",
  gsc_dimension_rows: "gsc",
  vercel_daily: "vercel",
} as const;

export type PullQuery = {
  path: string;
  pairs: [string, string][];
  /** The from/to sent, for datasets that take a window. */
  window: { from: string; to: string } | null;
  /** True when the request carries a page cursor (not a records checkpoint). */
  cursorSent: boolean;
  /** True when a stored cursor was left out because the window moved since it was minted. */
  cursorDropped: boolean;
};

/**
 * A source binds a page cursor to the query it was minted for. When the window
 * moves (the month rolls over mid-paging), the old cursor is refused, so the
 * dataset starts its pass again without it.
 */
function cursorFits(claim: PullClaim, from: string, to: string): boolean {
  if (!claim.cursor) return false;
  if (claim.cursor_from && claim.cursor_to) return claim.cursor_from === from && claim.cursor_to === to;
  // Older cursors carry no window. During the backfill the window never moves, so they still fit.
  return claim.phase !== "incremental";
}

export function queryFor(claim: PullClaim, now: Date = new Date()): PullQuery {
  // After the backfill, period datasets follow the current London month, which is the window the dashboard reports on.
  const month = claim.phase === "incremental" ? londonWindow("month", now) : null;
  // Sources accept instants without milliseconds only.
  const from = month ? month.from.replace(".000Z", "Z") : claim.initial_from;
  const to = month ? month.to.replace(".000Z", "Z") : claim.initial_to;
  if (claim.endpoint === "capabilities") {
    return { path: "/api/business-os/v1/capabilities", pairs: [], window: null, cursorSent: false, cursorDropped: false };
  }
  if (claim.endpoint === "finance/records") {
    // No window: a cursor is bound to its query, so a fixed from/to would stop new sales arriving after `initial_to`.
    const pairs: [string, string][] = [["limit", String(claim.page_limit)]];
    const cursor = claim.cursor ?? (claim.phase === "incremental" ? claim.checkpoint : null);
    if (cursor) pairs.push(["cursor", cursor]);
    return { path: "/api/business-os/v1/finance/records", pairs, window: null, cursorSent: Boolean(claim.cursor), cursorDropped: false };
  }
  if (claim.endpoint === "finance/balances") {
    // The contract asks for `as_of` only, but Doppler's export also requires the window, and other sources ignore it.
    return {
      path: "/api/business-os/v1/finance/balances",
      pairs: [
        ["from", from],
        ["to", to],
        ["as_of", to],
      ],
      window: { from, to },
      cursorSent: false,
      cursorDropped: false,
    };
  }
  if (claim.endpoint === "subscriptions/summary") {
    return {
      path: "/api/business-os/v1/subscriptions/summary",
      pairs: [
        ["from", from],
        ["to", to],
        ["as_of", to],
      ],
      window: { from, to },
      cursorSent: false,
      cursorDropped: false,
    };
  }
  if (claim.endpoint === "operations/daily") {
    return {
      path: "/api/business-os/v1/operations/daily",
      pairs: [["from", from], ["to", to]],
      window: { from, to },
      cursorSent: false,
      cursorDropped: false,
    };
  }
  if (claim.endpoint.startsWith("analytics/")) {
    const report = claim.endpoint.slice("analytics/".length);
    const provider = ANALYTICS[report as keyof typeof ANALYTICS];
    if (!provider) throw new Error("dataset_invalid");
    const pairs: [string, string][] = [
      ["provider", provider],
      ["report", report],
      ["from", from],
      ["to", to],
    ];
    const fits = cursorFits(claim, from, to);
    if (fits && claim.cursor) pairs.push(["cursor", claim.cursor]);
    return {
      path: "/api/business-os/v1/analytics/report",
      pairs,
      window: { from, to },
      cursorSent: fits,
      cursorDropped: Boolean(claim.cursor) && !fits,
    };
  }
  return {
    path: `/api/business-os/v1/${claim.endpoint}`,
    pairs: [
      ["from", from],
      ["to", to],
      ["timezone", claim.timezone],
      ["currency", "GBP"],
      ["basis", claim.recognition_basis],
    ],
    window: { from, to },
    cursorSent: false,
    cursorDropped: false,
  };
}
