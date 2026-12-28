import assert from "node:assert/strict";
import test from "node:test";
import { BLOG_OPS, BLOG_PUBLIC_OPS } from "@/lib/business-os/blog/types";
import { callBlog } from "@/lib/business-os/blog/client";
import { assertFinanceWriter, assertStepUp } from "@/lib/business-os/auth/authorize";

test("moderators need writer access to read and a confirmed browser for decisions", () => {
  assert.ok(BLOG_OPS.includes("commentQueue"));
  assert.ok(BLOG_OPS.includes("moderateComment"));
  assert.ok(!BLOG_PUBLIC_OPS.has("commentQueue"));
  assert.ok(BLOG_PUBLIC_OPS.has("moderateComment"));
  assert.throws(() => assertFinanceWriter("read_only"));
  assert.throws(() => assertStepUp("aal1"));
  assert.doesNotThrow(() => { assertFinanceWriter("admin"); assertStepUp("aal2"); });
});

test("a missing confirmation or stale moderation decision cannot appear successful", async () => {
  for (const [status, error, expected] of [[409, "NEEDS_CONFIRM", "step_up_required"], [404, "NOT_FOUND", "not_found"]] as const) {
    const outcome = await callBlog("physics", { op: "moderateComment", id: "test", decision: "approved" }, {
      env: { BLOG_PHYSICS_KEY_ID: "test", BLOG_PHYSICS_SECRET: "test" },
      fetcher: async () => Response.json({ ok: false, error }, { status }),
    });
    assert.ok("error" in outcome);
    assert.equal(outcome.error, expected);
  }
});
