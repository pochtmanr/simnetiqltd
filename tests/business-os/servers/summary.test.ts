import assert from "node:assert/strict";
import test from "node:test";
import { summarizeServers } from "@/lib/business-os/servers/load";

test("server summary: servers meant to be off are left out, missing counts as down", () => {
  const summary = summarizeServers([
    { status: "live", expectedOff: false },
    { status: "live", expectedOff: false },
    { status: "warning", expectedOff: false },
    { status: "missing", expectedOff: false },
    { status: "off", expectedOff: true },
    { status: "off", expectedOff: false },
  ]);
  assert.deepEqual(summary, { total: 5, live: 2, warning: 1, down: 1 });
});
