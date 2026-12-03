import assert from "node:assert/strict";
import test from "node:test";
import { serverGroup, shortSize, sizeSpec } from "@/lib/business-os/servers/inventory";

test("sizeSpec knows every size in use, ignores case and returns null for the rest", () => {
  assert.deepEqual(sizeSpec("Standard_B2ts_v2"), { vcpu: 2, ramGb: 1, arch: "x64", family: "B" });
  assert.equal(sizeSpec("standard_b2pts_v2")?.arch, "arm64");
  assert.equal(sizeSpec("Standard_D8s_v5")?.ramGb, 32);
  assert.equal(sizeSpec("Standard_L2s_v4")?.ramGb, 16);
  assert.equal(sizeSpec("Standard_Z99"), null);
  assert.equal(sizeSpec(null), null);
});

test("shortSize drops the Standard_ prefix", () => {
  assert.equal(shortSize("Standard_B2pts_v2"), "B2pts v2");
});

test("a server's group is its first role tag", () => {
  assert.equal(serverGroup(["Doppler", "VPN"]), "VPN");
  assert.equal(serverGroup(["Client", "Felix"]), "Client");
  assert.equal(serverGroup(["Felix"]), "other");
});
