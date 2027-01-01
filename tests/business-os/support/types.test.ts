import assert from "node:assert/strict";
import test from "node:test";
import { parseIncomingTicket, parseSupportQueue, parseSupportTicket, supportAskText, ticketNumber } from "@/lib/business-os/support/types";

const ROW = {
  id: "11111111-1111-4111-8111-111111111111",
  number: 123,
  created_at: "2026-12-28T10:00:00.123456+00:00",
  user_id: "22222222-2222-4222-8222-222222222222",
  email: "ada@example.test",
  name: "Ada",
  category: "billing",
  message: "  I was charged twice.  ",
  locale: "en",
  source: "ios",
  page_url: null,
  app_version: "1.4.0 (52)",
  os_version: "iOS 19.2",
  device: "iPhone17,1",
  plan: "pro",
  billing_provider: "apple",
};

test("ticket numbers carry the product prefix and six digits", () => {
  assert.equal(ticketNumber("physics", 123), "PX-000123");
  assert.equal(ticketNumber("physics", 1234567), "PX-1234567");
  assert.equal(ticketNumber("doppler", 7), "DO-000007");
});

test("an incoming ticket is trimmed; an unknown category reads as other", () => {
  assert.deepEqual(parseIncomingTicket(ROW, "physics"), { ...ROW, message: "I was charged twice.", account_id: null, channel: "email", history: [], context: {} });
  assert.equal(parseIncomingTicket({ ...ROW, category: "feature_request" }, "physics")?.category, "other");
  assert.equal(parseIncomingTicket({ ...ROW, category: undefined })?.category, "other");
  assert.equal(parseIncomingTicket({ ...ROW, user_id: null, name: "", plan: null })?.name, null);
});

test("a row that cannot be a ticket is rejected, not guessed at", () => {
  for (const bad of [
    null,
    "ticket",
    { ...ROW, id: "" },
    { ...ROW, id: "x".repeat(81) },
    { ...ROW, number: "123" },
    { ...ROW, number: 1.5 },
    { ...ROW, created_at: "yesterday" },
    { ...ROW, email: "nobody" },
    { ...ROW, message: "   " },
    { ...ROW, source: "fax" },
    { ...ROW, channel: "sms" },
  ]) {
    assert.equal(parseIncomingTicket(bad), null, JSON.stringify(bad));
  }
});

test("the queue reads counts per view and skips malformed tickets", () => {
  const queue = parseSupportQueue({
    counts: { needs_reply: 2, answered: 1, closed: 0, spam: 0, all: 3, unread: 1 },
    byProject: { physics: { open: 2, unread: 1 } },
    sources: [{ project: "physics", lastOkAt: "2026-12-28T10:00:00Z" }, { nope: true }],
    tickets: [
      { id: "a", project: "physics", number: 1, createdAt: "2026-12-28T10:00:00Z", email: "a@example.test", category: "weird", status: "new", unread: true, lastMessageDirection: "in", lastMessagePreview: "Hello" },
      { id: "b", project: "physics" },
    ],
  });
  assert.equal(queue.counts.views.needs_reply, 2);
  assert.equal(queue.counts.unread, 1);
  assert.deepEqual(queue.counts.byProject, { physics: { open: 2, unread: 1 } });
  assert.equal(queue.sources.length, 1);
  assert.deepEqual(queue.tickets.map((ticket) => [ticket.id, ticket.category, ticket.unread]), [["a", "weird", true]]);
  assert.deepEqual(parseSupportQueue(null).tickets, []);
  assert.equal(parseSupportTicket({ ticket: { id: "a" } }), null);
});

test("Ask is told only about products with tickets waiting", () => {
  const counts = parseSupportQueue({ counts: {}, byProject: { physics: { open: 3, unread: 1 }, doppler: { open: 0, unread: 0 } } }).counts;
  assert.equal(supportAskText(counts), "Support for physics: 3 tickets waiting for a reply, 1 not opened yet.");
  assert.equal(supportAskText(parseSupportQueue({}).counts), "");
});
