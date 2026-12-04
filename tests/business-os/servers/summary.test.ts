import assert from "node:assert/strict";
import test from "node:test";
import { summarizeServers } from "@/lib/business-os/servers/load";

test("server summary: off and missing (deleted) servers are left out, as on the Servers tab", () => {
  const summary = summarizeServers([
    { status: "live", expectedOff: false },
    { status: "live", expectedOff: false },
    { status: "warning", expectedOff: false },
    { status: "missing", expectedOff: false },
    { status: "off", expectedOff: true },
    { status: "off", expectedOff: false },
  ]);
  assert.deepEqual(summary, { total: 3, live: 2, warning: 1, down: 0 });
});
