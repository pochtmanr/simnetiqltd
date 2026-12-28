"use client";

import { useState } from "react";
import { businessPost } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import { useToast } from "@/components/business-os/ui/overlay";
import { Button, Card, Chip, Notice, Skeleton, StatusPill, type Tone } from "@/components/business-os/ui/primitives";
import { SUPPORT_VIEWS, ticketNumber, type SupportQueue, type SupportQueueRow, type SupportStatus, type SupportView } from "@/lib/business-os/support/types";
import { relativeTime } from "@/lib/business-os/workspace/format";

export const STATUS_TONE: Record<SupportStatus, Tone> = { new: "warn", open: "info", answered: "ok", closed: "muted", spam: "muted" };

/** One ticket in the queue: who spoke last and their words, when, and where the ticket stands. */
function QueueRow({ row, current, onOpen }: { row: SupportQueueRow; current: boolean; onOpen: () => void }) {
  const t = useBosT();
  const speaker = row.lastMessageDirection === "out" ? t("sections.support.you") : (row.name ?? row.email);
  return (
    <li style={{ borderTop: "1px solid var(--bos-card-border)" }}>
      <button
        type="button"
        className="flex w-full flex-col gap-1.5 px-4 py-3 text-left"
        style={current ? { background: "var(--bos-accent-soft)" } : undefined}
        aria-current={current ? "true" : undefined}
        onClick={onOpen}
      >
        <span className="flex items-baseline justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2">
            {row.unread ? <span className="inline-block h-2 w-2 flex-none rounded-full" style={{ background: "var(--bos-accent)" }} aria-label={t("sections.support.unreadAria")} /> : null}
            <span className={row.unread ? "truncate text-sm font-semibold" : "truncate text-sm font-medium"}>{row.name ?? row.email}</span>
          </span>
          <span className="bos-caption flex-none">{relativeTime(row.lastMessageAt ?? row.createdAt, undefined, t)}</span>
        </span>
        <span className="bos-caption line-clamp-2 break-words">
          {row.lastMessageDirection === "out" ? `${speaker}: ` : ""}
          {row.lastMessagePreview ?? "—"}
        </span>
        <span className="flex flex-wrap items-center gap-1.5">
          <StatusPill tone={STATUS_TONE[row.status]} label={t(`sections.support.status.${row.status}`)} compact />
          <Chip variant="spec">{t(`sections.support.category.${row.category}`)}</Chip>
          <span className="bos-caption bos-num">{ticketNumber(row.project, row.number)}</span>
        </span>
      </button>
    </li>
  );
}

/** The queue: views by where tickets stand, "Sync now", and the tickets, newest words first. */
export function QueuePane({
  view,
  queue,
  selected,
  canWrite,
  onView,
  onOpen,
  onSynced,
}: {
  view: SupportView;
  queue: SupportQueue | { error: string } | null;
  selected: string | null;
  canWrite: boolean;
  onView: (view: SupportView) => void;
  onOpen: (id: string) => void;
  onSynced: () => void;
}) {
  const t = useBosT();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const loaded = queue && !("error" in queue) ? queue : null;
  const source = loaded?.sources[0] ?? null;

  async function sync() {
    setBusy(true);
    const result = await businessPost("/api/business-os/support/sync", {});
    setBusy(false);
    if (!result.ok) return toast(t("sections.support.syncFailed"), "bad");
    if (result.payload.outcome === "unconfigured") return toast(t("sections.accounts.unconfigured"), "bad");
    toast(t("sections.support.syncDone", { n: String(result.payload.added ?? 0) }));
    onSynced();
  }

  return (
    <Card>
      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <span className="bos-caption">{source ? t("sections.support.synced", { when: relativeTime(source.lastOkAt, undefined, t) }) : t("sections.support.neverSynced")}</span>
          {canWrite ? (
            <Button size="sm" disabled={busy} onClick={sync}>
              {t("sections.support.syncNow")}
            </Button>
          ) : null}
        </div>
        <div className="bos-seg flex-wrap self-start" role="tablist" aria-label={t("sections.support.viewsAria")}>
          {SUPPORT_VIEWS.map((item) => (
            <button key={item} type="button" role="tab" className="bos-seg__item" aria-selected={view === item} onClick={() => onView(item)}>
              {t(`sections.support.views.${item}`)}
              {loaded && item !== "all" && loaded.counts.views[item] > 0 ? ` ${loaded.counts.views[item]}` : ""}
            </button>
          ))}
        </div>
        {source?.lastError ? <Notice tone="bad">{t("sections.support.sourceError")}</Notice> : null}
      </div>
      {!queue ? (
        <div className="flex flex-col gap-3 p-4" aria-busy="true">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-5 w-1/2" />
        </div>
      ) : !loaded ? (
        <div className="p-4">
          <Notice tone="bad">{t("sections.support.loadFailed")}</Notice>
        </div>
      ) : loaded.tickets.length === 0 ? (
        <p className="bos-caption p-4">{t("sections.support.empty")}</p>
      ) : (
        <ul>
          {loaded.tickets.map((row) => (
            <QueueRow key={row.id} row={row} current={row.id === selected} onOpen={() => onOpen(row.id)} />
          ))}
        </ul>
      )}
    </Card>
  );
}
