import { BlogPanel } from "@/components/business-os/admin/blog/blog-panel";
import { NoteIcon } from "@/components/business-os/ui/icons";
import { Card, CardHead, Notice } from "@/components/business-os/ui/primitives";
import { blogConfigured, callBlog } from "@/lib/business-os/blog/client";
import type { BlogListRow } from "@/lib/business-os/blog/types";
import type { BosTranslate } from "@/lib/business-os/t";

/**
 * A product page's Blog block: the posts of the product's blog and the editor that writes them.
 * The posts live in the product; they are read from it each time the page is opened. Renders
 * nothing for a product with no blog key.
 */
export async function ProjectBlog({ project, canWrite, canPublish, t }: { project: string; canWrite: boolean; canPublish: boolean; t: BosTranslate }) {
  if (!blogConfigured(project)) return null;
  const read = await callBlog(project, { op: "list" }, { timeoutMs: 6_000 });
  const posts = "error" in read ? null : ((read.result.posts as BlogListRow[] | undefined) ?? []);
  return (
    <Card>
      <CardHead
        title={
          <span className="flex items-center gap-2">
            <NoteIcon size={16} />
            {t("sections.blog.heading")}
          </span>
        }
        meta={posts ? <span className="bos-caption">{t("sections.blog.count", { n: new Set(posts.map((post) => post.id)).size })}</span> : null}
      />
      <div className="flex flex-col gap-4 p-4 md:p-5">
        {posts ? <BlogPanel project={project} posts={posts} canWrite={canWrite} canPublish={canPublish} /> : <Notice tone="warn">{t("sections.blog.unreachable")}</Notice>}
      </div>
    </Card>
  );
}
