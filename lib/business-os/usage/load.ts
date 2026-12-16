import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { selectAll, userDb } from "@/lib/business-os/brain/read";
import { createSecretClient } from "@/lib/business-os/db/client";
import { parseUsageDay, parseUsageTop, type UsageDay, type UsageSource } from "@/lib/business-os/usage/types";

type Db = Pick<SupabaseClient, "from">;

/** Days read per product: the last 90 cover two 30-day windows and a chart. */
const DAYS_READ = 90;

const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

/** Every product's usage (or one product's): the last 90 days and the top lists. Before the migration runs the tables do not exist; that reads as an error. */
export async function loadUsageSourcesWith(db: Db, project?: string | null, today = new Date()): Promise<UsageSource[] | { error: string }> {
  const since = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - (DAYS_READ - 1))).toISOString().slice(0, 10);
  const [projects, sources, days] = await Promise.all([
    db.from("projects").select("id, slug"),
    db.from("usage_sources").select("project_id, top, last_run_at, last_ok_at, last_error"),
    selectAll<Record<string, unknown>>(
      (from, to) => db.from("product_usage_daily").select("project_id, day, metrics").gte("day", since).order("project_id").order("day").range(from, to),
      DAYS_READ * 20,
    ),
  ]);
  if (projects.error || sources.error || !days) return { error: "unavailable" };
  const slugById = new Map((projects.data ?? []).map((row) => [String(row.id), String(row.slug)]));
  const byProject = new Map<string, UsageDay[]>();
  for (const row of days) {
    const day = parseUsageDay(String(row.day), row.metrics);
    if (!day) continue;
    const id = String(row.project_id);
    if (!byProject.has(id)) byProject.set(id, []);
    byProject.get(id)!.push(day);
  }
  return (sources.data ?? [])
    .flatMap((row): UsageSource[] => {
      const projectSlug = slugById.get(String(row.project_id));
      if (!projectSlug || (project && projectSlug !== project)) return [];
      return [
        {
          projectSlug,
          days: byProject.get(String(row.project_id)) ?? [],
          top: parseUsageTop(row.top),
          lastRunAt: text(row.last_run_at),
          lastOkAt: text(row.last_ok_at),
          lastError: text(row.last_error),
        },
      ];
    })
    .sort((a, b) => a.projectSlug.localeCompare(b.projectSlug));
}

/** For pages and Ask: the member's client (RLS). */
export async function loadUsageSources(project?: string | null): Promise<UsageSource[] | { error: string }> {
  const db = await userDb();
  return db ? loadUsageSourcesWith(db, project) : { error: "unauthenticated" };
}

/** For MCP tools: the service client. */
export const usageServiceDb = (): Db => createSecretClient().schema("business_os");
