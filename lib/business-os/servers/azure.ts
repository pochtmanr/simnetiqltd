import "server-only";
import type { CostDay } from "@/lib/business-os/servers/rules";

/**
 * Read-only Azure calls for the servers tick, over plain REST. On core-apps the
 * token comes from the VM's managed identity (IMDS); in development set
 * AZURE_ACCESS_TOKEN (from `az account get-access-token`) and AZURE_SUBSCRIPTION_ID.
 */

const ARM = "https://management.azure.com";
const IMDS = "http://169.254.169.254/metadata";

export type AzureContext = { token: string; subscription: string };

async function imds(path: string): Promise<Record<string, unknown>> {
  const response = await fetch(`${IMDS}${path}`, { headers: { Metadata: "true" }, cache: "no-store", signal: AbortSignal.timeout(3000) });
  if (!response.ok) throw new Error(`imds_${response.status}`);
  return (await response.json()) as Record<string, unknown>;
}

export async function azureContext(): Promise<AzureContext> {
  let token = process.env.AZURE_ACCESS_TOKEN?.trim() || "";
  if (!token) {
    const body = await imds("/identity/oauth2/token?api-version=2018-02-01&resource=https%3A%2F%2Fmanagement.azure.com%2F");
    token = typeof body.access_token === "string" ? body.access_token : "";
  }
  let subscription = process.env.AZURE_SUBSCRIPTION_ID?.trim() || "";
  if (!subscription) {
    const body = await imds("/instance/compute?api-version=2021-02-01");
    subscription = typeof body.subscriptionId === "string" ? body.subscriptionId : "";
  }
  if (!token || !subscription) throw new Error("azure_unconfigured");
  return { token, subscription };
}

async function arm(context: AzureContext, path: string, body?: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(`${ARM}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${context.token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`azure_${response.status}`);
  return (await response.json()) as Record<string, unknown>;
}

async function graph(context: AzureContext, query: string): Promise<Record<string, unknown>[]> {
  const body = await arm(context, "/providers/Microsoft.ResourceGraph/resources?api-version=2022-10-01", {
    subscriptions: [context.subscription],
    query,
    options: { $top: 1000 },
  });
  return Array.isArray(body.data) ? (body.data as Record<string, unknown>[]) : [];
}

const text = (value: unknown) => (typeof value === "string" ? value : null);

export type AzureVm = { id: string; name: string; resourceGroup: string; location: string; size: string | null; power: string | null; tags: Record<string, string> };

export async function listVms(context: AzureContext): Promise<AzureVm[]> {
  const rows = await graph(
    context,
    "Resources | where type =~ 'microsoft.compute/virtualmachines' | project id, name, resourceGroup, location, size=tostring(properties.hardwareProfile.vmSize), power=tostring(properties.extended.instanceView.powerState.code), tags",
  );
  return rows.flatMap((row) => {
    const id = text(row.id);
    const name = text(row.name);
    if (!id || !name) return [];
    const power = text(row.power);
    return [
      {
        id: id.toLowerCase(),
        name,
        resourceGroup: text(row.resourceGroup) ?? "",
        location: text(row.location) ?? "",
        size: text(row.size) || null,
        power: power ? power.replace(/^PowerState\//, "") : null,
        tags: row.tags && typeof row.tags === "object" ? (row.tags as Record<string, string>) : {},
      },
    ];
  });
}

/** Public IPs per VM. The address is used only to probe, in memory, and is never stored. */
export async function listPublicIps(context: AzureContext): Promise<{ vmId: string; ipId: string; address: string | null }[]> {
  const rows = await graph(
    context,
    "Resources | where type =~ 'microsoft.network/networkinterfaces' | mv-expand ipc=properties.ipConfigurations | project vmId=tolower(tostring(properties.virtualMachine.id)), ipId=tolower(tostring(ipc.properties.publicIPAddress.id)) | where isnotempty(ipId) and isnotempty(vmId) | join kind=inner (Resources | where type =~ 'microsoft.network/publicipaddresses' | project ipId=tolower(id), address=tostring(properties.ipAddress)) on ipId | project vmId, ipId, address",
  );
  return rows.flatMap((row) => {
    const vmId = text(row.vmId);
    const ipId = text(row.ipId);
    return vmId && ipId ? [{ vmId, ipId, address: text(row.address) || null }] : [];
  });
}

type Point = { timeStamp?: string; average?: number; total?: number; maximum?: number };

function points(body: Record<string, unknown>, metric: string): Point[] {
  const value = Array.isArray(body.value) ? (body.value as Record<string, unknown>[]) : [];
  const entry = value.find((item) => (item.name as { value?: string } | undefined)?.value === metric);
  const series = entry && Array.isArray(entry.timeseries) ? (entry.timeseries as { data?: Point[] }[]) : [];
  return series[0]?.data ?? [];
}

const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** The last complete point: Azure's newest 5-minute bucket is usually still filling. */
function lastComplete(list: Point[], pick: (point: Point) => number | null): number | null {
  const known = list.map(pick).filter((value): value is number => value !== null);
  return known.length >= 2 ? known[known.length - 2] : (known[0] ?? null);
}

export type VmMetrics = { cpu: (number | null)[]; memFree: (number | null)[]; netIn: number | null; flowsRate: number | null; cpuCredits: number | null };

// "Network In" (billable traffic only) is the fallback: on some VMs, vpn-ca for one
// (checked 2026-12-04), Azure returns an empty series for "Network In Total".
const VM_METRICS = ["Percentage CPU", "Available Memory Percentage", "Network In Total", "Network In", "Inbound Flows Maximum Creation Rate", "CPU Credits Remaining"];

export async function vmMetrics(context: AzureContext, vmId: string): Promise<VmMetrics> {
  const names = VM_METRICS.map(encodeURIComponent).join(",");
  const body = await arm(context, `${vmId}/providers/Microsoft.Insights/metrics?api-version=2023-10-01&metricnames=${names}&timespan=PT30M&interval=PT5M&aggregation=Average,Total,Maximum`);
  return metricsFromBody(body);
}

/** Turns an Azure Monitor metrics response into the readings the rules use. */
export function metricsFromBody(body: Record<string, unknown>): VmMetrics {
  const cpu = points(body, "Percentage CPU");
  const mem = points(body, "Available Memory Percentage");
  // Drop the newest (partial) bucket, keep the three before it.
  const lastThree = (list: Point[]) => list.slice(0, -1).slice(-3).map((point) => num(point.average));
  const total = (point: Point) => num(point.total);
  return {
    cpu: lastThree(cpu),
    memFree: lastThree(mem),
    netIn: lastComplete(points(body, "Network In Total"), total) ?? lastComplete(points(body, "Network In"), total),
    flowsRate: lastComplete(points(body, "Inbound Flows Maximum Creation Rate"), (point) => num(point.maximum)),
    cpuCredits: lastComplete(points(body, "CPU Credits Remaining"), (point) => num(point.average) ?? num(point.maximum)),
  };
}

/** Azure's basic DDoS protection sets IfUnderDDoSAttack to 1 while it is mitigating. */
export async function underDdos(context: AzureContext, ipId: string): Promise<boolean> {
  const body = await arm(context, `${ipId}/providers/Microsoft.Insights/metrics?api-version=2023-10-01&metricnames=IfUnderDDoSAttack&timespan=PT15M&interval=PT5M&aggregation=Maximum`);
  return points(body, "IfUnderDDoSAttack").some((point) => (num(point.maximum) ?? 0) > 0);
}

/** Actual cost per day and resource group from `from` to `to` (YYYY-MM-DD, inclusive). */
export async function dailyCosts(context: AzureContext, from: string, to: string): Promise<{ currency: string; rows: CostDay[] }> {
  let path: string | null = `/subscriptions/${context.subscription}/providers/Microsoft.CostManagement/query?api-version=2023-11-01`;
  const request = {
    type: "ActualCost",
    timeframe: "Custom",
    timePeriod: { from: `${from}T00:00:00Z`, to: `${to}T23:59:59Z` },
    dataset: {
      granularity: "Daily",
      aggregation: { totalCost: { name: "Cost", function: "Sum" } },
      grouping: [{ type: "Dimension", name: "ResourceGroupName" }],
    },
  };
  const rows: CostDay[] = [];
  let currency = "USD";
  for (let page = 0; path && page < 10; page += 1) {
    const body = await arm(context, path, request);
    const properties = (body.properties ?? {}) as { columns?: { name: string }[]; rows?: unknown[][]; nextLink?: string | null };
    const columns = (properties.columns ?? []).map((column) => column.name);
    const at = (name: string) => columns.indexOf(name);
    for (const row of properties.rows ?? []) {
      const amount = num(row[at("Cost")]);
      const date = String(row[at("UsageDate")] ?? "");
      if (amount === null || !/^\d{8}$/.test(date)) continue;
      const found = text(row[at("Currency")]);
      if (found && /^[A-Z]{3}$/.test(found)) currency = found;
      rows.push({ day: `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`, resourceGroup: (text(row[at("ResourceGroupName")]) || "(none)").toLowerCase(), amount });
    }
    path = properties.nextLink ? properties.nextLink.replace(ARM, "") : null;
  }
  // Azure can return the same group in two letter cases; one row per day and group.
  const merged = new Map<string, CostDay>();
  for (const row of rows) {
    const key = `${row.day}|${row.resourceGroup}`;
    const seen = merged.get(key);
    merged.set(key, seen ? { ...seen, amount: seen.amount + row.amount } : row);
  }
  return { currency, rows: [...merged.values()] };
}
