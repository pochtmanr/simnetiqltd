import { announcementText, digestText, type Announcement } from "@/lib/business-os/servers/messages";
import {
  costProblem,
  diffIncidents,
  LIMITS,
  serverProblems,
  serverStatus,
  type CostDay,
  type CostSummary,
  type IncidentKind,
  type Known,
  type OpenIncident,
  type Reading,
} from "@/lib/business-os/servers/rules";

/** A reading plus what is stored about the server but not judged by the rules. */
export type FleetItem = Reading & {
  resourceGroup: string | null;
  location: string | null;
  flag: string;
  provider: string | null;
  tags: string[];
  expectedOff: boolean;
};

export type ServersState = {
  servers: (Known & { tags: string[] })[];
  open: OpenIncident[];
  watch: { failures: number; costsAt: string | null; digestOn: string | null; forecast: number | null; lastMonth: number | null } | null;
};

export type CommitResult = { notify: Announcement[] };

export type ServersDeps = {
  now: Date;
  state(): Promise<ServersState>;
  /** Reads every server. `tagsOf` gives the stored tags, so VPN nodes can be probed. */
  readFleet(tagsOf: (key: string) => string[] | null): Promise<{ items: FleetItem[]; complete: boolean }>;
  readCosts(): Promise<{ summary: CostSummary; days: CostDay[] }>;
  commit(payload: Record<string, unknown>): Promise<CommitResult>;
  markNotified(ids: string[]): Promise<void>;
  /** Telegram chats of the owner and admins. */
  recipients(): Promise<string[]>;
  /** Null when Telegram is not configured: incidents are still stored, just not sent. */
  send: ((chatId: string, text: string) => Promise<"sent" | "failed" | "ambiguous">) | null;
};

const COST_EVERY_MS = 6 * 60 * 60 * 1000;
const DIGEST_HOUR = 9;
const DIGEST_ZONE = "Europe/London";

function localDayHour(now: Date): { day: string; hour: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: DIGEST_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

function errorCode(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 120) : "unknown";
}

export async function runServersTick(deps: ServersDeps) {
  const state = await deps.state();
  const known = new Map(state.servers.map((server) => [server.key, server]));
  const holding: { key: string | null; kind: IncidentKind; params: Record<string, string | number> }[] = [];
  const checkedKeys = new Set<string>();
  const payload: Record<string, unknown> = {};
  const errors: string[] = [];

  let fleetOk = true;
  let items: FleetItem[] = [];
  try {
    const fleet = await deps.readFleet((key) => known.get(key)?.tags ?? null);
    items = fleet.items;
    payload.complete = fleet.complete;
    if (fleet.complete) for (const server of state.servers) checkedKeys.add(server.key);
  } catch (error) {
    fleetOk = false;
    errors.push(`fleet:${errorCode(error)}`);
  }

  payload.servers = items.map((item) => {
    const stored = known.get(item.key);
    // First sight: judge it with the defaults it is about to be stored with (e.g. normally off).
    const judged = stored ?? { key: item.key, expectedOff: item.expectedOff, last: null, baseline: null };
    const problems = serverProblems(item, judged);
    checkedKeys.add(item.key);
    for (const problem of problems) holding.push({ key: item.key, ...problem });
    const cpu = item.cpu.filter((value): value is number => value !== null).at(-1) ?? null;
    const memFree = item.memFree.filter((value): value is number => value !== null).at(-1) ?? null;
    return {
      key: item.key,
      source: item.source,
      name: item.name,
      resourceGroup: item.resourceGroup,
      location: item.location,
      flag: item.flag,
      size: item.size,
      provider: item.provider,
      powerState: item.power,
      status: serverStatus(item, judged, problems),
      cpu,
      memFree,
      netIn: item.netIn,
      flowsRate: item.flowsRate,
      cpuCredits: item.cpuCredits,
      probeOk: item.probeOk,
      ddos: item.ddos,
      tags: item.tags,
      expectedOff: item.expectedOff,
    };
  });

  const failures = fleetOk ? 0 : (state.watch?.failures ?? 0) + 1;
  if (failures >= LIMITS.collectorFailures) holding.push({ key: null, kind: "collector", params: {} });

  let costChecked = false;
  let summary: CostSummary | null = null;
  const costsAt = state.watch?.costsAt ? new Date(state.watch.costsAt).getTime() : 0;
  if (fleetOk && deps.now.getTime() - costsAt >= COST_EVERY_MS) {
    try {
      const costs = await deps.readCosts();
      summary = costs.summary;
      costChecked = true;
      payload.costs = {
        currency: summary.currency,
        monthToDate: summary.monthToDate,
        forecast: summary.forecast,
        lastMonth: summary.lastMonth,
        days: costs.days,
      };
      const problem = costProblem(summary);
      if (problem) holding.push({ key: null, ...problem });
    } catch (error) {
      errors.push(`costs:${errorCode(error)}`);
    }
  }

  const diff = diffIncidents(holding, state.open, { keys: checkedKeys, cost: costChecked, collector: true });
  payload.open = diff.open;
  payload.resolve = diff.resolve;
  payload.ok = fleetOk;
  payload.error = errors.length ? errors.join("; ") : null;

  const local = localDayHour(deps.now);
  const digestDue = fleetOk && local.hour >= DIGEST_HOUR && state.watch?.digestOn !== local.day && deps.send !== null;
  if (digestDue) payload.digestOn = local.day;

  const result = await deps.commit(payload);

  let sent = 0;
  const recipients = deps.send ? await deps.recipients() : [];
  if (deps.send && recipients.length) {
    const notified: string[] = [];
    for (const item of result.notify) {
      const text = announcementText(item, deps.now);
      const outcomes = await Promise.all(recipients.map((chat) => deps.send!(chat, text)));
      if (outcomes.some((outcome) => outcome !== "failed")) notified.push(item.id);
      sent += outcomes.filter((outcome) => outcome === "sent").length;
    }
    if (notified.length) await deps.markNotified(notified);

    if (digestDue) {
      const statuses = (payload.servers as { status: string }[]).map((server) => server.status);
      const counted = statuses.filter((status) => status !== "off");
      const stillOpen = [
        ...state.open.filter((item) => !diff.resolve.includes(item.id)).map((item) => ({ server: item.key ? (items.find((x) => x.key === item.key)?.name ?? null) : null, kind: item.kind })),
        ...diff.open.map((item) => ({ server: item.key ? (items.find((x) => x.key === item.key)?.name ?? null) : null, kind: item.kind })),
      ];
      const text = digestText({
        live: counted.filter((status) => status === "live").length,
        total: counted.length,
        open: stillOpen,
        forecast: summary?.forecast ?? state.watch?.forecast ?? null,
        lastMonth: summary?.lastMonth ?? state.watch?.lastMonth ?? null,
      });
      for (const chat of recipients) if ((await deps.send(chat, text)) === "sent") sent += 1;
    }
  }

  return {
    ok: fleetOk,
    servers: items.length,
    opened: diff.open.length,
    resolved: diff.resolve.length,
    costs: costChecked,
    messages: sent,
    error: payload.error,
  };
}
