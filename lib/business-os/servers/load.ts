import "server-only";
import { selectAll, userDb } from "@/lib/business-os/brain/read";
import type { IncidentKind } from "@/lib/business-os/servers/rules";

export type ServerRow = {
  id: string;
  source: "azure" | "external";
  name: string;
  resourceGroup: string | null;
  location: string | null;
  flag: string;
  size: string | null;
  provider: string | null;
  powerState: string | null;
  status: "live" | "warning" | "down" | "off" | "missing" | "unknown";
  expectedOff: boolean;
  tags: string[];
  cpu: number | null;
  memFree: number | null;
  probeOk: boolean | null;
  lastSeenAt: string | null;
  /** Azure resource id ("/subscriptions/…/virtualMachines/name") for a portal link; null outside Azure. */
  portalPath: string | null;
};

export type IncidentRow = {
  id: string;
  serverId: string | null;
  kind: IncidentKind;
  severity: "warning" | "critical";
  params: Record<string, unknown>;
  openedAt: string;
  resolvedAt: string | null;
};

/** Hourly averages over the last 24 hours, oldest first; null where no sample landed. */
export type ServerSeries = { cpu: (number | null)[]; memFree: (number | null)[]; netIn: (number | null)[] };

export type ServersData =
  | {
      servers: ServerRow[];
      incidents: IncidentRow[];
      series: Record<string, ServerSeries>;
      watch: { lastRunAt: string | null; lastOkAt: string | null; lastError: string | null; costsAt: string | null; currency: string | null; monthToDate: number | null; forecast: number | null; lastMonth: number | null } | null;
      costGroups: { resourceGroup: string; amount: number }[];
    }
  | { error: string };

const num = (value: unknown) => (value === null || value === undefined || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) : null);
const str = (value: unknown) => (typeof value === "string" ? value : null);

const STATUSES = ["live", "warning", "down", "off", "missing", "unknown"] as const;

export async function loadServers(now = new Date()): Promise<ServersData> {
  const db = await userDb();
  if (!db) return { error: "unauthenticated" };
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const monthStart = `${now.toISOString().slice(0, 7)}-01`;
  const [servers, incidents, watch, costs, samples] = await Promise.all([
    db.from("servers").select("id, source, external_key, name, resource_group, location, flag, size, provider, power_state, status, expected_off, tags, cpu, mem_free_pct, probe_ok, last_seen_at").order("name"),
    db.from("server_incidents").select("id, server_id, kind, severity, params, opened_at, resolved_at").order("opened_at", { ascending: false }).limit(200),
    db.from("server_watch").select("last_run_at, last_ok_at, last_error, costs_at, currency, month_to_date, forecast, last_month").maybeSingle(),
    db.from("cloud_costs").select("resource_group, amount").gte("day", monthStart),
    selectAll(
      (from, to) => db.from("server_samples").select("server_id, at, cpu, mem_free_pct, net_in").gte("at", dayAgo.toISOString()).order("at").range(from, to),
      20000,
    ),
  ]);
  if (servers.error || incidents.error || watch.error || costs.error || samples === null) return { error: "unavailable" };

  const series: Record<string, ServerSeries> = {};
  const buckets = new Map<string, { cpu: number[]; mem: number[]; net: number[] }[]>();
  for (const sample of samples as Record<string, unknown>[]) {
    const id = String(sample.server_id);
    const hour = Math.floor((new Date(String(sample.at)).getTime() - dayAgo.getTime()) / 3_600_000);
    if (hour < 0 || hour > 23) continue;
    const list = buckets.get(id) ?? Array.from({ length: 24 }, () => ({ cpu: [], mem: [], net: [] }));
    const cpu = num(sample.cpu);
    const mem = num(sample.mem_free_pct);
    const net = num(sample.net_in);
    if (cpu !== null) list[hour].cpu.push(cpu);
    if (mem !== null) list[hour].mem.push(mem);
    if (net !== null) list[hour].net.push(net);
    buckets.set(id, list);
  }
  const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
  for (const [id, list] of buckets) {
    series[id] = { cpu: list.map((hour) => mean(hour.cpu)), memFree: list.map((hour) => mean(hour.mem)), netIn: list.map((hour) => mean(hour.net)) };
  }

  const groups = new Map<string, number>();
  for (const row of costs.data ?? []) {
    const group = String(row.resource_group);
    groups.set(group, (groups.get(group) ?? 0) + (num(row.amount) ?? 0));
  }

  const w = watch.data;
  return {
    servers: (servers.data ?? []).map((row) => ({
      id: String(row.id),
      source: row.source === "external" ? "external" : "azure",
      name: String(row.name),
      resourceGroup: str(row.resource_group),
      location: str(row.location),
      flag: str(row.flag) ?? "🌐",
      size: str(row.size),
      provider: str(row.provider),
      powerState: str(row.power_state),
      status: (STATUSES as readonly string[]).includes(String(row.status)) ? (row.status as ServerRow["status"]) : "unknown",
      expectedOff: row.expected_off === true,
      tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
      cpu: num(row.cpu),
      memFree: num(row.mem_free_pct),
      probeOk: typeof row.probe_ok === "boolean" ? row.probe_ok : null,
      lastSeenAt: str(row.last_seen_at),
      portalPath: row.source !== "external" && typeof row.external_key === "string" && row.external_key.startsWith("/subscriptions/") ? row.external_key : null,
    })),
    incidents: (incidents.data ?? []).map((row) => ({
      id: String(row.id),
      serverId: str(row.server_id),
      kind: row.kind as IncidentKind,
      severity: row.severity === "critical" ? "critical" : "warning",
      params: row.params && typeof row.params === "object" ? (row.params as Record<string, unknown>) : {},
      openedAt: String(row.opened_at),
      resolvedAt: str(row.resolved_at),
    })),
    series,
    watch: w
      ? {
          lastRunAt: str(w.last_run_at),
          lastOkAt: str(w.last_ok_at),
          lastError: str(w.last_error),
          costsAt: str(w.costs_at),
          currency: str(w.currency),
          monthToDate: num(w.month_to_date),
          forecast: num(w.forecast),
          lastMonth: num(w.last_month),
        }
      : null,
    costGroups: [...groups].map(([resourceGroup, amount]) => ({ resourceGroup, amount })).sort((a, b) => b.amount - a.amount),
  };
}

/** True while any server incident is open: drives the dot on the Servers tab. */
export async function loadServersAlert(): Promise<boolean> {
  const db = await userDb();
  if (!db) return false;
  const result = await db.from("server_incidents").select("id", { count: "exact", head: true }).is("resolved_at", null);
  return !result.error && (result.count ?? 0) > 0;
}

export type ServersSummary =
  | { total: number; live: number; warning: number; down: number; openIncidents: number; critical: number; currency: string | null; monthToDate: number | null; forecast: number | null; lastMonth: number | null }
  | { error: string };

/** Fleet counts for the Dashboard, matching the Servers tab: servers that are off or gone from the cloud ("missing") are left out. */
export function summarizeServers(rows: { status: string; expectedOff: boolean }[]): { total: number; live: number; warning: number; down: number } {
  const watched = rows.filter((row) => row.status !== "off" && row.status !== "missing");
  return {
    total: watched.length,
    live: watched.filter((row) => row.status === "live").length,
    warning: watched.filter((row) => row.status === "warning").length,
    down: watched.filter((row) => row.status === "down").length,
  };
}

/** The Dashboard's server cards: fleet status, open incidents and this month's cloud spend, without the 24-hour samples. */
export async function loadServersSummary(): Promise<ServersSummary> {
  const db = await userDb();
  if (!db) return { error: "unauthenticated" };
  const [servers, incidents, watch] = await Promise.all([
    db.from("servers").select("status, expected_off"),
    db.from("server_incidents").select("severity").is("resolved_at", null).limit(200),
    db.from("server_watch").select("currency, month_to_date, forecast, last_month").maybeSingle(),
  ]);
  if (servers.error || incidents.error || watch.error) return { error: "unavailable" };
  const open = incidents.data ?? [];
  return {
    ...summarizeServers((servers.data ?? []).map((row) => ({ status: String(row.status), expectedOff: row.expected_off === true }))),
    openIncidents: open.length,
    critical: open.filter((row) => row.severity === "critical").length,
    currency: str(watch.data?.currency),
    monthToDate: num(watch.data?.month_to_date),
    forecast: num(watch.data?.forecast),
    lastMonth: num(watch.data?.last_month),
  };
}
