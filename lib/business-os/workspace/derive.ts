import type { BosTranslate } from "@/lib/business-os/t";
import type { AttentionItem, WebProvider } from "@/lib/business-os/web/types";
import { translated, webErrorText } from "@/lib/business-os/web/view";
import { humanize, relativeTime } from "@/lib/business-os/workspace/format";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";
import { describeDataset } from "@/lib/business-os/workspace/sources";
import {
  attentionItems,
  balancesVerified,
  readTrafficReports,
  type FinancialReportView,
  type MoneyMetric,
  type ReportBucket,
} from "@/lib/business-os/workspace/present";

export function primaryReport(data: WorkspaceData): { report: FinancialReportView | null; error: string | null } {
  if (data.company.report || data.company.error) return data.company;
  return data.byProject[0] ?? { report: null, error: null };
}

export function verifiedFor(data: WorkspaceData, basis: string): boolean {
  if ("error" in data.gates) return false;
  return balancesVerified(data.gates.rows, basis);
}

export type SourceState = {
  status: "not_connected" | "off" | "syncing" | "failing" | "degraded" | "synced";
  label: string;
  tone: "muted" | "info" | "bad" | "warn" | "ok";
  lastSuccessAt: string | null;
};

function sourceStateLabel(
  status: SourceState["status"],
  last: string | null,
  t?: BosTranslate,
): string {
  if (!t) {
    if (status === "not_connected") return "Not connected";
    if (status === "off") return "Not switched on";
    if (status === "failing") return last ? `Sync failing · last ${relativeTime(last)}` : "Sync failing";
    if (status === "degraded") return last ? `Some datasets failing · synced ${relativeTime(last)}` : "Some datasets failing";
    if (status === "syncing") return "First sync running";
    return `Synced ${relativeTime(last)}`;
  }
  if (status === "failing" && last) return t("sections.sources.state.failingLast", { when: relativeTime(last, undefined, t) });
  if (status === "degraded" && last) return t("sections.sources.state.degradedLast", { when: relativeTime(last, undefined, t) });
  return t(`sections.sources.state.${status}`, last ? { when: relativeTime(last, undefined, t) } : undefined);
}

/** Where a project's data source stands, in the words the dashboard shows. */
export function sourceStateFor(data: WorkspaceData, slug: string, t?: BosTranslate): SourceState {
  const connection = data.connections.find((row) => row.projectSlug === slug);
  if (!connection) return { status: "not_connected", label: sourceStateLabel("not_connected", null, t), tone: "muted", lastSuccessAt: null };
  if (!connection.enabled) return { status: "off", label: sourceStateLabel("off", null, t), tone: "muted", lastSuccessAt: null };
  const health = "error" in data.health ? undefined : data.health.rows.find((row) => row.connectionId === connection.id);
  const last = health?.lastSuccessAt ?? null;
  // Outage: the source itself cannot be read. Degraded: it answers, but some datasets fail.
  if (health?.status === "outage") {
    return { status: "failing", label: sourceStateLabel("failing", last, t), tone: "bad", lastSuccessAt: last };
  }
  if (health?.status === "degraded") {
    return { status: "degraded", label: sourceStateLabel("degraded", last, t), tone: "warn", lastSuccessAt: last };
  }
  if (!last) return { status: "syncing", label: sourceStateLabel("syncing", null, t), tone: "info", lastSuccessAt: null };
  return { status: "synced", label: sourceStateLabel("synced", last, t), tone: "ok", lastSuccessAt: last };
}

/** Projects whose source has delivered data at least once. */
export function connectedProjects(data: WorkspaceData): string[] {
  return data.projects.filter((project) => sourceStateFor(data, project.slug).lastSuccessAt !== null).map((project) => project.slug);
}

/**
 * Monthly users for one project: Google Analytics active users for the stored
 * period, which counts website visitors, not app users. Null when not imported.
 */
export function mauFor(data: WorkspaceData, slug: string): number | null {
  if ("error" in data.snapshots) return null;
  const report = readTrafficReports(data.snapshots.rows).find(
    (row) => row.project === slug && row.report === "ga4_period_unique_users" && row.availability === "available",
  );
  const value = report?.rows[0]?.active_users;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Monthly users across products. They are separate sites, so adding them does not double-count a visitor of one product. */
export function mauTotal(data: WorkspaceData): { value: number | null; counted: number } {
  const values = data.projects.map((project) => mauFor(data, project.slug)).filter((value): value is number => value !== null);
  return { value: values.length > 0 ? values.reduce((sum, value) => sum + value, 0) : null, counted: values.length };
}

/**
 * Dashboard "Needs attention". A stale snapshot counts only while nothing current (imported or
 * pulled directly from Google) stands for the same project and dataset, and once per pair.
 */
export function attentionFor(data: WorkspaceData, t?: BosTranslate): AttentionItem[] {
  const primary = primaryReport(data);
  const health = "error" in data.health ? [] : data.health.rows;
  const snapshots = "error" in data.snapshots ? [] : data.snapshots.rows;
  const key = (project: string | null, dataset: string) => `${project ?? ""}|${dataset}`;
  const current = new Set(snapshots.filter((row) => row.status === "current").map((row) => key(row.projectSlug, row.dataset)));
  const stale = new Map<string, { project: string | null; dataset: string; label: string; dataAsOf: string | null }>();
  for (const row of snapshots) {
    const id = key(row.projectSlug, row.dataset);
    if (row.status !== "stale" || current.has(id)) continue;
    const seen = stale.get(id);
    if (seen && (seen.dataAsOf ?? "") >= (row.dataAsOf ?? "")) continue;
    stale.set(id, { project: row.projectSlug, dataset: row.dataset, label: describeDataset(row.dataset).label, dataAsOf: row.dataAsOf });
  }
  const web = data.web && !("error" in data.web) ? data.web : null;
  const webFailures = (web?.sites ?? []).flatMap((site) =>
    (["ga4", "gsc"] as WebProvider[]).flatMap((provider) => {
      const configured = provider === "ga4" ? site.ga4PropertyId : site.gscSiteUrl;
      const code = site[provider].lastError;
      if (!site.enabled || !configured || !code) return [];
      const reason = webErrorText(code, { provider, email: web?.serviceAccount ?? null, propertyId: site.ga4PropertyId, siteUrl: site.gscSiteUrl }, t);
      return [{ site: site.slug, label: site.domain, provider, reason }];
    }),
  );
  const unmatched = primary.report?.buckets.reduce((sum, bucket) => sum + bucket.cash.residuals.length, 0) ?? 0;
  return attentionItems({
    t,
    projectName: (slug) =>
      slug === null ? translated(t, "sections.web.company", "Company") : (data.projects.find((project) => project.slug === slug)?.name ?? slug),
    coverage: primary.report?.coverage ?? null,
    exclusions: primary.report?.exclusions ?? [],
    connectedProjects: connectedProjects(data),
    health: health.map((row) => ({
      connectionId: row.connectionId,
      project: data.connections.find((connection) => connection.id === row.connectionId)?.projectSlug ?? null,
      status: row.status,
      lastErrorCode: row.lastErrorCode ? humanize(row.lastErrorCode).toLowerCase() : null,
    })),
    stale: [...stale.values()],
    webFailures,
    unmatchedCount: unmatched,
  });
}

/** Headline metrics for one bucket: GBP when converted, else the only native currency. `limit` is a reason code for `reasonText`. */
export function headlineMetrics(bucket: ReportBucket | null | undefined): { metrics: Record<string, MoneyMetric | null> | null; limit: string | null } {
  if (!bucket) return { metrics: null, limit: null };
  if (bucket.gbp.metrics) return { metrics: bucket.gbp.metrics, limit: null };
  if (bucket.native.length === 1) return { metrics: bucket.native[0]?.metrics ?? null, limit: null };
  if (bucket.native.length > 1) return { metrics: null, limit: "several_currencies" };
  return { metrics: null, limit: bucket.gbp.reason };
}

export type ProjectFigures = { sales: MoneyMetric | null; net: MoneyMetric | null; profit: MoneyMetric | null; limit: string | null };

/** One tracked project's headline figures for the window; null when it has no business_os.projects row. Shared by the board and the project page. */
export function projectFigures(data: WorkspaceData, slug: string): ProjectFigures | null {
  if (!data.projects.some((row) => row.slug === slug)) return null;
  const report = data.byProject.find((item) => item.slug === slug);
  const { metrics, limit } = headlineMetrics(report?.report?.buckets[0]);
  return { sales: metrics?.gross_customer_sales ?? null, net: metrics?.net_proceeds ?? null, profit: metrics?.operating_profit ?? null, limit: limit ?? report?.error ?? null };
}

/** True when any source connection is not healthy, or health could not be read. */
export function sourcesNeedAttention(data: WorkspaceData): boolean {
  if ("error" in data.health) return data.connections.length > 0;
  return data.health.rows.some((row) => row.status !== "ok");
}
