import assert from "node:assert/strict";
import test from "node:test";
import { notifySupport, supportAlertText } from "@/lib/business-os/support/notify";
import { buildSupportMail, sendSupportReply, type SupportMail } from "@/lib/business-os/support/send";

const INPUT = { project: "physics", number: 123, to: "ada@example.test", body: "Hello,\r\n\r\nOpen <Billing> & press Cancel.\nIt ends with the period.\n\nPhysics.explained\n" };

test("a reply carries the ticket number in the subject, its own Message-ID and the support Reply-To", () => {
  const mail = buildSupportMail({ ...INPUT, sender: "support@simnetiq.com", id: "abc" });
  assert.equal(mail.from, '"Physics.explained Support" <support@simnetiq.com>');
  assert.equal(mail.to, "ada@example.test");
  assert.equal(mail.replyTo, "support@simnetiq.com");
  assert.equal(mail.subject, "Re: your message to Physics.explained [PX-000123]");
  assert.equal(mail.messageId, "<px-000123.abc@simnetiq.com>");
  assert.equal(mail.text, "Hello,\n\nOpen <Billing> & press Cancel.\nIt ends with the period.\n\nPhysics.explained");
  assert.match(mail.html, /<p[^>]*>Open &lt;Billing&gt; &amp; press Cancel\.<br>It ends with the period\.<\/p>/);
  assert.equal(mail.html.match(/<p /g)?.length, 3);
  assert.notEqual(buildSupportMail({ ...INPUT, sender: "a@b.test" }).messageId, buildSupportMail({ ...INPUT, sender: "a@b.test" }).messageId);
});

test("the sender is SUPPORT_FROM when set, else the SMTP account; a refused mail is reported as failed", async () => {
  const sent: SupportMail[] = [];
  const transport = { sendMail: async (mail: SupportMail) => void sent.push(mail) };
  const first = await sendSupportReply(INPUT, { env: { SMTP_USER: "hello@simnetiq.com", SUPPORT_FROM: "support@simnetiq.com" }, transport });
  assert.equal(first.delivery, "sent");
  assert.equal(first.messageId, sent[0].messageId);
  assert.match(sent[0].from, /<support@simnetiq\.com>$/);
  await sendSupportReply(INPUT, { env: { SMTP_USER: "hello@simnetiq.com" }, transport });
  assert.match(sent[1].from, /<hello@simnetiq\.com>$/);

  const refused = await sendSupportReply(INPUT, { env: { SMTP_USER: "hello@simnetiq.com" }, transport: { sendMail: async () => Promise.reject(new Error("550")) } });
  assert.equal(refused.delivery, "failed");
  assert.ok(refused.messageId);
  assert.deepEqual(await sendSupportReply(INPUT, { env: {}, transport }), { delivery: "failed", messageId: null });
  assert.equal(sent.length, 2);
});

const ALERT = { id: "11111111-1111-4111-8111-111111111111", project: "physics", number: 7, category: "app_problem", plan: null, preview: `The app  closes\nwhen I open a figure. ${"x".repeat(300)}` };

test("the Telegram alert names the ticket, its category and plan, the first 200 characters and a link", () => {
  const lines = supportAlertText(ALERT).split("\n");
  assert.equal(lines[0], "New support ticket PX-000007 (physics)");
  assert.equal(lines[1], "Category: app problem · Plan: none");
  assert.equal(lines[2].length, 200);
  assert.ok(lines[2].startsWith("The app closes when I open a figure."));
  assert.equal(lines[3], "https://simnetiq.com/admin?section=support&ticket=11111111-1111-4111-8111-111111111111");
});

test("owners are told once: a ticket is marked when a chat did not plainly fail, and nothing is marked without Telegram", async () => {
  const marked: string[][] = [];
  const texts: string[] = [];
  const deps = { recipients: async () => ["1", "2"], markNotified: async (ids: string[]) => void marked.push(ids) };
  const second = { ...ALERT, id: "22222222-2222-4222-8222-222222222222", number: 8 };
  const sent = await notifySupport([ALERT, second], {
    ...deps,
    send: async (chat, text) => (texts.push(`${chat}:${text.split("\n")[0]}`), text.includes("PX-000008") ? "failed" : chat === "1" ? "sent" : "ambiguous"),
  });
  assert.equal(sent, 1);
  assert.deepEqual(marked, [[ALERT.id]]);
  assert.equal(texts.length, 4);
  assert.equal(await notifySupport([ALERT], { ...deps, send: null }), 0);
  assert.equal(await notifySupport([ALERT], { ...deps, recipients: async () => [], send: async () => "sent" }), 0);
  assert.equal(marked.length, 1);
});
