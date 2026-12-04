/**
 * RevenueCat API v2, read-only. One RevenueCat project per app, each with its
 * own secret key (env REVENUECAT_<SLUG>_PROJECT_ID / REVENUECAT_<SLUG>_API_KEY).
 *
 * Chart responses carry `values: [{cohort: <unix day start>, measure: <index>, segment?: <index>, value}]`,
 * with `measures[]` and (when segmented) `segments[]` naming the indexes.
 */

export const RC_BASE = "https://api.revenuecat.com/v2";
/** Projects Business OS knows, by our project slug. */
export const RC_PROJECTS = ["doppler", "smscode"] as const;
export type RcProjectSlug = (typeof RC_PROJECTS)[number];

export type RcProjectConfig = { slug: RcProjectSlug; projectId: string; apiKey: string };
export type RcPoint = { chart: string; segment: string; day: string; value: number };
export type RcPull = { overview: Record<string, number>; currency: string | null; days: RcPoint[] };

/** Each chart we keep: which RevenueCat chart, which measure, and whether to split it by store. */
const CHARTS: { name: string; measures: Record<string, string>; segment?: "store" }[] = [
  { name: "revenue", measures: { Revenue: "revenue", Transactions: "transactions" }, segment: "store" },
  { name: "mrr", measures: { MRR: "mrr" } },
  { name: "actives", measures: { Actives: "actives" } },
  { name: "trials", measures: { "Active Trials": "trials" } },
  { name: "customers_new", measures: { "New Customers": "customers_new" } },
  { name: "churn", measures: { "Churn Rate": "churn_rate" } },
];

/** Projects with both env vars set, and the slugs that are missing one. */
export function readRcConfig(env: Record<string, string | undefined> = process.env): { projects: RcProjectConfig[]; missing: RcProjectSlug[] } {
  const projects: RcProjectConfig[] = [];
  const missing: RcProjectSlug[] = [];
  for (const slug of RC_PROJECTS) {
    const prefix = `REVENUECAT_${slug.toUpperCase()}`;
    const projectId = env[`${prefix}_PROJECT_ID`]?.trim();
    const apiKey = env[`${prefix}_API_KEY`]?.trim();
    if (projectId && apiKey) projects.push({ slug, projectId, apiKey });
    else missing.push(slug);
  }
  return { projects, missing };
}

/** First run reads two years back; later runs re-read the last 35 days, which RevenueCat may still revise. */
export function rcWindow(lastOkAt: string | null, today: string): { from: string; to: string } {
  const back = (days: number) => new Date(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
  return { from: lastOkAt ? back(35) : back(730), to: today };
}

/** Store display names from RevenueCat ("App Store") to ids ("app_store"). */
export function segmentId(displayName: string): string {
  const id = displayName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return id === "" || id === "total" ? "total" : id.slice(0, 40);
}

type ChartBody = {
  measures?: { display_name?: string }[] | null;
  segments?: { display_name?: string; is_total?: boolean }[] | null;
  values?: { cohort?: number; measure?: number; segment?: number; value?: number | null; incomplete?: boolean }[] | null;
};

/** Turns one chart response into points named by our chart keys. Unknown measures are ignored. */
export function parseChart(body: ChartBody, measures: Record<string, string>): RcPoint[] {
  const measureNames = (body.measures ?? []).map((m) => m.display_name ?? "");
  const segments = body.segments ?? null;
  const points: RcPoint[] = [];
  for (const point of body.values ?? []) {
    if (typeof point.cohort !== "number" || typeof point.value !== "number" || !Number.isFinite(point.value)) continue;
    const chart = measures[measureNames[point.measure ?? 0] ?? ""];
    if (!chart) continue;
    const seg = segments && typeof point.segment === "number" ? segments[point.segment] : null;
    const segment = seg ? (seg.is_total ? "total" : segmentId(seg.display_name ?? "")) : "total";
    points.push({ chart, segment, day: new Date(point.cohort * 1000).toISOString().slice(0, 10), value: point.value });
  }
  return points;
}

/** Overview metrics as {id: value}. */
export function parseOverview(body: { metrics?: { id?: string; value?: number | null }[]; currency?: string }): { overview: Record<string, number>; currency: string | null } {
  const overview: Record<string, number> = {};
  for (const metric of body.metrics ?? []) {
    if (typeof metric.id === "string" && typeof metric.value === "number" && Number.isFinite(metric.value)) overview[metric.id] = metric.value;
  }
  return { overview, currency: typeof body.currency === "string" && /^[A-Z]{3}$/.test(body.currency) ? body.currency : null };
}

export class RcError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

async function getJson(fetcher: typeof fetch, project: RcProjectConfig, path: string): Promise<unknown> {
  const response = await fetcher(`${RC_BASE}/projects/${encodeURIComponent(project.projectId)}${path}`, {
    headers: { Authorization: `Bearer ${project.apiKey}`, Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  if (!response.ok) {
    let type = "";
    try {
      type = String(((await response.json()) as { type?: string }).type ?? "");
    } catch {
      // Body was not JSON; the status alone says enough.
    }
    throw new RcError(`http_${response.status}${type ? `_${type}` : ""}`.slice(0, 80));
  }
  return response.json();
}

/** One project's overview and every chart for the window: 1 + 6 requests, well inside the 25 a minute limit. */
export async function pullRcProject(project: RcProjectConfig, window: { from: string; to: string }, fetcher: typeof fetch = fetch): Promise<RcPull> {
  const { overview, currency } = parseOverview((await getJson(fetcher, project, "/metrics/overview")) as Parameters<typeof parseOverview>[0]);
  const days: RcPoint[] = [];
  for (const chart of CHARTS) {
    const query = new URLSearchParams({ start_date: window.from, end_date: window.to, resolution: "0" });
    if (chart.segment) query.set("segment", chart.segment);
    const body = (await getJson(fetcher, project, `/charts/${chart.name}?${query}`)) as ChartBody;
    days.push(...parseChart(body, chart.measures));
  }
  return { overview, currency, days };
}
