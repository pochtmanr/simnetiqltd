import "server-only";
import { randomUUID } from "node:crypto";
import { ImapFlow } from "imapflow";
import { createSecretClient } from "@/lib/business-os/db/client";
import { DOCUMENTS_BUCKET } from "@/lib/business-os/files/bucket";
import { parseSupportMail, ticketTag, type MailFile, type SupportMailIn } from "@/lib/business-os/support/mailbox-parse";

/**
 * The user's answers by email. Replies go out with Reply-To the support mailbox; every tick
 * looks at the mail that arrived there since the last look, and a mail that answers a ticket
 * (its number in the subject, or a reply to one of our Message-IDs) from the ticket's own
 * address joins the thread and brings the ticket back to the queue. A From line can be
 * forged and a ticket number guessed, so the mail must also prove itself: it refers to one of
 * our Message-IDs (random, known only to who received the reply), or our mail server
 * (named in SUPPORT_MAIL_AUTHSERV) recorded that the sender passed DMARC.
 *
 * The mailbox is opened read-only: nothing is marked read, moved or deleted. Mail that
 * answers no ticket is left alone. The first run only notes where the mailbox ends, so old
 * mail is never imported.
 *
 * On when SUPPORT_IMAP_USER and SUPPORT_IMAP_PASS are set. SUPPORT_IMAP_HOST defaults to the
 * SMTP host with "imap." in front, SUPPORT_IMAP_PORT to 993.
 */

/** A backlog is worked off over several ticks. */
const MAX_PER_RUN = 20;
const MAX_MAIL_BYTES = 30 * 1024 * 1024;

export type MailboxConfig = { host: string; port: number; user: string; pass: string; authserv?: string };

export function mailboxConfig(env: Record<string, string | undefined> = process.env): MailboxConfig | null {
  const user = env.SUPPORT_IMAP_USER?.trim();
  const pass = env.SUPPORT_IMAP_PASS;
  const host = (env.SUPPORT_IMAP_HOST ?? (env.SMTP_HOST ?? "").replace(/^smtp\./i, "imap.")).trim();
  if (!user || !pass || !host) return null;
  return { host, port: Number(env.SUPPORT_IMAP_PORT) || 993, user, pass, authserv: env.SUPPORT_MAIL_AUTHSERV?.trim() || undefined };
}

export type MailboxResult = { outcome: "off" | "started" | "ok" | "failed"; seen: number; added: number; ignored: number; error?: string };

export type MailboxStore = {
  state(): Promise<{ uidValidity: string | null; lastUid: number; failedUid: number | null; failedCount: number } | null>;
  /** `failed_uid` names the mail a failed run stopped at; the count of such runs in a row is kept with it. */
  save(payload: { ok: boolean; error?: string; uid_validity?: string; last_uid?: number; failed_uid?: number }): Promise<void>;
  /** The ticket a mail answers, with the address it was sent from and whether it was found through one of our Message-IDs. */
  ticket(project: string | null, number: number | null, messageIds: string[]): Promise<{ id: string; email: string | null; byReference: boolean } | null>;
  /** Stores files and returns where each was put. */
  upload(ticketId: string, files: MailFile[]): Promise<{ name: string; mime: string; size: number; path: string }[]>;
  remove(paths: string[]): Promise<void>;
  /** Returns false when the mail was already in the thread. */
  record(payload: { ticket_id: string; external_id: string | null; body: string; created_at: string | null; attachments: { name: string; mime: string; size: number; path: string }[] }): Promise<boolean>;
};

/** One mail: added to its ticket, or left alone with the reason. */
export async function takeMail(mail: SupportMailIn | null, store: MailboxStore): Promise<"added" | "unparsed" | "automatic" | "no_ticket" | "other_sender" | "unverified" | "empty" | "duplicate"> {
  if (!mail) return "unparsed";
  if (mail.automatic) return "automatic";
  const tag = ticketTag(mail.subject);
  if (!tag && mail.references.length === 0) return "no_ticket";
  const ticket = await store.ticket(tag?.project ?? null, tag?.number ?? null, mail.references);
  if (!ticket) return "no_ticket";
  // Anyone can type a ticket number into a subject: only the ticket's own address may add to it.
  if (!ticket.email || ticket.email.trim().toLowerCase() !== mail.from) return "other_sender";
  if (!ticket.byReference && !mail.authenticated) return "unverified";
  const skipped = mail.filesSkipped > 0 ? `[${mail.filesSkipped} attached file${mail.filesSkipped === 1 ? " was" : "s were"} not kept: too large or too many]` : "";
  const body = [mail.text, skipped].filter(Boolean).join("\n\n") || (mail.files.length ? "[Attached files, no text]" : "");
  if (!body) return "empty";
  const attachments = mail.files.length ? await store.upload(ticket.id, mail.files) : [];
  const fresh = await store.record({ ticket_id: ticket.id, external_id: mail.messageId, body, created_at: mail.date, attachments }).catch(async (error) => {
    await store.remove(attachments.map((file) => file.path)).catch(() => {});
    throw error;
  });
  if (!fresh) await store.remove(attachments.map((file) => file.path)).catch(() => {});
  return fresh ? "added" : "duplicate";
}

let running: Promise<MailboxResult> | null = null;

/** One look at the mailbox. Calls that overlap share the run in flight. */
export function pollSupportMailbox(store: MailboxStore = mailboxStore(), config: MailboxConfig | null = mailboxConfig()): Promise<MailboxResult> {
  if (!config) return Promise.resolve({ outcome: "off", seen: 0, added: 0, ignored: 0 });
  running ??= runPoll(store, config).finally(() => {
    running = null;
  });
  return running;
}

async function runPoll(store: MailboxStore, config: MailboxConfig): Promise<MailboxResult> {
  const result: MailboxResult = { outcome: "ok", seen: 0, added: 0, ignored: 0 };
  const client = new ImapFlow({ host: config.host, port: config.port, secure: true, auth: { user: config.user, pass: config.pass }, logger: false, socketTimeout: 60_000 });
  // Without a listener a dropped connection is an unhandled 'error' event, which kills the process.
  client.on("error", (error: Error) => console.error("[support] mailbox connection error:", error.message));
  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX", { readOnly: true });
    try {
      const box = client.mailbox;
      if (!box) throw new Error("mailbox_not_open");
      const uidValidity = String(box.uidValidity);
      const newest = Math.max(0, box.uidNext - 1);
      const state = await store.state();
      if (!state || state.uidValidity !== uidValidity) {
        // First run, or the server renumbered the mailbox: start from now.
        await store.save({ ok: true, uid_validity: uidValidity, last_uid: newest });
        return { ...result, outcome: "started" };
      }
      let lastUid = state.lastUid;
      if (newest > lastUid) {
        // Sizes first, bodies one by one: a fetch stream cannot be interleaved with other commands.
        const waiting: { uid: number; size: number }[] = [];
        for await (const message of client.fetch(`${lastUid + 1}:*`, { uid: true, size: true }, { uid: true })) {
          if (message.uid > lastUid) waiting.push({ uid: message.uid, size: message.size ?? 0 });
        }
        waiting.sort((a, b) => a.uid - b.uid);
        for (const { uid, size } of waiting.slice(0, MAX_PER_RUN)) {
          result.seen += 1;
          let taken: Awaited<ReturnType<typeof takeMail>> = "unparsed";
          if (size <= MAX_MAIL_BYTES) {
            const fetched = await client.fetchOne(String(uid), { source: true }, { uid: true });
            // A mail that cannot be parsed must not hold up the ones behind it; a store failure stops the run and is retried.
            const mail = fetched && fetched.source ? await parseSupportMail(fetched.source, config.authserv).catch(() => null) : null;
            try {
              taken = await takeMail(mail, store);
            } catch (error) {
              // The store may be down for a moment, or this one mail may be impossible to store. Stop and try again
              // next run; a mail that stopped three runs in a row is passed over so it cannot hold up the rest.
              if (!(state.failedUid === uid && state.failedCount >= 2)) {
                const reason = error instanceof Error ? error.message : String(error);
                console.error(`[support] mail ${uid} was not stored:`, reason);
                await store.save({ ok: false, error: reason.slice(0, 300), failed_uid: uid }).catch(() => {});
                return { ...result, outcome: "failed", error: "mailbox_unavailable" };
              }
              console.error(`[support] mail ${uid} passed over after repeated failures`);
            }
          }
          if (taken === "added") result.added += 1;
          else result.ignored += 1;
          lastUid = uid;
          await store.save({ ok: true, uid_validity: uidValidity, last_uid: lastUid });
        }
      }
      await store.save({ ok: true, uid_validity: uidValidity, last_uid: lastUid });
      return result;
    } finally {
      lock.release();
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error("[support] mailbox read failed:", reason);
    await store.save({ ok: false, error: reason.slice(0, 300) }).catch(() => {});
    return { ...result, outcome: "failed", error: "mailbox_unavailable" };
  } finally {
    await client.logout().catch(() => {});
  }
}

export function mailboxStore(): MailboxStore {
  const db = () => createSecretClient().schema("business_os");
  const storage = () => createSecretClient().storage.from(DOCUMENTS_BUCKET);
  async function rpc(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    const result = await db().rpc(name, args);
    if (result.error) throw new Error(result.error.message);
    return result.data;
  }
  return {
    async state() {
      const row = (await rpc("support_mailbox_state")) as { uidValidity?: unknown; lastUid?: unknown; failedUid?: unknown; failedCount?: unknown } | null;
      return row ? { uidValidity: row.uidValidity === null || row.uidValidity === undefined ? null : String(row.uidValidity), lastUid: Number(row.lastUid) || 0, failedUid: typeof row.failedUid === "number" ? row.failedUid : null, failedCount: Number(row.failedCount) || 0 } : null;
    },
    async save(payload) {
      await rpc("support_mailbox_save", { payload });
    },
    async ticket(project, number, messageIds) {
      const row = (await rpc("support_mail_ticket", { project_slug: project, ticket_number: number, message_ids: messageIds })) as { id?: unknown; email?: unknown; byReference?: unknown } | null;
      return row && typeof row.id === "string" ? { id: row.id, email: typeof row.email === "string" ? row.email : null, byReference: row.byReference === true } : null;
    },
    async upload(ticketId, files) {
      const stored: { name: string; mime: string; size: number; path: string }[] = [];
      for (const file of files) {
        const path = `support/${ticketId}/${randomUUID()}`;
        const saved = await storage().upload(path, file.bytes, { contentType: file.mime, upsert: false });
        if (saved.error) {
          await storage().remove(stored.map((item) => item.path)).catch(() => {});
          throw new Error("attachment_store_unavailable");
        }
        stored.push({ name: file.name, mime: file.mime, size: file.bytes.byteLength, path });
      }
      return stored;
    },
    async remove(paths) {
      if (paths.length) await storage().remove(paths);
    },
    async record(payload) {
      return (await rpc("support_inbound_record", { payload })) !== null;
    },
  };
}
