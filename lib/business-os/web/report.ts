import { DIRECT_CONTRACT, type WebProvider, type WebReport } from "@/lib/business-os/web/types";
import { GSC_TIMEZONE } from "@/lib/business-os/web/time";

export type WebDataState = "final" | "partial" | "sampled";

const REPORT_LIMITATIONS: Partial<Record<WebReport, string>> = {
  ga4_overview_daily: "Daily active users are not a period unique count.",
  ga4_period_unique_users: "Period activeUsers come from one query. Do not sum daily or country rows.",
  gsc_daily_totals: "CTR is clicks divided by impressions for this aggregation. Position is the provider value, not an average of other rows.",
  gsc_dimension_rows: "Dimension rows overlap, omit data, and are not the property total. Dates stay in America/Los_Angeles.",
};

const stamp = (now: Date) => now.toISOString().replace(/\.\d{3}Z$/, "Z");

/**
 * One report in the `analytics/<report>` body shape Doppler's export uses, so the
 * Audience views read it unchanged. No rows means unavailable, never a zero report.
 */
export function webReportBody(input: {
  site: string;
  project: string | null;
  provider: WebProvider;
  report: WebReport;
  now: Date;
  timezone: string;
  dataState: WebDataState;
  rows: Record<string, unknown>[];
  period: { from: string; to: string };
  completePropertyTotal: boolean;
  reason?: string;
  extra?: Record<string, unknown>;
}): Record<string, unknown> {
  const available = input.rows.length > 0;
  const timezone = input.provider === "gsc" ? GSC_TIMEZONE : input.timezone;
  const coverage = !available ? "missing" : input.dataState === "final" ? "complete" : "partial";
  const base = REPORT_LIMITATIONS[input.report];
  const limitations = [
    ...(base ? [base] : []),
    ...(available && input.dataState === "sampled" ? ["The provider marked this report as sampled."] : []),
    ...(available ? [] : ["Google returned no rows for this period. This is not a zero report."]),
  ];
  return {
    schema_version: "1.0.0",
    contract_version: DIRECT_CONTRACT,
    project_id: input.project ?? input.site,
    site: input.site,
    environment: "production",
    snapshot_id: `web.${input.site}.${input.report}.${stamp(input.now).replace(/[-:]/g, "").slice(0, 15)}`,
    generated_at: stamp(input.now),
    data_as_of: stamp(input.now),
    provider: input.provider,
    report: input.report,
    availability: available ? "available" : "unavailable",
    ...(available ? {} : { reason: input.reason ?? "not_collected" }),
    data_state: available ? input.dataState : "unavailable",
    source_timezone: timezone,
    property_ref: "direct",
    coverage: { status: coverage, missing: available ? [] : [input.provider] },
    posting: false,
    rows: input.rows,
    page: {
      limit: input.rows.length,
      has_more: false,
      next_cursor: null,
      complete_property_total: available && input.dataState !== "sampled" && input.completePropertyTotal,
    },
    limitations,
    period: { from: input.period.from, to: input.period.to, timezone },
    ...input.extra,
  };
}
