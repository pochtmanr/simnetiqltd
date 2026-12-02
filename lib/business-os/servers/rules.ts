/**
 * Pure rules for the servers tick: from one round of readings plus what was stored
 * last time, decide each server's status and which incidents open or close.
 * No I/O here, so every threshold is covered by tests.
 */

export type IncidentKind = "down" | "ddos" | "flood" | "overload" | "throttle" | "cost" | "collector";
export type Severity = "warning" | "critical";
export type ServerStatus = "live" | "warning" | "down" | "off" | "unknown";

/** One server as read this tick (Azure VM or a node outside Azure). */
export type Reading = {
  key: string;
  source: "azure" | "external";
  name: string;
  size: string | null;
  /** "running", "deallocated", "stopped"… Null outside Azure. */
  power: string | null;
  /** Last three 5-minute points, oldest first; nulls are missing points. */
  cpu: (number | null)[];
  memFree: (number | null)[];
  /** Latest complete 5-minute point. */
  netIn: number | null;
  flowsRate: number | null;
  cpuCredits: number | null;
  /** TCP probe result, or null when the server is not probed. */
  probeOk: boolean | null;
  /** Azure's own "under DDoS attack" flag on any of its public IPs. */
  ddos: boolean;
};

/** What the database remembers about a server. */
export type Known = {
  key: string;
  expectedOff: boolean;
  last: { netIn: number | null; flowsRate: number | null; probeOk: boolean | null } | null;
  baseline: { netIn: number | null; flowsRate: number | null } | null;
};

export type OpenIncident = { id: string; key: string | null; kind: IncidentKind };
export type NewIncident = { key: string | null; kind: IncidentKind; severity: Severity; params: Record<string, string | number> };

export const LIMITS = {
  cpuHigh: 90,
  memFreeLow: 10,
  creditsLow: 20,
  floodFactor: 5,
  /** Below these a 5x jump is still noise (bytes per 5 minutes, new flows per second). */
  floodMinNetIn: 200 * 1024 * 1024,
  floodMinFlows: 200,
  collectorFailures: 3,
  costOverLastMonth: 1.25,
  costSpikeFactor: 2,
  /** A spike under this many dollars a day is not worth a message. */
  costSpikeMin: 5,
} as const;

const SEVERITY: Record<IncidentKind, Severity> = {
  down: "critical",
  ddos: "critical",
  collector: "critical",
  flood: "warning",
  overload: "warning",
  throttle: "warning",
  cost: "warning",
};

function average(values: (number | null)[]): number | null {
  const known = values.filter((value): value is number => typeof value === "number");
  return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
}

/** Burstable (B-series) sizes are the only ones that earn CPU credits; others report 0. */
export function isBurstable(size: string | null): boolean {
  return Boolean(size && /^Standard_B/i.test(size));
}

function overFactor(now: number | null, before: number | null, base: number | null, min: number): boolean {
  if (now === null || before === null || base === null) return false;
  const limit = Math.max(base * LIMITS.floodFactor, min);
  return now > limit && before > limit;
}

/** The incidents that hold for one server right now. */
export function serverProblems(reading: Reading, known: Known | undefined): { kind: IncidentKind; params: Record<string, string | number> }[] {
  const problems: { kind: IncidentKind; params: Record<string, string | number> }[] = [];
  const running = reading.power === null || reading.power === "running";
  const expectedOff = known?.expectedOff ?? false;

  if (!running) {
    if (!expectedOff) problems.push({ kind: "down", params: { reason: "power", power: reading.power ?? "unknown" } });
    return problems;
  }
  // A probe must fail twice in a row before the server counts as down.
  if (reading.probeOk === false && known?.last?.probeOk === false) problems.push({ kind: "down", params: { reason: "probe" } });
  if (reading.ddos) problems.push({ kind: "ddos", params: {} });

  const baseline = known?.baseline ?? null;
  const floodNet = overFactor(reading.netIn, known?.last?.netIn ?? null, baseline?.netIn ?? null, LIMITS.floodMinNetIn);
  const floodFlows = overFactor(reading.flowsRate, known?.last?.flowsRate ?? null, baseline?.flowsRate ?? null, LIMITS.floodMinFlows);
  if (!reading.ddos && (floodNet || floodFlows)) {
    problems.push({ kind: "flood", params: { metric: floodFlows ? "flows" : "traffic", factor: Math.round(ratio(floodFlows ? reading.flowsRate : reading.netIn, floodFlows ? baseline?.flowsRate : baseline?.netIn)) } });
  }

  const cpu = reading.cpu.length >= 3 ? average(reading.cpu) : null;
  const mem = reading.memFree.length >= 3 ? average(reading.memFree) : null;
  if (cpu !== null && cpu > LIMITS.cpuHigh) problems.push({ kind: "overload", params: { metric: "cpu", value: Math.round(cpu) } });
  else if (mem !== null && mem < LIMITS.memFreeLow) problems.push({ kind: "overload", params: { metric: "memory", value: Math.round(mem) } });

  if (isBurstable(reading.size) && reading.cpuCredits !== null && reading.cpuCredits < LIMITS.creditsLow) {
    problems.push({ kind: "throttle", params: { value: Math.round(reading.cpuCredits) } });
  }
  return problems;
}

function ratio(now: number | null | undefined, base: number | null | undefined): number {
  return now && base ? now / base : 0;
}

export function serverStatus(reading: Reading, known: Known | undefined, problems: { kind: IncidentKind }[]): ServerStatus {
  const running = reading.power === null || reading.power === "running";
  if (!running && (known?.expectedOff ?? false)) return "off";
  if (problems.some((problem) => SEVERITY[problem.kind] === "critical")) return "down";
  if (problems.length) return "warning";
  if (reading.source === "external" && reading.probeOk === null) return "unknown";
  return "live";
}

/** Daily cost rows as Azure returns them, already summed per day and resource group. */
export type CostDay = { day: string; resourceGroup: string; amount: number };

export type CostSummary = {
  currency: string;
  monthToDate: number;
  lastMonth: number;
  /** Month-to-date plus the average of the last 7 complete days for each day left. */
  forecast: number;
  /** Resource groups whose last complete day cost more than twice their 7-day average. */
  spikes: { resourceGroup: string; amount: number; average: number }[];
};

function addDays(day: string, delta: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

/**
 * Azure cost data lags by up to a day, so "today" and "yesterday" are partial.
 * The last complete day is the day before yesterday (UTC).
 */
export function summarizeCosts(rows: CostDay[], currency: string, today: string): CostSummary {
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthStart = addDays(monthStart, -1).slice(0, 7) + "-01";
  const complete = addDays(today, -2);
  const sum = (filter: (row: CostDay) => boolean) => rows.filter(filter).reduce((total, row) => total + row.amount, 0);

  const monthToDate = sum((row) => row.day >= monthStart && row.day <= today);
  const lastMonth = sum((row) => row.day >= lastMonthStart && row.day < monthStart);
  const weekStart = addDays(complete, -6);
  const weekly = sum((row) => row.day >= weekStart && row.day <= complete) / 7;
  const daysInMonth = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
  const daysLeft = daysInMonth - Number(today.slice(8, 10));
  // Today is partial: count it as a day left too, minus what has arrived for it already.
  const todaySoFar = sum((row) => row.day === today);
  const forecast = monthToDate - todaySoFar + weekly * (daysLeft + 1);

  const groups = [...new Set(rows.map((row) => row.resourceGroup))];
  const spikes = groups.flatMap((group) => {
    const amount = sum((row) => row.resourceGroup === group && row.day === complete);
    const before = sum((row) => row.resourceGroup === group && row.day >= addDays(complete, -7) && row.day < complete) / 7;
    return amount > LIMITS.costSpikeMin && before > 0 && amount > before * LIMITS.costSpikeFactor ? [{ resourceGroup: group, amount, average: before }] : [];
  });
  return { currency, monthToDate, lastMonth, forecast, spikes };
}

export function costProblem(summary: CostSummary): { kind: "cost"; params: Record<string, string | number> } | null {
  if (summary.lastMonth > 0 && summary.forecast > summary.lastMonth * LIMITS.costOverLastMonth) {
    return { kind: "cost", params: { reason: "forecast", percent: Math.round((summary.forecast / summary.lastMonth - 1) * 100) } };
  }
  const spike = summary.spikes.sort((a, b) => b.amount / b.average - a.amount / a.average)[0];
  if (spike) return { kind: "cost", params: { reason: "spike", group: spike.resourceGroup, factor: Math.round((spike.amount / spike.average) * 10) / 10 } };
  return null;
}

/**
 * Compares what holds now with what is open. Account-wide kinds (cost, collector)
 * are only touched when `checked` says they were evaluated this tick.
 */
export function diffIncidents(
  holding: { key: string | null; kind: IncidentKind; params: Record<string, string | number> }[],
  open: OpenIncident[],
  checked: { keys: Set<string>; cost: boolean; collector: boolean },
): { open: NewIncident[]; resolve: string[] } {
  const id = (key: string | null, kind: IncidentKind) => `${key ?? ""}|${kind}`;
  const now = new Set(holding.map((item) => id(item.key, item.kind)));
  const already = new Set(open.map((item) => id(item.key, item.kind)));
  const evaluated = (item: OpenIncident) =>
    item.key === null ? (item.kind === "cost" ? checked.cost : item.kind === "collector" ? checked.collector : false) : checked.keys.has(item.key);
  return {
    open: holding
      .filter((item) => !already.has(id(item.key, item.kind)))
      .map((item) => ({ key: item.key, kind: item.kind, severity: SEVERITY[item.kind], params: item.params })),
    resolve: open.filter((item) => evaluated(item) && !now.has(id(item.key, item.kind))).map((item) => item.id),
  };
}
