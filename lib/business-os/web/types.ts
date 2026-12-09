/**
 * Shared contracts for the direct Google pull (GA4 Data API + Search Console API).
 * Pure: no server-only imports, so client components and tests can use it.
 */

export const WEB_REPORTS = {
  ga4: ["ga4_overview_daily", "ga4_breakdown", "ga4_period_unique_users"],
  gsc: ["gsc_daily_totals", "gsc_dimension_rows"],
} as const;

export type WebProvider = keyof typeof WEB_REPORTS;
export type WebReport = (typeof WEB_REPORTS)[WebProvider][number];
export type TrafficProvider = WebProvider | "vercel";

export type WebErrorCode =
  | "google_unconfigured"
  | "google_key_invalid"
  | "google_unavailable"
  | "rate_limited"
  | "response_invalid"
  | "ga4_no_access"
  | "ga4_api_disabled"
  | "ga4_property_missing"
  | "ga4_bad_request"
  | "gsc_no_access"
  | "gsc_api_disabled";

export type WebPullState = { lastRunAt: string | null; lastOkAt: string | null; lastError: string | null };

export type WebSiteRow = {
  id: string;
  slug: string;
  /** Business OS project slug; null for the company site (simnetiq.com). */
  projectSlug: string | null;
  domain: string;
  /** Numeric GA4 property id (Admin › Property details), not the G-… tag. */
  ga4PropertyId: string | null;
  ga4MeasurementId: string | null;
  /** `sc-domain:example.com` or `https://example.com/`. */
  gscSiteUrl: string | null;
  timezone: string | null;
  enabled: boolean;
  ga4: WebPullState;
  gsc: WebPullState;
};

export type WebData = { sites: WebSiteRow[]; serviceAccount: string | null } | { error: string };

/** Marks bodies built by Business OS itself rather than a product's signed export. */
export const DIRECT_CONTRACT = "business-os.direct.v1";

/** "analytics/ga4_breakdown", "ga4_breakdown" or a body's provider ("ga4") → its provider. */
export function providerOf(datasetOrReport: string): TrafficProvider | null {
  const name = datasetOrReport.startsWith("analytics/") ? datasetOrReport.slice("analytics/".length) : datasetOrReport;
  if (name === "ga4" || name.startsWith("ga4_")) return "ga4";
  if (name === "gsc" || name.startsWith("gsc_")) return "gsc";
  if (name === "vercel" || name.startsWith("vercel_")) return "vercel";
  return null;
}

/** One line on the Dashboard "Needs attention" card. `id` is stable and unique (React key). */
export type AttentionItem = {
  id: string;
  text: string;
  tone: "warn" | "info";
  provider: TrafficProvider | null;
};

// ---------------------------------------------------------------- RPC payloads

/** One row of `business_os.web_state()`: enabled sites only. */
export type WebStateRow = {
  slug: string;
  project_slug: string | null;
  domain: string;
  ga4_property_id: string | null;
  gsc_site_url: string | null;
  ga4_last_run_at: string | null;
  gsc_last_run_at: string | null;
};

/** Argument of `business_os.web_commit(payload jsonb) returns integer` (rows written). */
export type WebCommitPayload = {
  site: string;
  provider: WebProvider;
  ok: boolean;
  /** WebErrorCode (≤300 chars) when ok is false. */
  error?: string;
  /** GA4 property timezone, as Google reports it. */
  timezone?: string;
  /** Report name → body in the `analytics/<report>` shape. Only reports of `provider` are stored. */
  reports?: Partial<Record<WebReport, Record<string, unknown>>>;
};

/**
 * Argument of `business_os.web_site_save(actor_id uuid, target_slug text, payload jsonb) returns jsonb`.
 * Owner only. '' means clear. Raises owner_required (42501), ga4_measurement_id_not_property,
 * ga4_property_invalid, gsc_site_invalid, site_missing (22023).
 */
export type WebSiteSavePayload = {
  ga4_property_id?: string | null;
  gsc_site_url?: string | null;
  enabled?: boolean;
};

export const WEB_SITE_SAVE_ERRORS = [
  "owner_required",
  "ga4_measurement_id_not_property",
  "ga4_property_invalid",
  "gsc_site_invalid",
  "site_missing",
] as const;
