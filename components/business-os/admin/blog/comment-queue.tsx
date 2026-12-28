"use client";

import { useState } from "react";
import { businessPost } from "@/components/business-os/business-post";
import { useBosI18n } from "@/components/business-os/i18n-provider";
import { Button, Notice } from "@/components/business-os/ui/primitives";
import { formatDate } from "@/lib/business-os/workspace/format";
import { BLOG_ENDPOINT } from "./endpoint";

type Comment = { id: string; locale: string; body: string; created_at: string; blog_posts: { title: string } };

export function CommentQueue({ project }: { project: string }) {
  const { t, locale } = useBosI18n();
  const [queue, setQueue] = useState<Comment[]>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<"failed" | "approved" | "rejected" | null>(null);
  const label = (key: string) => t(`sections.blog.discussion.${key}`);

  async function loadQueue() {
    const sent = await businessPost(BLOG_ENDPOINT, { project, op: "commentQueue" });
    const rows = (sent.payload.result as { comments?: Comment[] } | undefined)?.comments;
    if (!sent.ok || !Array.isArray(rows)) throw new Error();
    setQueue(rows);
  }

  async function review(action?: { id: string; decision: "approved" | "rejected" }) {
    setBusy(true);
    setNotice(null);
    try {
      if (action) {
        const sent = await businessPost(BLOG_ENDPOINT, { project, op: "moderateComment", ...action }, { confirm: label("confirm") });
        if (!sent.ok) throw new Error();
        // Fetch another batch after the last visible decision.
        if (queue?.length === 1) {
          setQueue(undefined);
          await loadQueue();
        } else {
          setQueue(current => current?.filter(row => row.id !== action.id));
        }
        setNotice(action.decision);
      } else {
        await loadQueue();
      }
    } catch {
      setNotice("failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={label("title")} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">{label("title")}</h3>
        <Button size="sm" onClick={() => review()} disabled={busy}>{label(busy ? "loading" : "load")}</Button>
      </div>
      <div role="status">
        {notice === "failed" ? <Notice tone="warn">{label("failed")}</Notice> : notice ? label(notice) : null}
        {queue?.length === 0 && !busy ? <p className="bos-caption">{label("empty")}</p> : null}
      </div>
      {queue?.map(row => (
        <article className="flex flex-col gap-2 rounded-xl border border-current/15 p-4" key={row.id}>
          <div className="flex flex-wrap items-baseline gap-2">
            <strong dir="auto">{row.blog_posts.title}</strong>
            <span className="bos-caption">{row.locale.toUpperCase()} · {formatDate(row.created_at, undefined, locale)}</span>
          </div>
          <p dir="auto" className="max-w-[72ch] whitespace-pre-wrap [overflow-wrap:anywhere]">{row.body}</p>
          <div className="flex gap-2">
            <Button size="sm" variant="primary" disabled={busy} onClick={() => review({ id: row.id, decision: "approved" })}>{label("approve")}</Button>
            <Button size="sm" variant="danger" disabled={busy} onClick={() => review({ id: row.id, decision: "rejected" })}>{label("reject")}</Button>
          </div>
        </article>
      ))}
    </section>
  );
}
