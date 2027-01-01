"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { BLOG_ENDPOINT } from "@/components/business-os/admin/blog/endpoint";
import { businessPost } from "@/components/business-os/business-post";
import { useBosI18n } from "@/components/business-os/i18n-provider";
import { ChevronRightIcon, PlusIcon } from "@/components/business-os/ui/icons";
import { useToast } from "@/components/business-os/ui/overlay";
import { Button, EmptyState, Input, Skeleton, StatusPill } from "@/components/business-os/ui/primitives";
import { emptyPost, slugify, type BlogListRow, type BlogOptions, type BlogPostInput, type BlogVersion } from "@/lib/business-os/blog/types";
import { blogLabel } from "@/components/business-os/admin/blog/labels";
import { formatDate } from "@/lib/business-os/workspace/format";

// The editor and its libraries load only when a post is opened.
const PostEditor = dynamic(() => import("@/components/business-os/admin/blog/post-editor").then((module) => module.PostEditor), {
  ssr: false,
  loading: () => <Skeleton className="h-64 w-full" />,
});

type Open = { id: string; locale: string; versions: BlogVersion[]; seed: BlogPostInput };

/** The posts of a product's blog, and the editor for the one that is open. */
export function BlogPanel({ project, posts: initial, primaryLocale, scienceTools, canWrite, canPublish }: { project: string; posts: BlogListRow[]; primaryLocale: string; scienceTools: boolean; canWrite: boolean; canPublish: boolean }) {
  const { t, locale } = useBosI18n();
  const toast = useToast();
  const [posts, setPosts] = useState(initial);
  const [options, setOptions] = useState<BlogOptions | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  /** One line per post: its primary language, with the state of each language. */
  const rows = useMemo(() => {
    const byId = new Map<string, BlogListRow[]>();
    for (const post of posts) byId.set(post.id, [...(byId.get(post.id) ?? []), post]);
    return [...byId.values()].map((versions) => ({ main: versions.find((row) => row.locale === primaryLocale) ?? versions[0], versions: versions.sort((a, b) => a.locale.localeCompare(b.locale)) }));
  }, [posts, primaryLocale]);

  const call = (op: string, body: Record<string, unknown> = {}) =>
    businessPost(BLOG_ENDPOINT, { project, op, ...body }).catch(() => ({ ok: false, payload: { result: undefined } }));
  const failed = () => toast(t("sections.blog.error.source_unavailable"), "bad");

  async function loadOptions(): Promise<BlogOptions | null> {
    if (options) return options;
    const sent = await call("options");
    if (!sent.ok) return null;
    const loaded = sent.payload.result as unknown as BlogOptions;
    setOptions(loaded);
    return loaded;
  }

  async function openPost(id: string) {
    setBusy(true);
    const [loaded, sent] = await Promise.all([loadOptions(), call("get", { id })]);
    setBusy(false);
    const versions = (sent.payload.result as { versions?: BlogVersion[] } | undefined)?.versions;
    const primary = versions?.find((version) => version.locale === primaryLocale);
    if (!loaded || !sent.ok || !versions || !primary) return failed();
    setOpen({ id, locale: primaryLocale, versions, seed: primary.post });
  }

  async function newPost() {
    const name = title.trim();
    if (!name) return;
    setBusy(true);
    const loaded = await loadOptions();
    setBusy(false);
    if (!loaded) return failed();
    setOpen({ id: crypto.randomUUID(), locale: primaryLocale, versions: [], seed: emptyPost(name, slugify(name), loaded.authors[0]?.slug ?? "", loaded.categories[0] ?? "news") });
    setTitle("");
  }

  async function close() {
    setOpen(null);
    const sent = await call("list");
    const fresh = (sent.payload.result as { posts?: BlogListRow[] } | undefined)?.posts;
    if (sent.ok && fresh) setPosts(fresh);
    else failed();
  }

  if (open && options) {
    const version = open.versions.find((row) => row.locale === open.locale) ?? null;
    return (
      <PostEditor
        key={`${open.id}:${open.locale}`}
        project={project}
        options={options}
        primaryLocale={primaryLocale}
        scienceTools={scienceTools}
        id={open.id}
        locale={open.locale}
        version={version}
        seed={open.seed}
        canPublish={canPublish}
        onSaved={(saved) => setOpen((now) => (now && now.id === saved.id ? { ...now, versions: [...now.versions.filter((row) => row.locale !== saved.locale), saved] } : now))}
        onSwitch={(locale) =>
          setOpen((now) => {
            if (!now) return now;
            const there = now.versions.find((row) => row.locale === locale);
            const primary = now.versions.find((row) => row.locale === primaryLocale);
            // A language not written yet starts from the primary post, to be rewritten by hand.
            const seed = there?.post ?? primary?.post;
            return seed ? { ...now, locale, seed } : now;
          })
        }
        onClose={close}
      />
    );
  }

  return (
    <div className="bos-blog-list" aria-busy={busy}>
      {canWrite ? (
        <form
          className="bos-blog-create"
          onSubmit={(event) => {
            event.preventDefault();
            void newPost();
          }}
        >
          <span className="bos-caption bos-blog-count">{t("sections.blog.count", { n: rows.length })}</span>
          <Input size="sm" className="min-w-0 flex-1" aria-label={t("sections.blog.newTitle")} placeholder={t("sections.blog.newTitle")} maxLength={160} value={title} disabled={busy} onChange={(event) => setTitle(event.target.value)} />
          <Button size="sm" variant="primary" type="submit" disabled={busy || !title.trim()}>
            <PlusIcon size={18} />
            {t("sections.blog.new")}
          </Button>
        </form>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState title={t("sections.blog.empty")}>{t("sections.blog.emptyBody")}</EmptyState>
      ) : (
        <div className="bos-blog-register">
          <table className="bos-blog-table" aria-label={t("sections.blog.title")}>
            <thead>
              <tr>
                <th>{t("sections.blog.colPost")}</th>
                <th>{t("sections.blog.colState")}</th>
                <th>{t("sections.blog.colWords")}</th>
                <th>{t("sections.blog.colChanged")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ main, versions }, index) => (
                <tr key={main.id}>
                  <td className="bos-blog-story">
                    <span className="bos-mono bos-blog-index" aria-hidden>{String(index + 1).padStart(2, "0")}</span>
                    {canWrite ? (
                      <button type="button" className="bos-blog-open" disabled={busy} onClick={() => void openPost(main.id)}>
                        <bdi>{main.title}</bdi>
                        <ChevronRightIcon size={18} />
                      </button>
                    ) : (
                      main.title
                    )}
                    <div className="bos-blog-category">
                      {blogLabel(t, "categories", main.category)}
                      {main.pinned ? (
                        <span className="bos-blog-lead">
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                            <path d="m14 3 7 7-3 1-4 4v4l-9-9h4l4-4zM10 14l-7 7" />
                          </svg>
                          {t("sections.blog.lead")}
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td>
                    <div className="bos-blog-versions">
                      {versions.map((row) => (
                        <StatusPill key={row.locale} compact={false} tone={row.status === "published" ? "ok" : "muted"} label={`${row.locale.toUpperCase()} · ${t(row.status === "published" ? "sections.blog.published" : "sections.blog.draft")}`} />
                      ))}
                    </div>
                  </td>
                  <td className="bos-mono bos-blog-words">
                    <span>{t("sections.blog.colWords")}</span> {main.word_count}
                  </td>
                  <td className="bos-blog-date">
                    {main.updated_at ? formatDate(main.updated_at, undefined, locale) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
