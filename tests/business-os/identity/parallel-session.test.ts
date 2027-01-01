import assert from "node:assert/strict";
import test from "node:test";
import { businessPost, renewSession } from "@/components/business-os/business-post";

test("parallel editor calls share CSRF and renew once, with a fresh attempt after failure", async (t) => {
  let csrf = 0;
  let refreshes = 0;
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (path: string) => {
    if (path.endsWith("/csrf")) {
      csrf++;
      return Response.json({ csrf: "test" });
    }
    if (path.endsWith("/refresh")) {
      refreshes++;
      return Response.json({}, { status: refreshes === 2 ? 401 : 200 });
    }
    requests++;
    return Response.json({}, { status: refreshes === 0 ? 401 : 200 });
  });
  const result = await Promise.all(["options", "get"].map((op) => businessPost("/api/business-os/projects/blog", { op })));
  assert.ok(result.every(({ ok }) => ok));
  assert.equal(requests, 4);
  assert.equal(refreshes, 1);
  assert.equal(csrf, 3);
  assert.equal(await renewSession(), false);
  assert.equal(await renewSession(), true);
});
