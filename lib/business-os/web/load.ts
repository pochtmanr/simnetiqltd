import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { userDb } from "@/lib/business-os/brain/read";
import { createSecretClient } from "@/lib/business-os/db/client";
import { readGoogleSaConfig } from "@/lib/business-os/providers/google-sa";
import type { WebSiteRow } from "@/lib/business-os/web/types";
import type { SnapshotRow } from "@/lib/business-os/workspace/load";

type Db = Pick<SupabaseClient, "from">;

export const WEB_SITE_COLUMNS =
  "id, slug, project_id, domain, ga4_property_id, ga4_measurement_id, gsc_site_url, timezone, enabled, ga4_last_run_at, ga4_last_ok_at, ga4_last_error, gsc_last_run_at, gsc_last_ok_at, gsc_last_error";
export const WEB_SNAPSHOT_COLUMNS = "site_id, report, body, data_as_of, fetched_at";

function text(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** `business_os.web_sites` rows → sites, with the project id swapped for its slug. */
export function parseWebSites(rows: unknown[] | null, projectSlugById: Map<string, string>): WebSiteRow[] {
  return (rows ?? []).flatMap((value) => {
    const row = record(value);
    const id = text(row?.id);
    const slug = text(row?.slug);
    const domain = text(row?.domain);
    if (!row || !id || !slug || !domain) return [];
    const projectId = text(row.project_id);
    return [
      {
        id,
        slug,
        projectSlug: projectId ? (projectSlugById.get(projectId) ?? null) : null,
        domain,
        ga4PropertyId: text(row.ga4_property_id),
        ga4MeasurementId: text(row.ga4_measurement_id),
        gscSiteUrl: text(row.gsc_site_url),
        timezone: text(row.timezone),
        enabled: row.enabled !== false,
        ga4: { lastRunAt: text(row.ga4_last_run_at), lastOkAt: text(row.ga4_last_ok_at), lastError: text(row.ga4_last_error) },
        gsc: { lastRunAt: text(row.gsc_last_run_at), lastOkAt: text(row.gsc_last_ok_at), lastError: text(row.gsc_last_error) },
      },
    ];
  });
}

/** `business_os.web_snapshots` rows of enabled sites as `analytics/<report>` snapshot rows marked `origin: "direct"`. */
export function webSnapshotRows(sites: WebSiteRow[], snapshotRows: unknown[] | null): SnapshotRow[] {
  const siteById = new Map(sites.filter((site) => site.enabled).map((site) => [site.id, site]));
  return (snapshotRows ?? []).flatMap((value): SnapshotRow[] => {
    const row = record(value);
    const site = siteById.get(text(row?.site_id) ?? "");
    const report = text(row?.report);
    const body = record(row?.body);
    if (!site || !report || !body) return [];
    return [
      {
        dataset: `analytics/${report}`,
        snapshotId: text(body.snapshot_id) ?? `web.${site.slug}.${report}`,
        status: "current",
        grain: report.includes("daily") ? "day" : "period",
        timezone: text(body.source_timezone),
        coverage: text(record(body.coverage)?.status),
        dataAsOf: text(row?.data_as_of) ?? text(body.data_as_of),
        projectSlug: site.projectSlug,
        connectionId: null,
        origin: "direct",
        site: site.slug,
        body,
      },
    ];
  });
}

export type WebLoaded = { sites: WebSiteRow[]; rows: SnapshotRow[]; serviceAccount: string | null };

/** Sites and their stored reports. `db` is the member's client (RLS) or, for MCP, the service client. */
export async function loadWebWith(db: Db): Promise<WebLoaded | { error: string }> {
  const [projects, sites, snapshots] = await Promise.all([
    db.from("projects").select("id, slug"),
    db.from("web_sites").select(WEB_SITE_COLUMNS).order("slug"),
    db.from("web_snapshots").select(WEB_SNAPSHOT_COLUMNS),
  ]);
  if (projects.error || sites.error || snapshots.error) return { error: "unavailable" };
  const projectSlugById = new Map((projects.data ?? []).flatMap((row) => (typeof row.id === "string" && typeof row.slug === "string" ? [[row.id, row.slug] as [string, string]] : [])));
  const parsed = parseWebSites(sites.data, projectSlugById);
  return { sites: parsed, rows: webSnapshotRows(parsed, snapshots.data), serviceAccount: readGoogleSaConfig()?.clientEmail ?? null };
}

/** For Ask: the member's client. */
export async function loadWeb(): Promise<WebLoaded | { error: string }> {
  const db = await userDb();
  if (!db) return { error: "unauthenticated" };
  return loadWebWith(db);
}

/** For MCP tools: the service client. */
export async function loadWebService(): Promise<WebLoaded | { error: string }> {
  return loadWebWith(createSecretClient().schema("business_os"));
}
