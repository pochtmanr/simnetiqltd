"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { businessGet, businessPost } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import { CustomerPane } from "@/components/business-os/admin/support/customer-pane";
import { QueuePane } from "@/components/business-os/admin/support/queue-pane";
import { ThreadPane } from "@/components/business-os/admin/support/thread-pane";
import { Card, Notice, Skeleton } from "@/components/business-os/ui/primitives";
import type { SupportCounts, SupportQueue, SupportTicketDetail, SupportView } from "@/lib/business-os/support/types";

/** What the ticket route returns: the ticket with its product's saved replies and whether drafts can be made. */
export type SupportTicketPayload = SupportTicketDetail & { savedReplies: { title: string; body: string }[]; kbNotes: number; aiConfigured: boolean };

type Opened = { id: string; detail: SupportTicketPayload } | { id: string; error: string } | null;

/**
 * The Support section: the queue, the open ticket's thread with its AI brief and reply composer,
 * and what is known about the sender. On a phone the queue and the ticket take turns.
 */
export function Support({ counts, canWrite, isOwner }: { counts: SupportCounts | null; canWrite: boolean; isOwner: boolean }) {
  const t = useBosT();
  const router = useRouter();
  const [view, setView] = useState<SupportView>("needs_reply");
  const [queue, setQueue] = useState<SupportQueue | { error: string } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened>(null);

  const loadQueue = useCallback(async (next: SupportView) => {
    const response = await businessGet(`/api/business-os/support/queue?view=${next}`, { cache: "no-store" }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as { result?: SupportQueue } | null;
    setQueue(response?.ok && body?.result ? body.result : { error: "unavailable" });
  }, []);

  const loadTicket = useCallback(async (id: string) => {
    const response = await businessGet(`/api/business-os/support/ticket?id=${encodeURIComponent(id)}`, { cache: "no-store" }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as { result?: SupportTicketPayload; error?: string } | null;
    const detail = response?.ok && body?.result ? body.result : null;
    setOpened(detail ? { id, detail } : { id, error: body?.error ?? "unavailable" });
    return detail;
  }, []);

  useEffect(() => {
    void loadQueue(view);
  }, [loadQueue, view]);

  // A link from Telegram opens its ticket.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("ticket");
    if (id) setSelected(id);
  }, []);

  useEffect(() => {
    if (!selected) return;
    let live = true;
    void loadTicket(selected).then(async (detail) => {
      if (!live || !detail || !canWrite || (detail.ticket.seenAt && detail.ticket.status !== "new")) return;
      const seen = await businessPost("/api/business-os/support/status", { id: selected, action: "seen" });
      if (!live || !seen.ok) return;
      void loadQueue(view);
      // The side menu's unread count comes from the server render.
      router.refresh();
    });
    return () => {
      live = false;
    };
    // The view is read when the ticket opens, not watched: changing tabs must not reload the ticket.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, canWrite, loadTicket, loadQueue, router]);

  /** After a reply, note, status change or new draft: read the ticket and the queue again. */
  const changed = useCallback(async () => {
    if (selected) await loadTicket(selected);
    await loadQueue(view);
    router.refresh();
  }, [selected, view, loadTicket, loadQueue, router]);

  if (!counts) return <Notice>{t("sections.support.notReady")}</Notice>;
  const current = opened && opened.id === selected ? opened : null;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(260px,340px)_minmax(0,1fr)] xl:grid-cols-[minmax(260px,340px)_minmax(0,1fr)_300px]">
      <div className={selected ? "hidden lg:block" : undefined}>
        <QueuePane
          view={view}
          queue={queue}
          selected={selected}
          canWrite={canWrite}
          onView={(next) => {
            setQueue(null);
            setView(next);
          }}
          onOpen={setSelected}
          onSynced={() => loadQueue(view)}
        />
      </div>
      {!selected ? (
        <Card pad className="hidden lg:block xl:col-span-2">
          <p className="bos-caption">{t("sections.support.pick")}</p>
        </Card>
      ) : !current ? (
        <Card pad className="xl:col-span-2">
          <div className="flex flex-col gap-3" aria-busy="true">
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-24 w-full" />
          </div>
        </Card>
      ) : "error" in current ? (
        <div className="flex flex-col gap-3 xl:col-span-2">
          <BackLink onBack={() => setSelected(null)} />
          <Notice tone="bad">{t("sections.support.loadFailed")}</Notice>
        </div>
      ) : (
        <>
          <div className="flex min-w-0 flex-col gap-3">
            <BackLink onBack={() => setSelected(null)} />
            <ThreadPane key={`${current.detail.ticket.id}:${current.detail.suggestion?.id ?? ""}`} detail={current.detail} canWrite={canWrite} onChanged={changed} />
          </div>
          <div className="lg:col-start-2 xl:col-start-3">
            <CustomerPane detail={current.detail} isOwner={isOwner} onOpen={setSelected} />
          </div>
        </>
      )}
    </div>
  );
}

function BackLink({ onBack }: { onBack: () => void }) {
  const t = useBosT();
  return (
    <button type="button" className="bos-link self-start text-sm lg:hidden" onClick={onBack}>
      {t("sections.support.back")}
    </button>
  );
}
