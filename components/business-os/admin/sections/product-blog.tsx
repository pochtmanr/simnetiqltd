import { Suspense } from "react";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { ChevronRightIcon } from "@/components/business-os/ui/icons";
import { CommentQueue } from "@/components/business-os/admin/blog/comment-queue";
import { BlogPanel } from "@/components/business-os/admin/blog/blog-panel";
import { Card, Notice, Skeleton } from "@/components/business-os/ui/primitives";
import { blogSettings, callBlog } from "@/lib/business-os/blog/client";
import type { BlogListRow } from "@/lib/business-os/blog/types";
import type { BosTranslate } from "@/lib/business-os/t";

/** Only mounted for a writer on a tracked, supported blog. */
export async function ProjectBlog({ project, t }: { project: string; t: BosTranslate }) {
  const settings = blogSettings(project);
  if (!settings) return <Notice>{t("sections.projects.unavailable")}</Notice>;
  const { posts, error } = await readPosts(project);
  return (
    <Card className="bos-blog">
      <div className="bos-blog-content">
        {posts ? <BlogPanel project={project} posts={posts} primaryLocale={settings.primaryLocale} scienceTools={settings.scienceTools} canWrite canPublish /> : <Notice tone="warn">{t(`sections.blog.error.${error}`)}</Notice>}
        {posts && settings.moderation ? (
          <div className="p-[var(--blog-gutter)]"><CommentQueue project={project} /></div>
        ) : null}
      </div>
    </Card>
  );
}

async function readPosts(project: string) {
  const read = await callBlog(project, { op: "list" }, { timeoutMs: 6_000 });
  const posts = "result" in read && Array.isArray(read.result.posts) ? (read.result.posts as BlogListRow[]) : null;
  const error = "error" in read ? read.error : "source_unavailable";
  return { posts, error };
}

type BlogChoice = { slug: string; name: string };

/** A slow site should not delay access to the others. Never mix IDs across products. */
export function BlogIndex({ projects, query, t }: { projects: BlogChoice[]; query: WorkspaceQuery; t: BosTranslate }) {
  return (
    <div className="bos-project-actions">
      {projects.map(({ slug, name }) => (
        <a key={slug} className="bos-card bos-project-action" href={workspaceHref("/admin", query, { project: slug, metric: null })}>
          <span>
            <span className="bos-h3">{name}</span>
            <Suspense fallback={<Skeleton className="h-4 w-28" />}>
              <BlogCounts project={slug} t={t} />
            </Suspense>
          </span>
          <ChevronRightIcon size={18} />
        </a>
      ))}
    </div>
  );
}

async function BlogCounts({ project, t }: { project: string; t: BosTranslate }) {
  const { posts } = await readPosts(project);
  if (!posts) return <span className="bos-caption">{t("format.unavailable")}</span>;
  const total = new Set(posts.map((row) => row.id)).size;
  const drafts = new Set(posts.filter((row) => row.status === "draft").map((row) => row.id)).size;
  return <span className="bos-caption">{t("sections.blog.summary", { total, drafts })}</span>;
}
