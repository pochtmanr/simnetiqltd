import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { selectAll, userDb } from "@/lib/business-os/brain/read";
import { createSecretClient } from "@/lib/business-os/db/client";
import { parseAccountRegistration, parseAccountSummary } from "@/lib/business-os/accounts/summary";
import type { AccountRow, AccountSource } from "@/lib/business-os/accounts/types";

type Db = Pick<SupabaseClient, "from">;

/** The most accounts one page or tool call reads. */
export const ACCOUNT_ROW_CAP = 5000;

const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

/** Every product's account figures. Before the migration runs the table does not exist; that reads as an error. */
export async function loadAccountSourcesWith(db: Db): Promise<AccountSource[] | { error: string }> {
  const [projects, sources] = await Promise.all([
    db.from("projects").select("id, slug"),
    db.from("account_sources").select("project_id, summary, registration, last_run_at, last_ok_at, last_error"),
  ]);
  if (projects.error || sources.error) return { error: "unavailable" };
  const slugById = new Map((projects.data ?? []).map((row) => [String(row.id), String(row.slug)]));
  return (sources.data ?? [])
    .flatMap((row): AccountSource[] => {
      const projectSlug = slugById.get(String(row.project_id));
      if (!projectSlug) return [];
      return [
        {
          projectSlug,
          summary: parseAccountSummary(row.summary),
          registration: parseAccountRegistration(row.registration),
          lastRunAt: text(row.last_run_at),
          lastOkAt: text(row.last_ok_at),
          lastError: text(row.last_error),
        },
      ];
    })
    .sort((a, b) => a.projectSlug.localeCompare(b.projectSlug));
}

/** One product's accounts, newest first. */
export async function loadAccountRowsWith(db: Db, projectSlug: string, cap = ACCOUNT_ROW_CAP): Promise<AccountRow[] | { error: string }> {
  const project = await db.from("projects").select("id").eq("slug", projectSlug).maybeSingle();
  if (project.error) return { error: "unavailable" };
  if (!project.data) return [];
  const projectId = String(project.data.id);
  const rows = await selectAll<Record<string, unknown>>(
    (from, to) =>
      db
        .from("product_accounts")
        .select("external_id, email, provider, plan, status, billing_provider, created_at, last_sign_in_at")
        .eq("project_id", projectId)
        .order("created_at", { ascending: false, nullsFirst: false })
        .order("external_id")
        .range(from, to),
    cap,
  );
  if (!rows) return { error: "unavailable" };
  return rows.map((row) => ({
    id: String(row.external_id),
    email: text(row.email),
    provider: text(row.provider),
    plan: text(row.plan),
    status: text(row.status),
    billingProvider: text(row.billing_provider),
    createdAt: text(row.created_at),
    lastSignInAt: text(row.last_sign_in_at),
  }));
}

/** For pages and Ask: the member's client (RLS). */
export async function loadAccountSources(): Promise<AccountSource[] | { error: string }> {
  const db = await userDb();
  return db ? loadAccountSourcesWith(db) : { error: "unauthenticated" };
}

export async function loadAccountRows(projectSlug: string): Promise<AccountRow[] | { error: string }> {
  const db = await userDb();
  return db ? loadAccountRowsWith(db, projectSlug) : { error: "unauthenticated" };
}

/** For MCP tools and the sync: the service client. */
export const accountsServiceDb = (): Db => createSecretClient().schema("business_os");
