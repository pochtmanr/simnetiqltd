import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { QueuePane } from "@/components/business-os/admin/support/queue-pane";
import { parseSupportQueue, supportReadUrl } from "@/lib/business-os/support/types";
import { renderToStaticMarkup } from "react-dom/server";
import { bosWrap } from "@/tests/business-os/bos-render";

test("the queue and ticket keep the same project filter, including unscoped Telegram links", () => {
  assert.equal(supportReadUrl({ view: "all" }, null), "/api/business-os/support/queue?view=all");
  assert.equal(supportReadUrl({ id: "ticket" }, null), "/api/business-os/support/ticket?id=ticket");
  assert.equal(supportReadUrl({ view: "answered" }, "smscode"), "/api/business-os/support/queue?view=answered&project=smscode");
  assert.equal(supportReadUrl({ id: "a&b" }, "smscode"), "/api/business-os/support/ticket?id=a%26b&project=smscode");
});

test("a shared inbox identifies each product and exposes failures beyond the first source", () => {
  const names = new Map([["physics", "Physics.explained"], ["smscode", "SMS Code"]]);
  const queue = parseSupportQueue({
    counts: { needs_reply: 2 },
    sources: [{ project: "physics" }, { project: "smscode", lastError: "source_unavailable" }],
    tickets: [...names.keys()].map((project) => ({ id: project, project, number: 12, createdAt: "2026-12-27", email: "user@example.test" })),
  });
  const render = (canWrite: boolean) => renderToStaticMarkup(bosWrap(createElement(QueuePane, {
    names, queue, view: "needs_reply", selected: null, canWrite,
    onView() {}, onOpen() {}, onSynced() {},
  })));
  const html = render(true);
  assert.match(html, /Physics\.explained · PX-000012/);
  assert.match(html, /SMS Code · SC-000012/);
  assert.match(html, /SMS Code · The last sync failed/);
  assert.match(html, /aria-pressed="true"[^>]*>Needs reply 2/);
  assert.match(html, /Sync all projects/);
  assert.doesNotMatch(render(false), /Sync all projects/);
});
