import "server-only";
import { selectAll, userDb } from "@/lib/business-os/brain/read";
import { readRcConfig, RC_PROJECTS } from "@/lib/business-os/providers/revenuecat";
import { previousWindow, type RcData, type RcDay } from "@/lib/business-os/rc/view";

/** RevenueCat figures for [from, to] (London days, inclusive) and the same-length window before it. */
export async function loadRc(window: { from: string; to: string }): Promise<RcData | { error: string }> {
  const db = await userDb();
  if (!db) return { error: "unauthenticated" };
  const { prevFrom, prevTo } = previousWindow(window.from, window.to);
  const [status, days] = await Promise.all([
    db.from("rc_status").select("project_slug, currency, overview, fetched_at, last_run_at, last_error"),
    selectAll(
      (from, to) =>
        db
          .from("rc_daily")
          .select("project_slug, chart, segment, day, value")
          .gte("day", prevFrom)
          .lte("day", window.to)
          .order("day")
          .range(from, to),
      40_000,
    ),
  ]);
  if (status.error || days === null) return { error: "unavailable" };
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
      return {
        slug,
        configured: !missing.includes(slug),
        currency: typeof row?.currency === "string" ? row.currency : null,
        overview,
        fetchedAt: typeof row?.fetched_at === "string" ? row.fetched_at : null,
        lastRunAt: typeof row?.last_run_at === "string" ? row.last_run_at : null,
        lastError: typeof row?.last_error === "string" ? row.last_error : null,
      };
    }),
    days: (days as { project_slug: string; chart: string; segment: string; day: string; value: number | string }[]).map(
      (row): RcDay => ({ project: row.project_slug, chart: row.chart, segment: row.segment, day: row.day, value: Number(row.value) }),
    ),
  };
}
