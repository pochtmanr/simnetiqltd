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

export type RcDim = "total" | "store" | "product" | "country";
export type RcProjectConfig = { slug: RcProjectSlug; projectId: string; apiKey: string };
export type RcPoint = { chart: string; dim: RcDim; segment: string; day: string; value: number };
export type RcPull = {
  overview: Record<string, number>;
  currency: string | null;
  /** Product id → display name, from product segment names. */
  labels: Record<string, string>;
  days: RcPoint[];
  /** Requests that failed, as "chart:code". The rest are still stored. */
  failed: string[];
};

type RcSegment = "store" | "product_id" | "country";
const DIMS: Record<RcSegment, RcDim> = { store: "store", product_id: "product", country: "country" };

/**
 * One chart request: which RevenueCat chart, which split, which revenue type,
 * and the measures we keep under our own keys. Only one request per chart key
 * writes the total (`total: false` on the others). Rates are never stored:
 * they are worked out from their parts so any period adds up.
 */
export type RcSpec = { chart: string; segment?: RcSegment; revenueType?: string; limit?: number; total?: false; measures: Record<string, string> };

const REVENUE = { Revenue: "revenue", Transactions: "transactions" };
export const RC_SPECS: RcSpec[] = [
  { chart: "revenue", segment: "store", measures: REVENUE },
  { chart: "revenue", segment: "product_id", measures: REVENUE, total: false },
  { chart: "revenue", segment: "country", limit: 25, measures: REVENUE, total: false },
  { chart: "revenue", segment: "store", revenueType: "proceeds", measures: { Proceeds: "proceeds" } },
  { chart: "revenue", segment: "product_id", revenueType: "proceeds", measures: { Proceeds: "proceeds" }, total: false },
  { chart: "revenue", revenueType: "revenue_net_of_taxes", measures: { "Revenue (net of taxes)": "revenue_net" } },
  { chart: "revenue", revenueType: "revenue_before_refunds", measures: { "Gross revenue before refunds": "revenue_gross" } },
  { chart: "refund_rate", measures: { "Refunded Transactions": "refunded_transactions" } },
  { chart: "customers_new", segment: "country", limit: 25, measures: { "New Customers": "customers_new" } },
  { chart: "conversion_to_paying", measures: { "Paying Customers (7 days)": "paying_customers_7d" } },
  { chart: "ltv_per_customer", measures: { "Realized LTV (30 days)": "ltv_30d", "Realized Proceeds (30 days)": "proceeds_ltv_30d" } },
  { chart: "ltv_per_paying_customer", measures: { "New Paying Customers (30 days)": "paying_customers_30d" } },
  { chart: "mrr", segment: "store", measures: { MRR: "mrr" } },
  { chart: "actives", segment: "product_id", measures: { Actives: "actives" } },
  { chart: "trials", measures: { "Active Trials": "trials" } },
  { chart: "trials_new", measures: { "New Trials": "trials_new" } },
  {
    chart: "actives_new",
    measures: {
      "Total Paid Subscriptions": "actives_new",
      "Trial Conversions": "actives_new_trial",
      "Intro Offers": "actives_new_intro",
      "Direct Subscriptions": "actives_new_direct",
      Resubscriptions: "actives_new_resubscribed",
      "Product Changes": "actives_new_product_change",
    },
  },
  { chart: "churn", measures: { "Churned Actives": "churned_actives", "Voluntary Churned Actives": "churned_voluntary", "Involuntary Churned Actives": "churned_involuntary" } },
  {
    chart: "mrr_movement",
    measures: { "New MRR": "mrr_new", "Resubscription MRR": "mrr_resubscription", "Expansion MRR": "mrr_expansion", "Churned MRR": "mrr_churned", "Contraction MRR": "mrr_contraction" },
  },
  { chart: "trial_conversion", measures: { "Started Trials": "trials_started", "Converted Trials": "trials_converted" } },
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

/** Where a backfill looks for the first sale. */
export const RC_HISTORY_START = "2018-01-01";

const backDays = (today: string, days: number) => new Date(Date.parse(`${today}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

/** Later runs re-read the last 35 days, which RevenueCat may still revise (30-day LTV cohorts among them). */
export function rcRecentWindow(today: string): { from: string; to: string } {
  return { from: backDays(today, 35), to: today };
}

/** Store display names from RevenueCat ("App Store") to ids ("app_store"). */
export function segmentId(displayName: string): string {
  const id = displayName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return id === "" || id === "total" ? "total" : id.slice(0, 40);
}

/** "20 Coins (com.simnetiq.smscode.coins20)" → id and name. A bare id has no name. */
export function productSegment(displayName: string): { id: string; name: string | null } {
  const text = displayName.trim();
  const match = text.match(/^(.*\S)\s*\(([^()]+)\)$/);
  return match ? { id: match[2].trim().slice(0, 120), name: match[1].trim() } : { id: text.slice(0, 120), name: null };
}

type ChartBody = {
  measures?: { display_name?: string }[] | null;
  segments?: { display_name?: string; is_total?: boolean }[] | null;
  values?: { cohort?: number; measure?: number; segment?: number; value?: number | null; incomplete?: boolean }[] | null;
};

/** Turns one chart response into points named by our keys. Unknown measures are ignored; split rows of zero are dropped. */
export function parseChart(body: ChartBody, spec: Pick<RcSpec, "measures" | "segment" | "total">, labels: Record<string, string> = {}): RcPoint[] {
  const measureNames = (body.measures ?? []).map((m) => m.display_name ?? "");
  const segments = body.segments ?? null;
  const dim: RcDim = spec.segment ? DIMS[spec.segment] : "total";
  const points: RcPoint[] = [];
  for (const point of body.values ?? []) {
    if (typeof point.cohort !== "number" || typeof point.value !== "number" || !Number.isFinite(point.value)) continue;
    const chart = spec.measures[measureNames[point.measure ?? 0] ?? ""];
    if (!chart) continue;
    const day = new Date(point.cohort * 1000).toISOString().slice(0, 10);
    const seg = segments && typeof point.segment === "number" ? segments[point.segment] : null;
    if (!seg || seg.is_total) {
      if (spec.total !== false) points.push({ chart, dim: "total", segment: "total", day, value: point.value });
      continue;
    }
    if (point.value === 0) continue;
    const name = seg.display_name ?? "";
    let segment: string;
    if (dim === "store") segment = segmentId(name);
    else if (dim === "product") {
      const product = productSegment(name);
      segment = product.id;
      if (product.name) labels[product.id] = product.name.slice(0, 120);
    } else segment = name.trim().slice(0, 120) || "unknown";
    points.push({ chart, dim, segment, day, value: point.value });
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

export type RcClientOptions = { fetcher?: typeof fetch; sleep?: (ms: number) => Promise<void>; now?: () => number };

/** Charts allow 25 requests a minute per key: keep each request at least this far from the last one. */
export const RC_GAP_MS = 2_600;

/** A paced client for one project. On a 429 it waits as told once, then gives up on that request. */
export function rcClient(project: RcProjectConfig, options: RcClientOptions = {}) {
  const fetcher = options.fetcher ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  let last = -Infinity;

  async function once(path: string): Promise<Response> {
    const wait = last + RC_GAP_MS - now();
    if (wait > 0) await sleep(wait);
    last = now();
    return fetcher(`${RC_BASE}/projects/${encodeURIComponent(project.projectId)}${path}`, {
      headers: { Authorization: `Bearer ${project.apiKey}`, Accept: "application/json" },
      signal: AbortSignal.timeout(30_000),
      cache: "no-store",
    });
  }

  return async function getJson(path: string): Promise<unknown> {
    let response = await once(path);
    if (response.status === 429) {
      const seconds = Number(response.headers.get("retry-after"));
      await sleep(Math.min(Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 60_000, 60_000));
      response = await once(path);
    }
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
  };
}

function chartQuery(spec: RcSpec, window: { from: string; to: string }, resolution: string): string {
  const query = new URLSearchParams({ start_date: window.from, end_date: window.to, resolution });
  if (spec.segment) query.set("segment", spec.segment);
  if (spec.limit) query.set("limit_num_segments", String(spec.limit));
  if (spec.revenueType) query.set("selectors", JSON.stringify({ revenue_type: spec.revenueType }));
  return query.toString();
}

/** The first day of the first month with any revenue, or null when there is none. */
export async function findFirstDay(getJson: ReturnType<typeof rcClient>, today: string): Promise<string | null> {
  const spec: RcSpec = { chart: "revenue", measures: { Revenue: "revenue" } };
  const body = (await getJson(`/charts/revenue?${chartQuery(spec, { from: RC_HISTORY_START, to: today }, "2")}`)) as ChartBody;
  const days = parseChart(body, spec)
    .filter((p) => p.value > 0)
    .map((p) => p.day)
    .sort();
  return days[0] ? `${days[0].slice(0, 7)}-01` : null;
}

/** One project's overview and every chart for the window, daily. A chart that fails is listed and the rest still come back. */
export async function pullRcProject(project: RcProjectConfig, window: { from: string; to: string }, options: RcClientOptions & { getJson?: ReturnType<typeof rcClient> } = {}): Promise<RcPull> {
  const getJson = options.getJson ?? rcClient(project, options);
  const failed: string[] = [];
  const code = (error: unknown) => (error instanceof RcError ? error.code : "unavailable");
  let overview: Record<string, number> = {};
  let currency: string | null = null;
  try {
    ({ overview, currency } = parseOverview((await getJson("/metrics/overview")) as Parameters<typeof parseOverview>[0]));
  } catch (error) {
    failed.push(`overview:${code(error)}`);
  }
  const labels: Record<string, string> = {};
  // Totals from several requests can share a key; the last one wins so a commit never upserts one row twice.
  const points = new Map<string, RcPoint>();
  for (const spec of RC_SPECS) {
    try {
      const body = (await getJson(`/charts/${spec.chart}?${chartQuery(spec, window, "0")}`)) as ChartBody;
      for (const point of parseChart(body, spec, labels)) points.set(`${point.chart}|${point.dim}|${point.segment}|${point.day}`, point);
    } catch (error) {
      failed.push(`${spec.chart}${spec.segment ? `/${spec.segment}` : ""}${spec.revenueType ? `/${spec.revenueType}` : ""}:${code(error)}`);
    }
  }
  if (failed.length === RC_SPECS.length + 1) throw new RcError(failed[0].split(":")[1] ?? "unavailable");
  return { overview, currency, labels, days: [...points.values()], failed };
}
