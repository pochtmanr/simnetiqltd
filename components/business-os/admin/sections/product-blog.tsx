import { BlogPanel } from "@/components/business-os/admin/blog/blog-panel";
import { NoteIcon } from "@/components/business-os/ui/icons";
import { Card, CardHead, Notice } from "@/components/business-os/ui/primitives";
import { callBlog } from "@/lib/business-os/blog/client";
import type { BlogListRow } from "@/lib/business-os/blog/types";
import type { BosTranslate } from "@/lib/business-os/t";

/**
 * A product page's Blog block: the posts of the product's blog and the editor that writes them.
 * ProjectPage mounts this only for writers on projects that support the editor.
 */
export async function ProjectBlog({ project, t }: { project: string; t: BosTranslate }) {
  const read = await callBlog(project, { op: "list" }, { timeoutMs: 6_000 });
  const posts = "result" in read && Array.isArray(read.result.posts) ? (read.result.posts as BlogListRow[]) : null;
  const error = "error" in read ? read.error : "source_unavailable";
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
        {posts ? <BlogPanel project={project} posts={posts} canWrite canPublish /> : <Notice tone="warn">{t(`sections.blog.error.${error}`)}</Notice>}
      </div>
    </Card>
  );
}
