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

export type SizeSpec = { vcpu: number; ramGb: number; arch: "x64" | "arm64"; family: string };

/**
 * Hardware behind every VM size in use, checked against the Resource SKUs API
 * (`az vm list-skus`) on 2026-12-03. Add a size here when a new VM uses one.
 */
const VM_SIZES: Record<string, SizeSpec> = {
  standard_b2ts_v2: { vcpu: 2, ramGb: 1, arch: "x64", family: "B" },
  standard_b2pts_v2: { vcpu: 2, ramGb: 1, arch: "arm64", family: "B" },
  standard_b4als_v2: { vcpu: 4, ramGb: 8, arch: "x64", family: "B" },
  standard_b4s_v2: { vcpu: 4, ramGb: 16, arch: "x64", family: "B" },
  standard_d2as_v5: { vcpu: 2, ramGb: 8, arch: "x64", family: "D" },
  standard_d4s_v5: { vcpu: 4, ramGb: 16, arch: "x64", family: "D" },
  standard_d8s_v5: { vcpu: 8, ramGb: 32, arch: "x64", family: "D" },
  standard_l2s_v4: { vcpu: 2, ramGb: 16, arch: "x64", family: "L" },
};

export function sizeSpec(size: string | null): SizeSpec | null {
  return (size && VM_SIZES[size.toLowerCase()]) || null;
}

/** "Standard_B2pts_v2" → "B2pts v2". */
export function shortSize(size: string): string {
  return size.replace(/^Standard_/i, "").replaceAll("_", " ");
}

/** Role tags in the order the page groups by; a server's group is the first one it carries. */
export const ROLE_TAGS = ["VPN", "Infra", "Client", "Test"] as const;
export type RoleTag = (typeof ROLE_TAGS)[number];

export function isRoleTag(tag: string): tag is RoleTag {
  return (ROLE_TAGS as readonly string[]).includes(tag);
}

export function serverGroup(tags: readonly string[]): RoleTag | "other" {
  return tags.find(isRoleTag) ?? "other";
}
