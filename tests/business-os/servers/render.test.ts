import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { portalUrl, Servers } from "@/components/business-os/admin/sections/servers";
import type { ServersData } from "@/lib/business-os/servers/load";
import { bosStaticMarkup } from "../bos-render";

const now = new Date().toISOString();

const data: ServersData = {
  servers: [
    { id: "s1", source: "azure", name: "vpn-se", resourceGroup: "doppler-vpn-se", location: "swedencentral", flag: "🇸🇪", size: "Standard_B2ts_v2", provider: "Azure", powerState: "running", status: "live", expectedOff: false, tags: ["VPN", "Doppler"], cpu: 3, memFree: 15, probeOk: true, lastSeenAt: now, portalPath: "/subscriptions/0000/resourcegroups/doppler-vpn-se/providers/microsoft.compute/virtualmachines/vpn-se" },
    { id: "s2", source: "azure", name: "vpn-mx", resourceGroup: "doppler-vpn-mx", location: "mexicocentral", flag: "🇲🇽", size: "Standard_L2s_v4", provider: "Azure", powerState: "running", status: "down", expectedOff: false, tags: ["VPN"], cpu: 1, memFree: 90, probeOk: false, lastSeenAt: now, portalPath: null },
    { id: "s3", source: "azure", name: "win-test", resourceGroup: "doppler-win-test", location: "swedencentral", flag: "🇸🇪", size: "Standard_B4s_v2", provider: "Azure", powerState: "deallocated", status: "off", expectedOff: true, tags: ["Test"], cpu: null, memFree: null, probeOk: null, lastSeenAt: now, portalPath: null },
    { id: "s4", source: "external", name: "doppler-nl", resourceGroup: null, location: "Netherlands", flag: "🇳🇱", size: null, provider: "DigitalCloud", powerState: null, status: "live", expectedOff: false, tags: ["VPN"], cpu: null, memFree: null, probeOk: true, lastSeenAt: now, portalPath: null },
    { id: "s5", source: "azure", name: "vpn-us", resourceGroup: "doppler-vpn-us", location: "centralus", flag: "🇺🇸", size: "Standard_B2pts_v2", provider: "Azure", powerState: "running", status: "live", expectedOff: false, tags: ["VPN", "Doppler"], cpu: 95, memFree: 50, probeOk: true, lastSeenAt: now, portalPath: null },
    { id: "s6", source: "azure", name: "core-apps", resourceGroup: "doppler-core", location: "polandcentral", flag: "🇵🇱", size: "Standard_D4s_v5", provider: "Azure", powerState: "running", status: "live", expectedOff: false, tags: ["Infra", "Doppler"], cpu: 20, memFree: 60, probeOk: null, lastSeenAt: now, portalPath: null },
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
  assert.match(html, /4\/5/, "live count leaves out servers that are normally off");
  assert.match(html, /Not answering on the VPN port/);
  assert.match(html, /heading 40% above last month/);
  assert.match(html, /Ping only/);
  assert.match(html, /Sweden/);
  assert.doesNotMatch(html, /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/, "no IP address on the page");
});

test("servers are grouped by role, with problems first inside a group", async () => {
  const html = await bosStaticMarkup(createElement(Servers, { data, canWrite: true }));
  const at = (text: string) => html.indexOf(text);
  assert.ok(at('aria-label="VPN nodes"') < at('aria-label="Infrastructure"') && at('aria-label="Infrastructure"') < at('aria-label="Test"'), "groups in role order");
  assert.ok(at("vpn-mx") < at("vpn-se") && at("vpn-se") < at("vpn-us"), "down first, then live by name");
  assert.ok(at("core-apps") > at('aria-label="Infrastructure"'), "infra server sits under its group");
  assert.match(html, /1 down/);
  assert.match(html, /All live/);
});

test("rows carry role chips, spec chips from the size map, and coloured load meters", async () => {
  const html = await bosStaticMarkup(createElement(Servers, { data, canWrite: true }));
  assert.match(html, /data-variant="role" data-tone="s2"[^>]*><span>VPN</);
  assert.match(html, /data-variant="spec"[^>]*>.*?<span>2 vCPU<\/span>/);
  assert.match(html, /<span>1 GB<\/span>/);
  assert.match(html, /<span>16 GB<\/span>/, "D4s_v5 and L2s_v4 have 16 GB");
  assert.match(html, /<span>ARM<\/span>/, "B2pts_v2 is ARM");
  assert.equal(html.match(/<span>ARM<\/span>/g)?.length, 1, "only the ARM size gets the chip");
  assert.match(html, /class="bos-meter" data-tone="bad"/, "CPU 95% crosses the alert line");
  assert.match(html, /aria-label="Memory used 85%"/);
  assert.match(html, /aria-label="Actions for vpn-se"/);
});

test("the portal link points at the Azure resource and only exists for Azure servers", () => {
  assert.equal(portalUrl(data.servers[0]), "https://portal.azure.com/#@/resource/subscriptions/0000/resourcegroups/doppler-vpn-se/providers/microsoft.compute/virtualmachines/vpn-se");
  assert.equal(portalUrl(data.servers[3]), null);
});

test("an error or a first run renders a notice instead of crashing", async () => {
  assert.match(await bosStaticMarkup(createElement(Servers, { data: { error: "unavailable" }, canWrite: false })), /could not be loaded/);
  const empty = await bosStaticMarkup(createElement(Servers, { data: { servers: [], incidents: [], series: {}, watch: null, costGroups: [] }, canWrite: false }));
  assert.match(empty, /No servers checked yet/);
});
