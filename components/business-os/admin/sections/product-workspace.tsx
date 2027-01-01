import { ProjectSwitcher } from "@/components/business-os/admin/chrome";
import { BlogIndex, ProjectBlog } from "@/components/business-os/admin/sections/product-blog";
import { Support } from "@/components/business-os/admin/support/support";
import { ChevronLeftIcon } from "@/components/business-os/ui/icons";
import { Notice } from "@/components/business-os/ui/primitives";
import { hasBlog } from "@/lib/business-os/blog/client";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { hasSupport } from "@/lib/business-os/support/products";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";

type Props = { query: WorkspaceQuery; data: Pick<WorkspaceData, "projects" | "support">; canWrite: boolean; isOwner: boolean };

export async function ProductWorkspace({ query, data, canWrite, isOwner }: Props) {
  const { dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  const blog = query.section === "blog";
  if (blog && !canWrite) return <Notice>{t("sections.blog.restricted")}</Notice>;

  const projects = data.projects
    .filter(({ slug }) => blog ? hasBlog(slug) : hasSupport(slug, data.support))
    .map(({ slug, name }) => ({ slug, name }));
  // A stale or unsupported link must never open another product's editor or inbox.
  const selected = query.project ? projects.find(({ slug }) => slug === query.project) : blog && projects.length === 1 ? projects[0] : null;
  const project = selected?.slug ?? null;
  let content;
  if (query.project && !selected) {
    content = <Notice tone="warn">{t("sections.projects.unavailable")}</Notice>;
  } else if (!blog) {
    content = <Support key={project ?? "all"} counts={data.support ?? null} project={project} projects={projects} canWrite={canWrite} isOwner={isOwner} />;
  } else if (project) {
    content = <ProjectBlog key={project} project={project} t={t} />;
  } else {
    content = projects.length ? <BlogIndex projects={projects} query={query} t={t} /> : <Notice>{t("sections.blog.none")}</Notice>;
  }
  return (
    <>
      <div className="bos-product-scope">
        {projects.length ? <ProjectSwitcher base="/admin" query={{ ...query, project }} projects={projects} /> : null}
        {selected ? (
          <a className="bos-crumb-back" href={workspaceHref("/admin", query, { section: "project", project, metric: null })}>
            <ChevronLeftIcon size={16} />{t("sections.projects.backTo", { name: selected.name })}
          </a>
        ) : (
          <a className="bos-crumb-back" href={workspaceHref("/admin", query, { section: "projects", project: null, metric: null })}>
            <ChevronLeftIcon size={16} />{t("sections.projects.allProjects")}
          </a>
        )}
      </div>
      {content}
    </>
  );
}
