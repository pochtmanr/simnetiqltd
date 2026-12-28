import { ProjectAccounts } from "@/components/business-os/admin/sections/product-accounts";
import { ProjectUsage } from "@/components/business-os/admin/sections/product-usage";
import { ProjectRequests } from "@/components/business-os/admin/sections/product-requests";
import { ProjectBlog } from "@/components/business-os/admin/sections/product-blog";
import { ProjectSupport } from "@/components/business-os/admin/support/project-support";
import { ProjectBriefCard } from "@/components/business-os/admin/sections/project-brief-card";
import { hasBlog } from "@/lib/business-os/blog/client";
import { loadBriefs } from "@/lib/business-os/briefs/load";
import { ProjectTasksCard } from "@/components/business-os/admin/tasks/project-tasks-card";
import { londonDate } from "@/lib/business-os/finance/london";
import { hasProjectLogo, ProjectLogo } from "@/components/project-logo";
import { KpiCard } from "@/components/business-os/admin/parts";
import { HubLink } from "@/components/business-os/admin/project-links";
import { ProjectLiveDot, ProjectLiveList } from "@/components/business-os/admin/project-status";
import { ChevronDownIcon, ChevronLeftIcon, GoogleAnalyticsIcon, ServerIcon } from "@/components/business-os/ui/icons";
import { ProfitIcon, SalesIcon } from "@/components/business-os/admin/sections/glyphs";
import { ButtonLink, Card, Notice, StatusPill } from "@/components/business-os/ui/primitives";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { PROJECT_STACKS, stackText, type ServerProvider, type StackGroup } from "@/lib/business-os/projects/stack";
import { bosT, pluralWord, type BosTranslate } from "@/lib/business-os/t";
import { mauFor, projectFigures, sourceStateFor } from "@/lib/business-os/workspace/derive";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { digitSeparator, groupDigits, periodLabel, reasonText } from "@/lib/business-os/workspace/format";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";
import type { ReactNode } from "react";

const BASE = "/admin" as const;
const INFRA_GROUPS = new Set<StackGroup["title"]>(["Hosting", "Backend"]);
const FINANCE_GROUP: StackGroup["title"] = "Stores & billing";
/**
 * Cards hidden on phones, by group title. Edit this list to show or hide a card on mobile;
 * "servers" is the servers card. Tablets and desktops always show every card.
 */
const HIDDEN_ON_PHONE = new Set<string>(["Websites", "Admin", "Backend", "Hosting"]);

/**
 * One product's page, in the order you work it: is it up and is its data flowing, how is it doing,
 * then where its money, servers and consoles live, each folded so the page reads at a glance.
 */
export async function ProjectPage({ query, data, me, canWrite, isOwner = false }: { query: WorkspaceQuery; data: WorkspaceData; me: string; canWrite: boolean; isOwner?: boolean }) {
  const { dictionary, locale } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  const stack = PROJECT_STACKS.find((item) => item.slug === query.project);
  if (!stack) {
    return <Notice tone="warn">{t("sections.today.noProject", { name: query.project ?? "—" })}</Notice>;
  }
  const tracked = data.projects.some((row) => row.slug === stack.slug);
  const showBlog = tracked && canWrite && hasBlog(stack.slug);
  const source = tracked ? sourceStateFor(data, stack.slug, t) : null;
  const mau = tracked ? mauFor(data, stack.slug) : null;
  const figures = projectFigures(data, stack.slug);
  const href = (section: string, project: string | null) => workspaceHref(BASE, query, { section, project, metric: null });
  const period = periodLabel(query, locale);
  const briefs = tracked ? await loadBriefs(me, stack.slug, 0) : null;
  const brief = briefs && !("error" in briefs) ? (briefs[0] ?? null) : null;

  const finance = stack.groups.filter((group) => group.title === FINANCE_GROUP);
  const infra = stack.groups.filter((group) => INFRA_GROUPS.has(group.title));
  const other = stack.groups.filter((group) => group.title !== FINANCE_GROUP && !INFRA_GROUPS.has(group.title));
  const serverCount = stack.servers?.reduce((sum, host) => sum + host.servers.length, 0) ?? 0;
  const folds: { key: string; title: string; count: number; body: ReactNode }[] = [
    ...finance.map((group) => ({ key: group.title, title: stackText(group.title, t), count: group.links.length, body: <Links group={group} t={t} /> })),
    ...(stack.servers
      ? [
          {
            key: "servers",
            title: t("sections.today.servers"),
            count: serverCount,
            body: (
              <>
                <p className="bos-caption px-4 pt-3 md:px-5">
                  {t("sections.today.serverProviders", {
                    count: String(serverCount),
                    providers: String(stack.servers.length),
                    providerWord: pluralWord(stack.servers.length, "sections.today.provider", locale, t),
                  })}
                </p>
                <div className="bos-hub-group">
                  <ul className="bos-hub-links" data-wide="">
                    {stack.servers.map((host, index) => (
                      <li key={host.provider ?? `unrecorded-${index}`}>
                        <ServerHost host={host} t={t} />
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            ),
          },
        ]
      : []),
    ...infra.map((group) => ({ key: group.title, title: stackText(group.title, t), count: group.links.length, body: <Links group={group} t={t} /> })),
    ...other.map((group) => ({ key: group.title, title: stackText(group.title, t), count: group.links.length, body: <Links group={group} t={t} /> })),
  ];

  return (
    <div className="bos-hub">
      <a className="bos-crumb-back" href={href("projects", null)}>
        <ChevronLeftIcon size={14} />
        {t("sections.projects.allProjects")}
      </a>

      <Card className="bos-proj-hero">
        <div className="bos-proj-hero__main">
          <span className="bos-proj-hero__logo" aria-hidden>
            {hasProjectLogo(stack.slug) ? <ProjectLogo project={stack.slug} alt="" size={32} /> : null}
          </span>
          <span className="bos-proj-hero__status">
            {stack.health ? <ProjectLiveDot urls={stack.health} /> : <span className="bos-caption">{t("sections.projects.noSites")}</span>}
            {source ? (
              <a href={href("integrations", null)} title={t("sections.today.openSources")}>
                <StatusPill tone={source.tone} label={source.label} t={t} />
              </a>
            ) : (
              <span className="bos-caption">{t("sections.projects.notTracked")}</span>
            )}
          </span>
          <span className="bos-proj-hero__actions">
            {showBlog ? <ButtonLink size="sm" href="#blog">{t("sections.blog.heading")}</ButtonLink> : null}
            {source ? (
              <ButtonLink variant="primary" size="sm" href={href("overview", stack.slug)}>
                {t("sections.projects.openFigures")}
              </ButtonLink>
            ) : null}
            {source ? (
              <ButtonLink size="sm" href={href("traffic", stack.slug)}>
                {t("nav.items.traffic.label")}
              </ButtonLink>
            ) : null}
          </span>
        </div>
        {stack.health ? (
          <div className="bos-hub-group">
            <p className="bos-label">{t("sections.today.live")}</p>
            <ProjectLiveList urls={stack.health} />
          </div>
        ) : null}
      </Card>

      {figures ? (
        <div className="bos-kpis bos-proj-kpis">
          <KpiCard label={t("sections.overview.kpiSales")} icon={<SalesIcon />} metric={figures.sales} caption={reasonText(figures.limit, t) ?? period} href={href("sales", stack.slug)} t={t} />
          <KpiCard label={t("sections.overview.kpiProfit")} icon={<ProfitIcon />} metric={figures.profit} caption={period} href={href("reports", stack.slug)} t={t} />
          <KpiCard
            label={t("sections.overview.kpiUsers")}
            icon={<GoogleAnalyticsIcon />}
            value={mau === null ? "—" : groupDigits(String(mau), digitSeparator(t))}
            href={href("traffic", stack.slug)}
            caption={mau === null ? t("sections.overview.noAnalytics") : t("sections.today.mauTitle")}
            t={t}
          />
        </div>
      ) : (
        <Notice>{t("sections.projects.untrackedBody")}</Notice>
      )}

      {tracked && briefs && !("error" in briefs) ? <ProjectBriefCard project={stack.slug} briefMd={brief?.briefMd ?? ""} updatedAt={brief?.updatedAt ?? null} canWrite={canWrite} /> : null}

      {tracked ? <ProjectAccounts data={data} project={stack.slug} t={t} locale={locale} isOwner={isOwner} /> : null}

      {tracked ? <ProjectUsage data={data} project={stack.slug} t={t} /> : null}

      {tracked ? <ProjectRequests project={stack.slug} me={me} canWrite={canWrite} t={t} /> : null}

      {showBlog ? (
        <div id="blog" className="scroll-mt-24">
          <ProjectBlog project={stack.slug} t={t} />
        </div>
      ) : null}

      {tracked ? <ProjectSupport project={stack.slug} counts={data.support ?? null} href={href("support", null)} t={t} /> : null}

      {tracked ? <ProjectTasksCard tasks={data.tasks} project={stack.slug} projects={data.projects} today={londonDate(new Date())} me={me} canWrite={canWrite} /> : null}

      <div className="bos-accs">
        {folds.map((fold, index) => (
          <details key={fold.key} className="bos-acc bos-card" open={index === 0} data-phone-hidden={HIDDEN_ON_PHONE.has(fold.key) ? "" : undefined}>
            <summary className="bos-acc__head">
              <span className="bos-h3">{fold.title}</span>
              <span className="bos-chip__count">{fold.count}</span>
              <ChevronDownIcon size={16} className="bos-acc__chev" />
            </summary>
            {fold.body}
          </details>
        ))}
      </div>
    </div>
  );
}

function Links({ group, t }: { group: StackGroup; t: BosTranslate }) {
  return (
    <div className="bos-hub-group">
      <ul className="bos-hub-links">
        {group.links.map((link) => (
          <li key={link.label}>
            <HubLink link={link} t={t} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function ServerHost({ host, t }: { host: ServerProvider; t: BosTranslate }) {
  const name = host.provider ?? t("sections.today.providerNotRecorded");
  return (
    <div className="bos-hub-host">
      <p className="bos-hub-link__title">
        {host.logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- tiny static favicon; next/image adds nothing here.
          <img src={host.logo} alt="" width={16} height={16} className="bos-hub-provider-logo" />
        ) : (
          <ServerIcon size={16} />
        )}
        {host.href ? (
          <a className="bos-link bos-hub-link__label" href={host.href} target="_blank" rel="noopener noreferrer" title={name}>
            {name}
          </a>
        ) : (
          <span className={`bos-hub-link__label${host.provider ? "" : " text-[var(--color-text-dim)]"}`} title={name}>
            {name}
          </span>
        )}
        <span className="bos-caption">· {host.servers.length}</span>
      </p>
      {host.note ? (
        <p className="bos-caption truncate" title={stackText(host.note, t)}>
          {stackText(host.note, t)}
        </p>
      ) : null}
      <ul className="bos-hub-servers" aria-label={t("sections.today.serversOf", { name })}>
        {host.servers.map((server) => (
          <li key={server.place} className="bos-hub-server" title={stackText(server.role, t)}>
            <span aria-hidden>{server.flag}</span>
            <span className="whitespace-nowrap">{stackText(server.place, t)}</span>
            {server.role ? <span className="bos-caption">· {stackText(server.role, t)}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
