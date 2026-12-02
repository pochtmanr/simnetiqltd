import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { Servers } from "@/components/business-os/admin/sections/servers";
import type { ServersData } from "@/lib/business-os/servers/load";
import { bosStaticMarkup } from "../bos-render";

const now = new Date().toISOString();

const data: ServersData = {
  servers: [
    { id: "s1", source: "azure", name: "vpn-se", resourceGroup: "doppler-vpn-se", location: "swedencentral", flag: "🇸🇪", size: "Standard_B2ts_v2", provider: "Azure", powerState: "running", status: "live", expectedOff: false, tags: ["VPN", "Doppler"], cpu: 3, memFree: 15, probeOk: true, lastSeenAt: now },
    { id: "s2", source: "azure", name: "vpn-mx", resourceGroup: "doppler-vpn-mx", location: "mexicocentral", flag: "🇲🇽", size: "Standard_L2s_v4", provider: "Azure", powerState: "running", status: "down", expectedOff: false, tags: ["VPN"], cpu: 1, memFree: 90, probeOk: false, lastSeenAt: now },
    { id: "s3", source: "azure", name: "win-test", resourceGroup: "doppler-win-test", location: "swedencentral", flag: "🇸🇪", size: "Standard_B4s_v2", provider: "Azure", powerState: "deallocated", status: "off", expectedOff: true, tags: ["Test"], cpu: null, memFree: null, probeOk: null, lastSeenAt: now },
    { id: "s4", source: "external", name: "doppler-nl", resourceGroup: null, location: "Netherlands", flag: "🇳🇱", size: null, provider: "DigitalCloud", powerState: null, status: "live", expectedOff: false, tags: ["VPN"], cpu: null, memFree: null, probeOk: true, lastSeenAt: now },
  ],
  incidents: [
    { id: "i1", serverId: "s2", kind: "down", severity: "critical", params: { reason: "probe" }, openedAt: now, resolvedAt: null },
    { id: "i2", serverId: null, kind: "cost", severity: "warning", params: { reason: "forecast", percent: 40 }, openedAt: now, resolvedAt: null },
  ],
  series: { s1: { cpu: Array(24).fill(3), memFree: Array(24).fill(15), netIn: Array.from({ length: 24 }, (_, i) => 1e7 + i * 1e6) } },
  watch: { lastRunAt: now, lastOkAt: now, lastError: null, costsAt: now, currency: "USD", monthToDate: 77.74, forecast: 2507.12, lastMonth: 2210.77 },
  costGroups: [{ resourceGroup: "monti_group", amount: 30.1 }, { resourceGroup: "doppler-core", amount: 17.2 }],
};

test("the servers page lists every server, open incidents, live count and spend", async () => {
  const html = await bosStaticMarkup(createElement(Servers, { data, canWrite: true }));
  for (const name of ["vpn-se", "vpn-mx", "win-test", "doppler-nl", "monti_group"]) assert.match(html, new RegExp(name));
  assert.match(html, /2\/3/, "live count leaves out servers that are normally off");
  assert.match(html, /Not answering on the VPN port/);
  assert.match(html, /heading 40% above last month/);
  assert.match(html, /Ping only/);
  assert.match(html, /Sweden/);
  assert.doesNotMatch(html, /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/, "no IP address on the page");
});

test("an error or a first run renders a notice instead of crashing", async () => {
  assert.match(await bosStaticMarkup(createElement(Servers, { data: { error: "unavailable" }, canWrite: false })), /could not be loaded/);
  const empty = await bosStaticMarkup(createElement(Servers, { data: { servers: [], incidents: [], series: {}, watch: null, costGroups: [] }, canWrite: false }));
  assert.match(empty, /No servers checked yet/);
});
