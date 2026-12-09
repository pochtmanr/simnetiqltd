import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { selectAll, userDb } from "@/lib/business-os/brain/read";
import { createSecretClient } from "@/lib/business-os/db/client";
import { readRcConfig, RC_HISTORY_START, RC_PROJECTS } from "@/lib/business-os/providers/revenuecat";
import { DAILY_CHARTS, previousWindow, type RcAgg, type RcData, type RcDay, type RcMonth } from "@/lib/business-os/rc/view";

type Db = Pick<SupabaseClient, "from" | "rpc">;

const aggs = (rows: unknown): RcAgg[] =>
  ((rows ?? []) as { project_slug: string; chart: string; dim: string; segment: string; value: number | string }[]).map((row) => ({
    project: row.project_slug,
    chart: row.chart,
    dim: row.dim,
    segment: row.segment,
    value: Number(row.value),
  }));

/**
 * RevenueCat figures for [from, to] (London days, inclusive) and the same-length window before it,
 * plus the monthly history. `db` is the member's client (RLS) or, for MCP and the export, the service client.
 */
export async function loadRcWith(db: Db, window: { from: string; to: string }, today: string, options: { days?: boolean } = {}): Promise<RcData | { error: string }> {
  const { prevFrom, prevTo } = previousWindow(window.from, window.to);
  const [status, days, period, previous, monthly] = await Promise.all([
    db.from("rc_status").select("project_slug, currency, overview, labels, first_day, fetched_at, last_run_at, last_error"),
    // Agents and the export read sums only; the tab also draws day-by-day trends.
    options.days === false
      ? Promise.resolve([])
      : selectAll(
          (from, to) =>
            db
              .from("rc_daily")
              .select("project_slug, chart, segment, day, value")
              .in("dim", ["total", "store"])
              .in("chart", DAILY_CHARTS)
              .gte("day", prevFrom)
              .lte("day", window.to)
              .order("day")
              .range(from, to),
          60_000,
        ),
    db.rpc("rc_period", { p_from: window.from, p_to: window.to }),
    db.rpc("rc_period", { p_from: prevFrom, p_to: prevTo }),
    db.rpc("rc_monthly", { p_from: RC_HISTORY_START, p_to: today }),
  ]);
  if (status.error || days === null || period.error || previous.error || monthly.error) return { error: "unavailable" };
  const { missing } = readRcConfig();
  const byslug = new Map((status.data ?? []).map((row) => [String(row.project_slug), row]));
  return {
    from: window.from,
    to: window.to,
    prevFrom,
    prevTo,
    projects: RC_PROJECTS.map((slug) => {
      const row = byslug.get(slug);
      const overview: Record<string, number> = {};
      if (row?.overview && typeof row.overview === "object") {
        for (const [key, value] of Object.entries(row.overview as Record<string, unknown>)) if (typeof value === "number") overview[key] = value;
      }
      const labels: Record<string, string> = {};
      if (row?.labels && typeof row.labels === "object") {
        for (const [key, value] of Object.entries(row.labels as Record<string, unknown>)) if (typeof value === "string") labels[key] = value;
      }
      return {
        slug,
        configured: !missing.includes(slug),
        currency: typeof row?.currency === "string" ? row.currency : null,
        overview,
        labels,
        firstDay: typeof row?.first_day === "string" ? row.first_day : null,
        fetchedAt: typeof row?.fetched_at === "string" ? row.fetched_at : null,
        lastRunAt: typeof row?.last_run_at === "string" ? row.last_run_at : null,
        lastError: typeof row?.last_error === "string" ? row.last_error : null,
      };
    }),
    days: (days as { project_slug: string; chart: string; segment: string; day: string; value: number | string }[]).map(
      (row): RcDay => ({ project: row.project_slug, chart: row.chart, segment: row.segment, day: row.day, value: Number(row.value) }),
    ),
    period: aggs(period.data),
    previous: aggs(previous.data),
    monthly: ((monthly.data ?? []) as { project_slug: string; chart: string; month: string; value: number | string }[]).map(
      (row): RcMonth => ({ project: row.project_slug, chart: row.chart, month: String(row.month).slice(0, 10), value: Number(row.value) }),
    ),
  };
}

/** For the signed-in member, through RLS. */
export async function loadRc(window: { from: string; to: string }, today: string, options: { days?: boolean } = {}): Promise<RcData | { error: string }> {
  const db = await userDb();
  if (!db) return { error: "unauthenticated" };
  return loadRcWith(db, window, today, options);
}

/** For MCP tools: the service client, sums only. */
export async function loadRcService(window: { from: string; to: string }, today: string): Promise<RcData | { error: string }> {
  return loadRcWith(createSecretClient().schema("business_os"), window, today, { days: false });
}
