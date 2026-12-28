"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { BLOG_ENDPOINT } from "@/components/business-os/admin/blog/endpoint";
import { businessPost } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import { PlusIcon } from "@/components/business-os/ui/icons";
import { useToast } from "@/components/business-os/ui/overlay";
import { Button, EmptyState, Input, Skeleton, StatusPill } from "@/components/business-os/ui/primitives";
import { emptyPost, slugify, type BlogListRow, type BlogOptions, type BlogPostInput, type BlogVersion } from "@/lib/business-os/blog/types";
import { formatDate } from "@/lib/business-os/workspace/format";

// The editor and its libraries load only when a post is opened.
const PostEditor = dynamic(() => import("@/components/business-os/admin/blog/post-editor").then((module) => module.PostEditor), {
  ssr: false,
  loading: () => <Skeleton className="h-64 w-full" />,
});

type Open = { id: string; locale: string; versions: BlogVersion[]; seed: BlogPostInput };

/** The posts of a product's blog, and the editor for the one that is open. */
export function BlogPanel({ project, posts: initial, canWrite, canPublish }: { project: string; posts: BlogListRow[]; canWrite: boolean; canPublish: boolean }) {
  const t = useBosT();
  const toast = useToast();
  const [posts, setPosts] = useState(initial);
  const [options, setOptions] = useState<BlogOptions | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);

  /** One line per post: its English row, with the state of each language. */
  const rows = useMemo(() => {
    const byId = new Map<string, BlogListRow[]>();
    for (const post of posts) byId.set(post.id, [...(byId.get(post.id) ?? []), post]);
    return [...byId.values()].map((versions) => ({ main: versions.find((row) => row.locale === "en") ?? versions[0], versions: versions.sort((a, b) => a.locale.localeCompare(b.locale)) }));
  }, [posts]);

  const call = (op: string, body: Record<string, unknown> = {}) => businessPost(BLOG_ENDPOINT, { project, op, ...body });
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
    const english = versions?.find((version) => version.locale === "en");
    if (!loaded || !sent.ok || !versions || !english) return failed();
    setOpen({ id, locale: "en", versions, seed: english.post });
  }

  async function newPost() {
    const name = title.trim();
    if (!name) return;
    setBusy(true);
    const loaded = await loadOptions();
    setBusy(false);
    if (!loaded) return failed();
    setOpen({ id: crypto.randomUUID(), locale: "en", versions: [], seed: emptyPost(name, slugify(name), loaded.authors[0]?.slug ?? "", loaded.categories[0] ?? "news") });
    setTitle("");
  }

  async function close() {
    setOpen(null);
    const sent = await call("list");
    const fresh = (sent.payload.result as { posts?: BlogListRow[] } | undefined)?.posts;
    if (sent.ok && fresh) setPosts(fresh);
  }

  if (open && options) {
    const version = open.versions.find((row) => row.locale === open.locale) ?? null;
    return (
      <PostEditor
        key={`${open.id}:${open.locale}`}
        project={project}
        options={options}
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
            const english = now.versions.find((row) => row.locale === "en");
            // A language not written yet starts from the English post, to be rewritten by hand.
            const seed = there?.post ?? english?.post;
            return seed ? { ...now, locale, seed } : now;
          })
        }
        onClose={close}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {canWrite ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void newPost();
          }}
        >
          <Input size="sm" className="min-w-0 flex-1" aria-label={t("sections.blog.newTitle")} placeholder={t("sections.blog.newTitle")} maxLength={160} value={title} disabled={busy} onChange={(event) => setTitle(event.target.value)} />
          <Button size="sm" variant="primary" type="submit" disabled={busy || !title.trim()}>
            <PlusIcon size={14} />
            {t("sections.blog.new")}
          </Button>
        </form>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState title={t("sections.blog.empty")}>{t("sections.blog.emptyBody")}</EmptyState>
      ) : (
        <div className="bos-table-wrap">
          <table className="bos-table" aria-label={t("sections.blog.title")}>
            <thead>
              <tr>
                <th>{t("sections.blog.colPost")}</th>
                <th>{t("sections.blog.colState")}</th>
                <th data-align="end">{t("sections.blog.colWords")}</th>
                <th data-align="end">{t("sections.blog.colChanged")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ main, versions }) => (
                <tr key={main.id}>
                  <td>
                    {canWrite ? (
                      <button type="button" className="bos-link text-start" disabled={busy} onClick={() => void openPost(main.id)}>
                        {main.title}
                      </button>
                    ) : (
                      main.title
                    )}
                    <div className="bos-caption">
                      {t(`sections.blog.categories.${main.category}`)}
                      {main.pinned ? ` · ${t("sections.blog.lead")}` : ""}
                    </div>
                  </td>
                  <td>
                    <div className="flex flex-wrap gap-1.5">
                      {versions.map((row) => (
                        <StatusPill key={row.locale} compact={false} tone={row.status === "published" ? "ok" : "muted"} label={`${row.locale.toUpperCase()} · ${t(row.status === "published" ? "sections.blog.published" : "sections.blog.draft")}`} />
                      ))}
                    </div>
                  </td>
                  <td data-align="end" className="bos-num">
                    {main.word_count}
                  </td>
                  <td data-align="end" className="bos-num">
                    {main.updated_at ? formatDate(main.updated_at) : "—"}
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
