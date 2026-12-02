/** Static knowledge about the fleet: where regions are, first tags, nodes outside Azure. */

export const REGION_FLAGS: Record<string, string> = {
  swedencentral: "🇸🇪",
  polandcentral: "🇵🇱",
  germanywestcentral: "🇩🇪",
  westeurope: "🇳🇱",
  northeurope: "🇮🇪",
  uksouth: "🇬🇧",
  francecentral: "🇫🇷",
  centralus: "🇺🇸",
  eastus: "🇺🇸",
  eastus2: "🇺🇸",
  westus: "🇺🇸",
  westus2: "🇺🇸",
  canadacentral: "🇨🇦",
  mexicocentral: "🇲🇽",
  eastasia: "🇭🇰",
  japaneast: "🇯🇵",
  uaenorth: "🇦🇪",
  israelcentral: "🇮🇱",
};

export function regionFlag(location: string | null): string {
  return (location && REGION_FLAGS[location.toLowerCase()]) || "🌐";
}

/** Tags a server gets the first time it is seen. After that only the owner changes them. */
export function defaultTags(resourceGroup: string): { tags: string[]; expectedOff: boolean } {
  const group = resourceGroup.toLowerCase();
  if (group.startsWith("doppler-vpn-")) return { tags: ["VPN", "Doppler"], expectedOff: false };
  if (group === "doppler-core") return { tags: ["Infra", "Doppler", "Simnetiq"], expectedOff: false };
  if (group === "doppler-win-test") return { tags: ["Test"], expectedOff: true };
  if (group === "il-felix") return { tags: ["Client", "Felix"], expectedOff: false };
  if (group === "monti_group") return { tags: ["Client", "Monti"], expectedOff: false };
  if (group === "formi-core") return { tags: ["Client", "Formi"], expectedOff: false };
  return { tags: [], expectedOff: false };
}

/** Port every Doppler xray node listens on (fleet-wide REALITY layout, first inbound). */
export const VPN_PROBE_PORT = 8443;

export type ExternalServer = { key: string; name: string; location: string | null; flag: string; provider: string | null; host: string; port: number; tags: string[] };

/**
 * Nodes outside Azure, from BUSINESS_OS_EXTRA_SERVERS: a JSON list of
 * {key, name, flag, provider, host, port, tags}. Their host lives only in the env.
 */
export function parseExternalServers(raw: string | undefined): ExternalServer[] {
  if (!raw?.trim()) return [];
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  return list.flatMap((item): ExternalServer[] => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const key = typeof row.key === "string" && /^[a-z0-9-]{1,40}$/.test(row.key) ? row.key : null;
    const host = typeof row.host === "string" && row.host.length <= 255 ? row.host : null;
    const port = typeof row.port === "number" && Number.isInteger(row.port) && row.port > 0 && row.port < 65536 ? row.port : VPN_PROBE_PORT;
    if (!key || !host || typeof row.name !== "string") return [];
    return [
      {
        key,
        name: row.name.slice(0, 120),
        location: typeof row.location === "string" ? row.location.slice(0, 60) : null,
        flag: typeof row.flag === "string" ? row.flag.slice(0, 8) : "🌐",
        provider: typeof row.provider === "string" ? row.provider.slice(0, 60) : null,
        host,
        port,
        tags: Array.isArray(row.tags) ? row.tags.filter((tag): tag is string => typeof tag === "string").slice(0, 8) : ["VPN"],
      },
    ];
  });
}
