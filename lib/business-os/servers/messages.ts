import type { IncidentKind } from "@/lib/business-os/servers/rules";

/**
 * Telegram texts for server incidents and the daily digest. Like reminders, they
 * never carry money amounts: cost is told as a percentage, the figures stay in the app.
 */

export const SERVERS_LINK = "https://simnetiq.com/admin?section=servers";

export type Announcement = {
  id: string;
  event: "opened" | "resolved";
  kind: IncidentKind;
  severity: "warning" | "critical";
  params: Record<string, unknown>;
  server: string | null;
  openedAt: string;
};

function problemText(kind: IncidentKind, params: Record<string, unknown>, server: string): string {
  switch (kind) {
    case "down":
      return params.reason === "power" ? `${server} is not running (Azure says: ${String(params.power)})` : `${server} is not answering on its VPN port (2 checks in a row)`;
    case "ddos":
      return `${server}: Azure reports a DDoS attack on its public IP. Azure's basic protection is filtering it`;
    case "flood":
      return `${server}: possible attack: ${params.metric === "flows" ? "new connections" : "incoming traffic"} at ${String(params.factor)}× its usual peak`;
    case "overload":
      return params.metric === "cpu" ? `${server}: CPU at ${String(params.value)}% for 15 minutes` : `${server}: only ${String(params.value)}% memory free`;
    case "throttle":
      return `${server}: CPU credits almost gone (${String(params.value)} left), Azure will slow it down`;
    case "cost":
      return params.reason === "forecast"
        ? `Azure spend this month is heading ${String(params.percent)}% above last month`
        : `Azure cost for ${String(params.group)} was ${String(params.factor)}× its daily average on the last full day`;
    case "collector":
      return "Server monitoring cannot read Azure (3 tries in a row). Alerts are paused until it can";
  }
}

function minutesSince(iso: string, now: Date): number {
  return Math.max(1, Math.round((now.getTime() - new Date(iso).getTime()) / 60000));
}

export function announcementText(item: Announcement, now: Date): string {
  const server = item.server ?? "Azure";
  const text = problemText(item.kind, item.params, server);
  if (item.event === "opened") return `${item.severity === "critical" ? "🔴" : "🟠"} ${text}.\n${SERVERS_LINK}`;
  const minutes = minutesSince(item.openedAt, now);
  const duration = minutes >= 120 ? `${Math.round(minutes / 60)} h` : `${minutes} min`;
  return `🟢 Resolved after ${duration}: ${text}.`;
}

export function digestText(input: {
  live: number;
  total: number;
  open: { server: string | null; kind: IncidentKind }[];
  forecast: number | null;
  lastMonth: number | null;
}): string {
  const lines = [`Servers: ${input.live}/${input.total} live`];
  if (input.open.length) {
    lines.push(`Open: ${input.open.map((item) => `${item.server ?? "Azure"} ${item.kind}`).join(", ")}`);
  } else {
    lines.push("No open incidents");
  }
  if (input.forecast !== null && input.lastMonth && input.lastMonth > 0) {
    const change = Math.round((input.forecast / input.lastMonth - 1) * 100);
    lines.push(`Azure spend: heading ${change >= 0 ? "+" : ""}${change}% against last month`);
  }
  return `☀️ ${lines.join("\n")}\n${SERVERS_LINK}`;
}
