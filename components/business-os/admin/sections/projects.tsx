import { ProjectsBoard, type ProjectItem } from "@/components/business-os/admin/sections/projects-board";
import { ProjectIcon } from "@/components/business-os/ui/icons";
import { Card, EmptyState } from "@/components/business-os/ui/primitives";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { PROJECT_STACKS } from "@/lib/business-os/projects/stack";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { headlineMetrics, mauFor, primaryReport, sourceStateFor } from "@/lib/business-os/workspace/derive";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { humanize, periodLabel } from "@/lib/business-os/workspace/format";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";

const BASE = "/admin" as const;

/** Every product in one list: tracked or not, reporting or not, its sites, data source and this period's figures. */
export async function Projects({ query, data }: { query: WorkspaceQuery; data: WorkspaceData }) {
  const { dictionary, locale } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  const exclusions = data.company.report?.exclusions ?? data.byProject.flatMap((project) => project.report?.exclusions ?? []);
  const slugs = [...new Set([...PROJECT_STACKS.map((stack) => stack.slug), ...data.projects.map((project) => project.slug)])];
  if (slugs.length === 0) {
    return (
      <Card>
        <EmptyState icon={<ProjectIcon />} title={t("sections.settings.noProjectsTitle")} />
      </Card>
    );
  }

  const items: ProjectItem[] = slugs.map((slug) => {
    const stack = PROJECT_STACKS.find((item) => item.slug === slug);
    const row = data.projects.find((item) => item.slug === slug);
    const report = data.byProject.find((item) => item.slug === slug);
    const { metrics, limit } = headlineMetrics(report?.report?.buckets[0]);
    const source = row ? sourceStateFor(data, slug, t) : null;
    const exclusion = exclusions.find((item) => item.projectSlug === slug);
    return {
      slug,
      name: stack?.name ?? row?.name ?? slug,
      tagline: stack?.tagline ?? null,
      state: row?.state ?? null,
      reporting: row ? row.reportingEnabled : null,
      exclusion: exclusion ? humanize(exclusion.reason) : null,
      source: source ? { status: source.status, label: source.label, tone: source.tone } : null,
      mau: row ? mauFor(data, slug) : null,
      figures: row ? { sales: metrics?.gross_customer_sales ?? null, net: metrics?.net_proceeds ?? null, profit: metrics?.operating_profit ?? null, limit: limit ?? report?.error ?? null } : null,
      health: stack?.health ?? [],
      groups: stack?.groups ?? [],
      pageHref: stack ? workspaceHref(BASE, query, { section: "project", project: slug, metric: null }) : null,
      figuresHref: row ? workspaceHref(BASE, query, { section: "overview", project: slug, metric: null }) : null,
    };
  });

  const company = headlineMetrics(primaryReport(data).report?.buckets[0]).metrics;
  return (
    <ProjectsBoard
      items={items}
      sales={company?.gross_customer_sales ?? null}
      period={periodLabel(query, locale)}
      sourcesHref={workspaceHref(BASE, query, { section: "integrations", project: null, metric: null })}
    />
  );
}
