import { hasProjectLogo, ProjectLogo } from "@/components/project-logo";
import { KpiCard } from "@/components/business-os/admin/parts";
import { HubLink } from "@/components/business-os/admin/project-links";
import { ProjectLiveDot, ProjectLiveList } from "@/components/business-os/admin/project-status";
import { AudienceIcon, ChevronDownIcon, ChevronLeftIcon, ServerIcon } from "@/components/business-os/ui/icons";
import { ProfitIcon, SalesIcon } from "@/components/business-os/admin/sections/glyphs";
import { ButtonLink, Card, Notice, StatusPill } from "@/components/business-os/ui/primitives";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { PROJECT_STACKS, type ServerProvider, type StackGroup } from "@/lib/business-os/projects/stack";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { mauFor, projectFigures, sourceStateFor } from "@/lib/business-os/workspace/derive";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { groupDigits, periodLabel } from "@/lib/business-os/workspace/format";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";
import type { ReactNode } from "react";

const BASE = "/admin" as const;
const INFRA_GROUPS = new Set<StackGroup["title"]>(["Hosting", "Backend"]);
const FINANCE_GROUP: StackGroup["title"] = "Stores & billing";

/**
 * One product's page, in the order you work it: is it up and is its data flowing, how is it doing,
 * then where its money, servers and consoles live, each folded so the page reads at a glance.
 */
export async function ProjectPage({ query, data }: { query: WorkspaceQuery; data: WorkspaceData }) {
  const { dictionary, locale } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  const stack = PROJECT_STACKS.find((item) => item.slug === query.project);
  if (!stack) {
    return <Notice tone="warn">{t("sections.today.noProject", { name: query.project ?? "—" })}</Notice>;
  }
  const tracked = data.projects.some((row) => row.slug === stack.slug);
  const source = tracked ? sourceStateFor(data, stack.slug, t) : null;
  const mau = tracked ? mauFor(data, stack.slug) : null;
  const figures = projectFigures(data, stack.slug);
  const href = (section: string, project: string | null) => workspaceHref(BASE, query, { section, project, metric: null });
  const period = periodLabel(query, locale);

  const finance = stack.groups.filter((group) => group.title === FINANCE_GROUP);
  const infra = stack.groups.filter((group) => INFRA_GROUPS.has(group.title));
  const other = stack.groups.filter((group) => group.title !== FINANCE_GROUP && !INFRA_GROUPS.has(group.title));
  const serverCount = stack.servers?.reduce((sum, host) => sum + host.servers.length, 0) ?? 0;
  const folds: { key: string; title: string; count: number; body: ReactNode }[] = [
    ...finance.map((group) => ({ key: group.title, title: group.title, count: group.links.length, body: <Links group={group} /> })),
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
                    providerWord: stack.servers.length === 1 ? t("sections.today.provider") : t("sections.today.providers"),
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
    ...infra.map((group) => ({ key: group.title, title: group.title, count: group.links.length, body: <Links group={group} /> })),
    ...other.map((group) => ({ key: group.title, title: group.title, count: group.links.length, body: <Links group={group} /> })),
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
          <KpiCard label={t("sections.overview.kpiSales")} icon={<SalesIcon />} metric={figures.sales} caption={figures.limit ?? period} href={href("sales", stack.slug)} t={t} />
          <KpiCard label={t("sections.overview.kpiProfit")} icon={<ProfitIcon />} metric={figures.profit} caption={period} href={href("reports", stack.slug)} t={t} />
          <KpiCard
            label={t("sections.overview.kpiUsers")}
            icon={<AudienceIcon />}
            value={mau === null ? "—" : groupDigits(String(mau))}
            href={href("traffic", stack.slug)}
            caption={mau === null ? t("sections.overview.noAnalytics") : t("sections.today.mauTitle")}
            t={t}
          />
        </div>
      ) : (
        <Notice>{t("sections.projects.untrackedBody")}</Notice>
      )}

      <div className="bos-accs">
        {folds.map((fold, index) => (
          <details key={fold.key} className="bos-acc bos-card" open={index === 0}>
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

function Links({ group }: { group: StackGroup }) {
  return (
    <div className="bos-hub-group">
      <ul className="bos-hub-links">
        {group.links.map((link) => (
          <li key={link.label}>
            <HubLink link={link} />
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
        <p className="bos-caption truncate" title={host.note}>
          {host.note}
        </p>
      ) : null}
      <ul className="bos-hub-servers" aria-label={`${name} servers`}>
        {host.servers.map((server) => (
          <li key={server.place} className="bos-hub-server" title={server.role}>
            <span aria-hidden>{server.flag}</span>
            <span className="whitespace-nowrap">{server.place}</span>
            {server.role ? <span className="bos-caption">· {server.role}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
