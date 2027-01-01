"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { businessGet, businessPost } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import { CustomerPane } from "@/components/business-os/admin/support/customer-pane";
import { QueuePane } from "@/components/business-os/admin/support/queue-pane";
import { ThreadPane } from "@/components/business-os/admin/support/thread-pane";
import { Card, Notice, Skeleton } from "@/components/business-os/ui/primitives";
import { supportReadUrl, type SupportCounts, type SupportQueue, type SupportSort, type SupportTicketDetail, type SupportView } from "@/lib/business-os/support/types";

/** What the ticket route returns: the ticket with its product's saved replies and whether drafts can be made. */
export type SupportTicketPayload = SupportTicketDetail & { savedReplies: { title: string; body: string }[]; kbNotes: number; aiConfigured: boolean };

type Opened = { id: string; detail: SupportTicketPayload } | { id: string; error: string } | null;

/**
 * The Support section: the queue, the open ticket's thread with its AI brief and reply composer,
 * and what is known about the sender. On a phone the queue and the ticket take turns.
 */
export function Support({
  counts,
  canWrite,
  isOwner,
  project,
  projects,
}: {
  counts: SupportCounts | null;
  canWrite: boolean;
  isOwner: boolean;
  project: string | null;
  projects: { slug: string; name: string }[];
}) {
  const t = useBosT();
  const router = useRouter();
  const [view, setView] = useState<SupportView>("needs_reply");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SupportSort>("recent");
  const [queue, setQueue] = useState<SupportQueue | { error: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const [opened, setOpened] = useState<Opened>(null);
  // Telegram links and manual selection share one URL. Keep the product filter intact.
  const selected = useSearchParams()?.get("ticket") ?? null;
  const ready = counts !== null;
  const names = new Map(projects.map(({ slug, name }) => [slug, name]));

  function setSelected(id: string | null) {
    const url = new URL(window.location.href);
    if (id === selected) return;
    setOpened(null);
    if (id) url.searchParams.set("ticket", id);
    else url.searchParams.delete("ticket");
    window.history.replaceState(null, "", url);
  }

  const refreshQueue = useCallback(() => {
    setRevision((n) => n + 1);
    router.refresh();
  }, [router]);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function read() {
      const response = await businessGet(supportReadUrl({ view, search, sort }, project), { cache: "no-store", signal }).catch(() => null);
      const body = (await response?.json().catch(() => null)) as { result?: SupportQueue } | null;
      if (!signal.aborted) setQueue(response?.ok && body?.result ? body.result : { error: "unavailable" });
    }
    void read();
    return () => controller.abort();
  }, [ready, view, search, sort, project, revision]);

  const loadTicket = useCallback(async (id: string, signal?: AbortSignal): Promise<NonNullable<Opened>> => {
    const response = await businessGet(supportReadUrl({ id }, project), { cache: "no-store", signal }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as { result?: SupportTicketPayload; error?: string } | null;
    return response?.ok && body?.result ? { id, detail: body.result } : { id, error: body?.error ?? "unavailable" };
  }, [project]);

  useEffect(() => {
    if (!ready || !selected) return;
    const controller = new AbortController();
    const { signal } = controller;
    void loadTicket(selected, signal).then(async (result) => {
      if (signal.aborted) return;
      setOpened(result);
      if (!canWrite || !("detail" in result)) return;
      const { ticket } = result.detail;
      if (ticket.seenAt && ticket.status !== "new") return;
      const seen = await businessPost("/api/business-os/support/status", { id: selected, action: "seen" }).catch(() => null);
      if (seen?.ok) refreshQueue();
    });
    return () => controller.abort();
  }, [ready, selected, canWrite, loadTicket, refreshQueue]);

  /** A slow save must never reopen a ticket the operator has since left. */
  async function changed() {
    if (selected) {
      const result = await loadTicket(selected);
      setOpened((previous) => previous?.id === selected ? result : previous);
    }
    refreshQueue();
  }

  if (!ready) return <Notice>{t("sections.support.notReady")}</Notice>;
  const current = opened && opened.id === selected ? opened : null;

  return (
    <div className="bos-support-grid" data-selected={selected ? "" : undefined}>
      <div className="bos-support-queue">
        <QueuePane
          names={names}
          view={view}
          queue={queue}
          selected={selected}
          canWrite={canWrite}
          search={search}
          sort={sort}
          onSearch={(next) => {
            if (next === search) return;
            setQueue(null);
            setSearch(next);
          }}
          onSort={(next) => {
            if (next === sort) return;
            setQueue(null);
            setSort(next);
          }}
          onView={(next) => {
            if (next === view) return;
            setQueue(null);
            setView(next);
          }}
          onOpen={setSelected}
          onSynced={refreshQueue}
        />
      </div>
      {!selected ? (
        <Card pad className="bos-support-pick">
          <p className="bos-caption">{t("sections.support.pick")}</p>
        </Card>
      ) : !current ? (
        <Card pad className="bos-support-wide">
          <div className="flex flex-col gap-3" aria-busy="true">
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-24 w-full" />
          </div>
        </Card>
      ) : "error" in current ? (
        <div className="bos-support-wide flex flex-col gap-3">
          <BackLink onBack={() => setSelected(null)} />
          <Notice tone="bad">{t("sections.support.loadFailed")}</Notice>
        </div>
      ) : (
        <>
          <div className="flex min-w-0 flex-col gap-3">
            <BackLink onBack={() => setSelected(null)} />
            <ThreadPane key={`${current.detail.ticket.id}:${current.detail.suggestion?.id ?? ""}`} projectName={names.get(current.detail.ticket.project) ?? current.detail.ticket.project} detail={current.detail} canWrite={canWrite} onChanged={changed} />
          </div>
          <div className="bos-support-customer">
            <CustomerPane key={current.id} detail={current.detail} isOwner={isOwner} onOpen={setSelected} />
          </div>
        </>
      )}
    </div>
  );
}

function BackLink({ onBack }: { onBack: () => void }) {
  const t = useBosT();
  return (
    <button type="button" className="bos-support-back bos-link self-start text-sm" onClick={onBack}>
      {t("sections.support.back")}
    </button>
  );
}
