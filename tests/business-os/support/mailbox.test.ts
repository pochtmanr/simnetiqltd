import assert from "node:assert/strict";
import test from "node:test";
import { loadSupportCustomer, sendProductReply } from "@/lib/business-os/support/channel";
import { mailboxConfig, takeMail, type MailboxStore } from "@/lib/business-os/support/mailbox";
import { parseSupportMail, ticketTag } from "@/lib/business-os/support/mailbox-parse";
import { runSupportSync, type SupportSyncStore } from "@/lib/business-os/providers/support-sync";
import { parseIncomingMessage, parseIncomingTicket, parseSupportCustomer } from "@/lib/business-os/support/types";

const raw = (headers: string[], body: string) => [...headers, "MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "", body].join("\r\n");
const REPLY = raw(
  ["From: Ada Lovelace <Ada@Example.test>", "To: support@simnetiq.com", "Subject: Re: your message to Physics.explained [PX-000123]", "Message-ID: <user-1@mail.test>", "In-Reply-To: <px-000123.abc@simnetiq.com>", "References: <first@mail.test> <px-000123.abc@simnetiq.com>", "Date: Fri, 01 Jan 2027 10:00:00 +0000"],
  "Thanks, that worked.\r\n\r\nOn Thu, 31 Dec 2026 at 09:00, Physics.explained Support <support@simnetiq.com> wrote:\r\n> Hello,\r\n> Open Billing.\r\n\r\nSent from my iPhone\r\n",
);

test("a mail is read down to the user's own words, who sent it and what it answers", async () => {
  const mail = (await parseSupportMail(REPLY))!;
  assert.equal(mail.from, "ada@example.test");
  assert.equal(mail.text, "Thanks, that worked.");
  assert.equal(mail.messageId, "<user-1@mail.test>");
  assert.deepEqual(mail.references, ["<px-000123.abc@simnetiq.com>", "<first@mail.test>"]);
  assert.equal(mail.date, "2027-01-01T10:00:00.000Z");
  assert.equal(mail.automatic, false);
  assert.equal(mail.authenticated, false);
  assert.deepEqual(mail.files, []);
  assert.equal((await parseSupportMail(raw(["From: a@b.test", "Subject: Out of office", "Auto-Submitted: auto-replied"], "Away.")))?.automatic, true);
  assert.equal((await parseSupportMail(raw(["From: MAILER-DAEMON@mx.test", "Subject: Undelivered"], "Bounce.")))?.automatic, true);
  assert.equal(await parseSupportMail(raw(["Subject: nobody"], "x")), null);
  // Only the topmost Authentication-Results line is ours; a later one came with the mail.
  const auth = (lines: string[], server = "mx.hostinger.com") => parseSupportMail(raw([...lines, "From: a@b.test", "Subject: x"], "Hello there."), server).then((parsed) => parsed?.authenticated);
  assert.equal(await auth(["Authentication-Results: mx.hostinger.com; spf=pass smtp.mailfrom=b.test;\r\n dkim=pass header.d=b.test; dmarc=pass header.from=b.test"]), true);
  assert.equal(await auth(["Authentication-Results: mx.hostinger.com; spf=pass; dmarc=fail", "Authentication-Results: mx.hostinger.com; dmarc=pass"]), false);
  // SPF or DKIM alone say nothing about the From address; a result written by another server, or inside a comment or quotes, is not ours.
  assert.equal(await auth(["Authentication-Results: mx.hostinger.com; spf=pass smtp.mailfrom=evil.test; dkim=pass header.d=evil.test"]), false);
  assert.equal(await auth(["Authentication-Results: forged.test; dmarc=pass"]), false);
  assert.equal(await auth(["Authentication-Results: mx.hostinger.com; dmarc=pass"], ""), false);
  assert.equal(await auth(['Authentication-Results: mx.hostinger.com; spf=pass smtp.mailfrom="x; dmarc=pass"; dkim=none (y; dmarc=pass)']), false);
  // A hostile body: a long run of spaces is cleaned in linear time, a wild date is dropped, NUL never reaches the store.
  const started = Date.now();
  const hostile = (await parseSupportMail(raw(["From: a@b.test", "Subject: x\u0000y", "Date: Fri, 01 Jan 2100 10:00:00 +0000"], `Hi${" ".repeat(90_000)}x\u0000\n${" \t".repeat(40_000)}\nbye`)))!;
  assert.ok(Date.now() - started < 2000);
  assert.equal(hostile.date, null);
  assert.equal(/\u0000/.test(hostile.text + hostile.subject), false);
});

test("attached files are kept with a safe name; signature pictures and oversized files are not", async () => {
  const boundary = "b1";
  const part = (headers: string[], content: string) => [`--${boundary}`, ...headers, "", content].join("\r\n");
  const source = [
    "From: ada@example.test",
    "Subject: [SC-000007] screenshot",
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    part(["Content-Type: text/plain; charset=utf-8"], "See the picture."),
    part(["Content-Type: image/png; name=\"../shot.png\"", "Content-Disposition: attachment; filename=\"../shot.png\"", "Content-Transfer-Encoding: base64"], Buffer.from("png-bytes").toString("base64")),
    part(["Content-Type: application/x-msdownload", "Content-Disposition: attachment", "Content-Transfer-Encoding: base64"], Buffer.from("MZ").toString("base64")),
    `--${boundary}--`,
    "",
  ].join("\r\n");
  const mail = (await parseSupportMail(source))!;
  assert.equal(mail.text, "See the picture.");
  assert.deepEqual(mail.files.map((file) => [file.name, file.mime, Buffer.from(file.bytes).toString()]), [[".. shot.png", "image/png", "png-bytes"], ["file-2", "application/x-msdownload", "MZ"]]);
});

test("the subject tag names a ticket of a registered product only", () => {
  assert.deepEqual(ticketTag("Re: your message to Physics.explained [PX-000123]"), { project: "physics", number: 123 });
  assert.deepEqual(ticketTag("RE: AW: [sc-7] hello"), { project: "smscode", number: 7 });
  assert.deepEqual(ticketTag("[TKT-1] then [VP-000002]"), { project: "visapassage", number: 2 });
  assert.equal(ticketTag("Re: hello [ZZ-000001]"), null);
  assert.equal(ticketTag("no tag"), null);
});

function fakeStore(found: { id: string; email: string | null; byReference?: boolean } | null, fresh = true) {
  const ticket = found ? { byReference: true, ...found } : null;
  const log: string[] = [];
  const recorded: unknown[] = [];
  const store: MailboxStore = {
    state: async () => null,
    save: async () => {},
    ticket: async (project, number, ids) => (log.push(`ticket ${project} ${number} ${ids.length}`), ticket),
    upload: async (id, files) => (log.push(`upload ${files.length}`), files.map((file, index) => ({ name: file.name, mime: file.mime, size: file.bytes.byteLength, path: `support/${id}/${index}` }))),
    remove: async (paths) => void log.push(`remove ${paths.length}`),
    record: async (payload) => (recorded.push(payload), fresh),
  };
  return { store, log, recorded };
}

test("only the ticket's own address adds to it; anything else is left in the mailbox", async () => {
  const mail = (await parseSupportMail(REPLY))!;
  const ok = fakeStore({ id: "T1", email: "ADA@example.test" });
  assert.equal(await takeMail(mail, ok.store), "added");
  assert.deepEqual(ok.recorded, [{ ticket_id: "T1", external_id: "<user-1@mail.test>", body: "Thanks, that worked.", created_at: "2027-01-01T10:00:00.000Z", attachments: [] }]);
  assert.deepEqual(ok.log, ["ticket physics 123 2"]);

  assert.equal(await takeMail(mail, fakeStore({ id: "T1", email: "mallory@example.test" }).store), "other_sender");
  assert.equal(await takeMail(mail, fakeStore({ id: "T1", email: null }).store), "other_sender");
  assert.equal(await takeMail(mail, fakeStore(null).store), "no_ticket");
  assert.equal(await takeMail(mail, fakeStore({ id: "T1", email: "ada@example.test" }, false).store), "duplicate");
  // A guessed number and a forged From line are not enough: the mail must refer to our reply, or the mail server must vouch for the sender.
  assert.equal(await takeMail(mail, fakeStore({ id: "T1", email: "ada@example.test", byReference: false }).store), "unverified");
  assert.equal(await takeMail({ ...mail, authenticated: true }, fakeStore({ id: "T1", email: "ada@example.test", byReference: false }).store), "added");
  assert.equal(await takeMail({ ...mail, automatic: true }, ok.store), "automatic");
  assert.equal(await takeMail({ ...mail, text: "" }, ok.store), "empty");
  assert.equal(await takeMail(null, ok.store), "unparsed");
  const untagged = fakeStore({ id: "T1", email: "ada@example.test" });
  assert.equal(await takeMail({ ...mail, subject: "hello", references: [] }, untagged.store), "no_ticket");
  assert.deepEqual(untagged.log, []);
});

test("files are stored before the message and removed again when the mail was already in the thread", async () => {
  const mail = { ...(await parseSupportMail(REPLY))!, text: "", files: [{ name: "a.png", mime: "image/png", bytes: new Uint8Array([1, 2]) }], filesSkipped: 1 };
  const first = fakeStore({ id: "T1", email: "ada@example.test" });
  assert.equal(await takeMail(mail, first.store), "added");
  assert.deepEqual(first.recorded, [{ ticket_id: "T1", external_id: "<user-1@mail.test>", body: "[1 attached file was not kept: too large or too many]", created_at: "2027-01-01T10:00:00.000Z", attachments: [{ name: "a.png", mime: "image/png", size: 2, path: "support/T1/0" }] }]);
  const again = fakeStore({ id: "T1", email: "ada@example.test" }, false);
  assert.equal(await takeMail(mail, again.store), "duplicate");
  assert.deepEqual(again.log, ["ticket physics 123 2", "upload 1", "remove 1"]);
});

test("the mailbox is off until it has its own login", () => {
  assert.equal(mailboxConfig({ SMTP_HOST: "smtp.hostinger.com", SMTP_USER: "hello@simnetiq.com", SMTP_PASS: "x" }), null);
  assert.deepEqual(mailboxConfig({ SMTP_HOST: "smtp.hostinger.com", SUPPORT_IMAP_USER: "support@simnetiq.com", SUPPORT_IMAP_PASS: "p" }), { host: "imap.hostinger.com", port: 993, user: "support@simnetiq.com", pass: "p", authserv: undefined });
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ENV = { SUPPORT_VISAPASSAGE_TOKEN: "vp-token", SUPPORT_SMSCODE_TOKEN: "sc-token" };

test("a Telegram reply is handed to the product with an id of its own; only the product's word makes it sent", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => (calls.push({ url, init }), json({ delivery: "sent" }))) as typeof fetch;
  assert.deepEqual(await sendProductReply({ project: "visapassage", ticketId: "t:41", body: "Hello" }, { env: ENV, fetcher, id: "m1" }), { delivery: "sent", messageId: "telegram:m1" });
  assert.equal(calls[0].url, "https://visapassage.com/api/internal/business-os/support/reply");
  assert.equal((calls[0].init.headers as Record<string, string>).authorization, "Bearer vp-token");
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { ticket_id: "t:41", message_id: "m1", body: "Hello" });
  const refused = (async () => json({ delivery: "failed", error: "blocked" }, 502)) as typeof fetch;
  assert.deepEqual(await sendProductReply({ project: "visapassage", ticketId: "t:41", body: "Hello" }, { env: ENV, fetcher: refused, id: "m2" }), { delivery: "failed", messageId: "telegram:m2" });
  const down = (async () => Promise.reject(new Error("timeout"))) as typeof fetch;
  assert.equal((await sendProductReply({ project: "visapassage", ticketId: "t:41", body: "Hello" }, { env: ENV, fetcher: down, id: "m3" })).delivery, "failed");
  // No token, or a product without a bot: nothing is asked.
  assert.deepEqual(await sendProductReply({ project: "visapassage", ticketId: "t:41", body: "Hello" }, { env: {}, fetcher }), { delivery: "failed", messageId: null });
  assert.deepEqual(await sendProductReply({ project: "smscode", ticketId: "x", body: "Hello" }, { env: ENV, fetcher }), { delivery: "failed", messageId: null });
  assert.equal(calls.length, 1);
});

test("the customer panel is the product's own words, trimmed; another project's answer is refused", async () => {
  const answer = { project: "smscode", matched: "account", sections: [{ title: "Wallet", rows: [{ label: "Balance", value: 40 }, { label: "Admin", value: "open", href: "javascript:alert(1)" }, { label: "Order", value: "A-17", href: "https://simnetiq.xyz/o/17" }, { label: "", value: "x" }] }, { title: "Empty", rows: [] }] };
  const fetcher = (async (url: string) => (assert.equal(url, "https://simnetiq.xyz/api/internal/business-os/support/customer?ticket_id=req-a"), json(answer))) as typeof fetch;
  assert.deepEqual(await loadSupportCustomer("smscode", "req-a", { env: ENV, fetcher }), {
    matched: "account",
    sections: [{ title: "Wallet", rows: [{ label: "Balance", value: "40", href: null }, { label: "Admin", value: "open", href: null }, { label: "Order", value: "A-17", href: "https://simnetiq.xyz/o/17" }] }],
  });
  assert.equal(await loadSupportCustomer("smscode", "req-a", { env: ENV, fetcher: (async () => json({ ...answer, project: "physics" })) as typeof fetch }), null);
  assert.equal(await loadSupportCustomer("smscode", "req-a", { env: ENV, fetcher: (async () => json({}, 404)) as typeof fetch }), null);
  assert.equal(await loadSupportCustomer("physics", "x", { env: { ACCOUNTS_PHYSICS_TOKEN: "t" }, fetcher }), null);
  assert.equal(parseSupportCustomer({ sections: "no" }), null);
});

test("tickets of the new kinds parse: no number, no address on Telegram, the product's own categories, history and facts", () => {
  const row = { id: "t:41", created_at: "2026-12-30T08:00:00Z", email: null, name: "Eve", category: "telegram", message: "Hi", source: "telegram", channel: "telegram", status: "closed", history: [{ direction: "out", body: " Done ", created_at: "2026-12-30T09:00:00Z" }, { direction: "note", body: "x", created_at: "2026-12-30T09:00:00Z" }, { direction: "in", body: "ok", created_at: "soon" }], context: { telegram_username: "eve", telegram_id: 5, empty: "", deep: {} } };
  const ticket = parseIncomingTicket(row, "visapassage")!;
  assert.equal("number" in ticket, false);
  assert.deepEqual([ticket.email, ticket.channel, ticket.status, ticket.category], [null, "telegram", "closed", "telegram"]);
  assert.deepEqual(ticket.history, [{ direction: "out", body: "Done", created_at: "2026-12-30T09:00:00Z" }]);
  assert.deepEqual(ticket.context, { telegram_username: "eve", telegram_id: "5" });
  assert.equal(parseIncomingTicket({ ...row, category: "coins" }, "visapassage")?.category, "other");
  assert.equal(parseIncomingTicket({ ...row, category: "coins", channel: "email", email: "a@b.test", source: "android" }, "smscode")?.category, "coins");
  assert.equal(parseIncomingTicket({ ...row, status: "open" }, "visapassage")?.status, undefined);
  assert.deepEqual(parseIncomingMessage({ id: 901, ticket_id: "t:41", created_at: "2026-12-31T09:00:00Z", direction: "in", body: " Any news? ", media: null }), { id: "901", ticket_id: "t:41", created_at: "2026-12-31T09:00:00Z", body: "Any news?" });
  assert.equal(parseIncomingMessage({ id: "1", ticket_id: "t:41", created_at: "2026-12-31T09:00:00Z", direction: "out", body: "x" }), null);
});

test("after a product's tickets, its users' later messages are pulled from the stored messages cursor", async () => {
  const asked: string[] = [];
  const committed: unknown[] = [];
  const store: SupportSyncStore = {
    state: async () => ({ visapassage: { lastRunAt: null, cursor: "2026-12-30T00:00:00Z", messagesCursor: "2026-12-30T05:00:00Z" } }),
    commit: async (payload) => (committed.push(payload), 0),
    commitMessages: async (payload) => (committed.push(payload), payload.messages.length),
  };
  const fetcher = (async (url: string) => {
    asked.push(url);
    return url.includes("/support/messages") ? json({ project: "visapassage", next: null, messages: [{ id: "901", ticket_id: "t:41", created_at: "2026-12-31T09:00:00Z", body: "Any news?" }, { id: "bad" }] }) : json({ project: "visapassage", next: null, tickets: [] });
  }) as typeof fetch;
  const result = await runSupportSync(store, { env: { SUPPORT_VISAPASSAGE_TOKEN: "t" }, fetcher, force: true });
  assert.deepEqual(result, { outcome: "ok", projects: { visapassage: "ok" }, added: 0, skipped: 1, messages: 1 });
  assert.deepEqual(asked, ["https://visapassage.com/api/internal/business-os/support?after=2026-12-30T00%3A00%3A00Z&limit=200", "https://visapassage.com/api/internal/business-os/support/messages?after=2026-12-30T05%3A00%3A00Z&limit=200"]);
  assert.deepEqual(committed, [{ project: "visapassage", ok: true, tickets: [] }, { project: "visapassage", messages: [{ id: "901", ticket_id: "t:41", created_at: "2026-12-31T09:00:00Z", body: "Any news?" }] }]);
});
