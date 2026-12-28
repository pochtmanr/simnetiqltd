"use client";

import { useState } from "react";
import { businessPost } from "@/components/business-os/business-post";
import { useBosI18n, useBosT } from "@/components/business-os/i18n-provider";
import { STATUS_TONE } from "@/components/business-os/admin/support/queue-pane";
import type { SupportTicketPayload } from "@/components/business-os/admin/support/support";
import { useToast } from "@/components/business-os/ui/overlay";
import { Button, Card, Chip, Input, Notice, Select, StatusPill, Textarea } from "@/components/business-os/ui/primitives";
import { SUPPORT_INSTRUCTION_MAX, SUPPORT_NOTE_MAX, SUPPORT_REPLY_MAX, SUPPORT_SET_STATUSES, ticketNumber, type SupportMessage, type SupportSuggestion } from "@/lib/business-os/support/types";
import { formatDateTime } from "@/lib/business-os/workspace/format";

/** The AI's reading of the ticket: what the user wants, an English rendering when needed, and what the notes do not cover. */
function Brief({ suggestion, kbNotes, aiConfigured }: { suggestion: SupportSuggestion | null; kbNotes: number; aiConfigured: boolean }) {
  const t = useBosT();
  const brief = suggestion?.brief ?? null;
  return (
    <Card pad tone="accent">
      <div className="flex flex-col gap-2">
        <p className="bos-label">{t("sections.support.brief")}</p>
        {!aiConfigured ? <p className="bos-caption">{t("sections.support.aiOff")}</p> : null}
        {kbNotes === 0 ? <Notice tone="warn">{t("sections.support.kbEmpty")}</Notice> : null}
        {suggestion?.status === "failed" ? <Notice tone="bad">{t("sections.support.suggestionFailed", { code: suggestion.error ?? "unknown" })}</Notice> : null}
        {brief ? (
          <>
            <p className="text-sm">{brief.summary}</p>
            {brief.english ? (
              <div>
                <p className="bos-caption">{t("sections.support.briefEnglish")}</p>
                <p className="text-sm whitespace-pre-wrap">{brief.english}</p>
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-1.5">
              {brief.language ? <Chip variant="spec">{brief.language}</Chip> : null}
              <Chip variant="spec">{t(`sections.support.category.${brief.category}`)}</Chip>
              <Chip variant={brief.urgency === "high" ? "role" : "spec"}>{t(`sections.support.urgency.${brief.urgency}`)}</Chip>
              {suggestion?.needsReview ? <StatusPill tone="warn" label={t("sections.support.needsReview")} compact /> : null}
            </div>
          </>
        ) : aiConfigured && suggestion?.status !== "failed" ? (
          <p className="bos-caption">{t("sections.support.noBrief")}</p>
        ) : null}
        {suggestion && suggestion.missingFacts.length > 0 ? (
          <div>
            <p className="bos-caption">{t("sections.support.missingFacts")}</p>
            <ul className="list-disc ps-5 text-sm">
              {suggestion.missingFacts.map((fact) => (
                <li key={fact}>{fact}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {suggestion && suggestion.citations.length > 0 ? <p className="bos-caption">{t("sections.support.citations", { titles: suggestion.citations.join(", ") })}</p> : null}
      </div>
    </Card>
  );
}

function Message({ message }: { message: SupportMessage }) {
  const t = useBosT();
  const { locale } = useBosI18n();
  const label = message.direction === "in" ? t("sections.support.fromUser") : message.direction === "out" ? t("sections.support.fromSupport") : t("sections.support.noteLabel");
  return (
    <li className={message.direction === "in" ? "me-8" : "ms-8"}>
      <Card pad tone={message.direction === "note" ? "accent" : undefined}>
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="bos-label">{label}</span>
            <span className="flex items-center gap-2">
              {message.delivery === "failed" ? <StatusPill tone="bad" label={t("sections.support.notSent")} compact /> : null}
              <span className="bos-caption bos-num">{formatDateTime(message.createdAt, "—", locale)}</span>
            </span>
          </div>
          <p className="text-sm break-words whitespace-pre-wrap">{message.body}</p>
        </div>
      </Card>
    </li>
  );
}

/**
 * The open ticket: its number and status, the brief, the thread with notes, and the composer
 * prefilled with the draft. Nothing is sent until the writer presses Send.
 */
export function ThreadPane({ detail, canWrite, onChanged }: { detail: SupportTicketPayload; canWrite: boolean; onChanged: () => Promise<void> }) {
  const t = useBosT();
  const toast = useToast();
  const { ticket, suggestion } = detail;
  const draft = suggestion?.status === "ready" ? (suggestion.draft ?? "") : "";
  const [reply, setReply] = useState(draft);
  const [instruction, setInstruction] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"send" | "prepare" | "note" | "status" | null>(null);

  async function run(kind: NonNullable<typeof busy>, path: string, body: Record<string, unknown>, done: string, failed: (error: unknown) => string) {
    setBusy(kind);
    const result = await businessPost(`/api/business-os/support/${path}`, { id: ticket.id, ...body });
    if (result.ok) toast(done);
    else toast(failed(result.payload.error), "bad");
    // A refused send is recorded in the thread too, so the ticket is read again either way.
    await onChanged();
    setBusy(null);
    return result.ok;
  }

  const send = () =>
    run("send", "send", { body: reply, suggestionId: suggestion?.status === "ready" ? suggestion.id : null }, t("sections.support.sent"), (error) =>
      error === "sent_not_recorded" ? t("sections.support.sentNotRecorded") : t("sections.support.sendFailed"),
    );
  const prepare = () =>
    run("prepare", "prepare", { instruction }, t("sections.support.regenerated"), (error) => (error === "ai_unconfigured" ? t("sections.support.aiOff") : t("sections.support.regenerateFailed")));
  const addNote = async () => {
    if (await run("note", "note", { body: note }, t("sections.support.noteSaved"), () => t("sections.support.saveFailed"))) setNote("");
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="bos-h3 bos-num">{ticketNumber(ticket.project, ticket.number)}</h2>
          <StatusPill tone={STATUS_TONE[ticket.status]} label={t(`sections.support.status.${ticket.status}`)} />
          <Chip variant="spec">{t(`sections.support.category.${ticket.category}`)}</Chip>
        </div>
        {canWrite ? (
          <Select
            size="sm"
            aria-label={t("sections.support.statusLabel")}
            value={ticket.status}
            disabled={busy !== null}
            onChange={(event) => run("status", "status", { action: "status", status: event.target.value }, t("sections.support.statusSaved"), () => t("sections.support.saveFailed"))}
          >
            {ticket.status === "new" ? <option value="new">{t("sections.support.status.new")}</option> : null}
            {SUPPORT_SET_STATUSES.map((status) => (
              <option key={status} value={status}>
                {t(`sections.support.status.${status}`)}
              </option>
            ))}
          </Select>
        ) : null}
      </div>

      <Brief suggestion={suggestion} kbNotes={detail.kbNotes} aiConfigured={detail.aiConfigured} />

      <ul className="flex flex-col gap-3">
        {detail.messages.map((message) => (
          <Message key={message.id} message={message} />
        ))}
      </ul>

      {canWrite ? (
        <Card pad>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="bos-label" htmlFor="support-reply">
                {t("sections.support.replyLabel", { email: ticket.email })}
              </label>
              {detail.savedReplies.length > 0 ? (
                <Select
                  size="sm"
                  aria-label={t("sections.support.insertSaved")}
                  value=""
                  onChange={(event) => {
                    const saved = detail.savedReplies.find((item) => item.title === event.target.value);
                    if (saved) setReply((current) => (current.trim() ? `${current.trimEnd()}\n\n${saved.body}` : saved.body).slice(0, SUPPORT_REPLY_MAX));
                  }}
                >
                  <option value="">{t("sections.support.insertSaved")}</option>
                  {detail.savedReplies.map((item) => (
                    <option key={item.title} value={item.title}>
                      {item.title}
                    </option>
                  ))}
                </Select>
              ) : null}
            </div>
            <Textarea id="support-reply" rows={10} maxLength={SUPPORT_REPLY_MAX} value={reply} placeholder={t("sections.support.replyPlaceholder")} disabled={busy !== null} onChange={(event) => setReply(event.target.value)} />
            {suggestion?.needsReview && draft && reply === draft ? <p className="bos-caption">{t("sections.support.reviewHint")}</p> : null}
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" disabled={busy !== null || !reply.trim()} onClick={send}>
                {busy === "send" ? t("sections.support.sending") : t("sections.support.send")}
              </Button>
              {draft && reply !== draft ? (
                <Button variant="ghost" disabled={busy !== null} onClick={() => setReply(draft)}>
                  {t("sections.support.useDraft")}
                </Button>
              ) : null}
            </div>
            {detail.aiConfigured ? (
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  size="sm"
                  className="min-w-0 flex-1"
                  aria-label={t("sections.support.instruction")}
                  placeholder={t("sections.support.instruction")}
                  maxLength={SUPPORT_INSTRUCTION_MAX}
                  value={instruction}
                  disabled={busy !== null}
                  onChange={(event) => setInstruction(event.target.value)}
                />
                <Button size="sm" disabled={busy !== null} onClick={prepare}>
                  {busy === "prepare" ? t("sections.support.regenerating") : t("sections.support.regenerate")}
                </Button>
              </div>
            ) : null}
          </div>
        </Card>
      ) : null}

      {canWrite ? (
        <Card pad>
          <div className="flex flex-col gap-2">
            <label className="bos-label" htmlFor="support-note">
              {t("sections.support.addNote")}
            </label>
            <Textarea id="support-note" rows={3} maxLength={SUPPORT_NOTE_MAX} value={note} placeholder={t("sections.support.notePlaceholder")} disabled={busy !== null} onChange={(event) => setNote(event.target.value)} />
            <div>
              <Button size="sm" disabled={busy !== null || !note.trim()} onClick={addNote}>
                {t("sections.support.saveNote")}
              </Button>
            </div>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
