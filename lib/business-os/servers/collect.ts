import "server-only";
import { Socket } from "node:net";
import { createSecretClient } from "@/lib/business-os/db/client";
import { azureContext, dailyCosts, listPublicIps, listVms, underDdos, vmMetrics, type AzureContext, type VmMetrics } from "@/lib/business-os/servers/azure";
import { defaultTags, parseExternalServers, regionFlag, VPN_PROBE_PORT } from "@/lib/business-os/servers/inventory";
import { summarizeCosts } from "@/lib/business-os/servers/rules";
import type { CommitResult, FleetItem, ServersDeps, ServersState } from "@/lib/business-os/servers/tick";

/** TCP connect within 4 seconds counts as answering. */
export function probe(host: string, port: number, timeoutMs = 4000): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new Socket();
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
    socket.connect(port, host);
  });
}

/** Runs `work` over `list` with at most `limit` calls in flight. */
async function pool<T, R>(list: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(list.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, list.length) }, async () => {
      while (next < list.length) {
        const index = next++;
        results[index] = await work(list[index]);
      }
    }),
  );
  return results;
}

const EMPTY: VmMetrics = { cpu: [], memFree: [], netIn: null, flowsRate: null, cpuCredits: null };

async function readFleet(context: AzureContext, tagsOf: (key: string) => string[] | null): Promise<{ items: FleetItem[]; complete: boolean }> {
  const [vms, ips] = await Promise.all([listVms(context), listPublicIps(context)]);
  const azureItems = await pool(vms, 6, async (vm): Promise<FleetItem> => {
    const first = defaultTags(vm.resourceGroup);
    const tags = tagsOf(vm.id) ?? first.tags;
    const running = vm.power === "running";
    const mine = ips.filter((ip) => ip.vmId === vm.id);
    // One VM's metrics failing must not hide the rest of the fleet.
    const metrics = running ? await vmMetrics(context, vm.id).catch(() => EMPTY) : EMPTY;
    const ddos = running ? (await Promise.all(mine.map((ip) => underDdos(context, ip.ipId).catch(() => false)))).some(Boolean) : false;
    const address = mine.find((ip) => ip.address)?.address ?? null;
    const probeOk = running && tags.includes("VPN") && address ? await probe(address, VPN_PROBE_PORT) : null;
    return {
      key: vm.id,
      source: "azure",
      name: vm.name,
      size: vm.size,
      power: vm.power,
      ...metrics,
      probeOk,
      ddos,
      resourceGroup: vm.resourceGroup,
      location: vm.location,
      flag: regionFlag(vm.location),
      provider: "Azure",
      tags: first.tags,
      expectedOff: first.expectedOff,
    };
  });

  const external = parseExternalServers(process.env.BUSINESS_OS_EXTRA_SERVERS);
  const externalItems = await Promise.all(
    external.map(async (server): Promise<FleetItem> => ({
      key: `external:${server.key}`,
      source: "external",
      name: server.name,
      size: null,
      power: null,
      ...EMPTY,
      probeOk: await probe(server.host, server.port),
      ddos: false,
      resourceGroup: null,
      location: server.location,
      flag: server.flag,
      provider: server.provider,
      tags: server.tags,
      expectedOff: false,
    })),
  );
  return { items: [...azureItems, ...externalItems], complete: true };
}

async function rpc(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const result = await createSecretClient().schema("business_os").rpc(name, args);
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

export function serversDeps(now: Date, send: ServersDeps["send"]): ServersDeps {
  let context: AzureContext | null = null;
  const azure = async () => (context ??= await azureContext());
  return {
    now,
    send,
    async state() {
      return (await rpc("servers_state")) as ServersState;
    },
    async readFleet(tagsOf) {
      return readFleet(await azure(), tagsOf);
    },
    async readCosts() {
      const today = isoDay(now);
      const lastMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
      const { currency, rows } = await dailyCosts(await azure(), isoDay(lastMonthStart), today);
      return { summary: summarizeCosts(rows, currency, today), days: rows };
    },
    async commit(payload) {
      return (await rpc("servers_commit", { payload })) as CommitResult;
    },
    async markNotified(ids) {
      await rpc("servers_mark_notified", { incident_ids: ids });
    },
    async recipients() {
      const bot = process.env.BUSINESS_OS_TELEGRAM_BOT_ID?.trim();
      return bot ? ((await rpc("servers_recipients", { bot })) as string[]) : [];
    },
  };
}
