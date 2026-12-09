"use client";

import { useState, type ReactNode } from "react";
import { hasProjectLogo, ProjectLogo } from "@/components/project-logo";
import { useBosT } from "@/components/business-os/i18n-provider";
import { KpiCard, StatTile } from "@/components/business-os/admin/parts";
import { HubLink } from "@/components/business-os/admin/project-links";
import { ProjectLiveDot, ProjectLiveList, useHealth } from "@/components/business-os/admin/project-status";
import { CashIcon, ChartIcon, ChevronDownIcon, ChevronRightIcon, GoogleAnalyticsIcon, ProjectIcon, SalesIcon, SourcesIcon } from "@/components/business-os/ui/icons";
import { Sheet, useIsMobile } from "@/components/business-os/ui/overlay";
import { Button, ButtonLink, Card, CardHead, Chip, EmptyState, Notice, StatusPill, type Tone } from "@/components/business-os/ui/primitives";
import { inProjectScope, type ProjectScope } from "@/components/business-os/admin/sections/project-scope";
import { stackText, type StackGroup } from "@/lib/business-os/projects/stack";
import type { HealthResult } from "@/lib/business-os/projects/health";
import type { BosTranslate } from "@/lib/business-os/t";
import { formatMoney, groupDigits, reasonText } from "@/lib/business-os/workspace/format";
import type { MoneyMetric } from "@/lib/business-os/workspace/present";

export type ProjectItem = {
  slug: string;
  name: string;
  tagline: string | null;
  /** Null when the product has links but no business_os.projects row. */
  state: string | null;
  reporting: boolean | null;
  exclusion: string | null;
  source: { status: string; label: string; tone: Tone } | null;
  mau: number | null;
  figures: { sales: MoneyMetric | null; net: MoneyMetric | null; profit: MoneyMetric | null; limit: string | null } | null;
  health: string[];
  groups: StackGroup[];
  pageHref: string | null;
  figuresHref: string | null;
};

type Group = "reporting" | "setup" | "links";
const GROUPS: Group[] = ["reporting", "setup", "links"];
const GROUP_TONE = { reporting: 3, setup: 1 } as const;

function groupOf(item: ProjectItem): Group {
  if (item.state === null) return "links";
  return item.reporting ? "reporting" : "setup";
}

type Health = Map<string, HealthResult> | null;

/** 0 when a site is down, 1 when the data source fails, 2 when all is well. Problems sort first. */
function trouble(item: ProjectItem, health: Health): number {
  if (item.health.some((url) => health?.get(url)?.up === false)) return 0;
  if (item.source?.status === "failing" || item.source?.status === "degraded") return 1;
  return 2;
}

const money = (metric: MoneyMetric | null | undefined, t: BosTranslate) => formatMoney(metric?.amount ?? null, metric?.currency ?? null, t);

export function ProjectsBoard({ items, sales, period, sourcesHref }: { items: ProjectItem[]; sales: MoneyMetric | null; period: string; sourcesHref: string }) {
  const t = useBosT();
  const mobile = useIsMobile();
  const health = useHealth();
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  const [scope, setScope] = useState<ProjectScope | null>(null);
  const toggle = (next: ProjectScope) => setScope((current) => (current === next ? null : next));

  const tracked = items.filter((item) => item.state !== null);
  const reporting = tracked.filter((item) => item.reporting).length;
  const urls = [...new Set(items.flatMap((item) => item.health))];
  const checked = urls.map((url) => health?.get(url)).filter((result): result is HealthResult => Boolean(result));
  const up = checked.filter((result) => result.up).length;
  const synced = tracked.filter((item) => item.source?.status === "synced").length;
  const failing = tracked.filter((item) => item.source?.status === "failing" || item.source?.status === "degraded").length;
  const groups = GROUPS.map((group) => ({
    group,
    items: items.filter((item) => groupOf(item) === group && (!scope || inProjectScope(item, scope, health))).sort((a, b) => trouble(a, health) - trouble(b, health) || a.name.localeCompare(b.name)),
  })).filter((entry) => entry.items.length > 0);
  const selected = openSlug ? items.find((item) => item.slug === openSlug) : undefined;
  const allUp = checked.length === urls.length && up === urls.length;

  return (
    <div className="flex flex-col gap-4">
      <div className="bos-srv-head">
        <span className="bos-live" data-tone={checked.length < urls.length ? "pending" : allUp ? "ok" : "bad"}>
          <span className="bos-live__dot" aria-hidden />
          {checked.length < urls.length ? t("sections.projects.checking") : allUp ? t("sections.projects.allUp") : t("sections.projects.someDown", { n: urls.length - up })}
        </span>
        <span>{t("sections.projects.everyMinute")}</span>
        <span>{t("sections.projects.figuresFor", { period })}</span>
      </div>

      <div className="bos-kpis">
        <KpiCard
          label={t("sections.projects.kpi.projects")}
          icon={<ProjectIcon />}
          value={`${tracked.length}/${items.length}`}
          caption={t("sections.projects.kpi.projectsCaption", { n: reporting })}
          onClick={() => toggle("reporting")}
          pressed={scope === "reporting"}
          t={t}
        />
        <KpiCard
          label={t("sections.projects.kpi.sites")}
          icon={<ChartIcon />}
          value={checked.length < urls.length ? "…" : `${up}/${urls.length}`}
          delta={checked.length < urls.length ? null : up < urls.length ? { text: t("sections.projects.someDown", { n: urls.length - up }), tone: "bad" } : { text: t("sections.projects.allUp"), tone: "ok" }}
          onClick={() => toggle("down")}
          pressed={scope === "down"}
          t={t}
        />
        <KpiCard
          label={t("sections.projects.kpi.sources")}
          icon={<SourcesIcon />}
          value={`${synced}/${tracked.length}`}
          delta={failing ? { text: t("sections.projects.kpi.failing", { n: failing }), tone: "bad" } : null}
          caption={t("sections.projects.kpi.sourcesCaption")}
          onClick={() => toggle("failing")}
          pressed={scope === "failing"}
          t={t}
        />
        <KpiCard label={t("sections.projects.kpi.sales")} icon={<SalesIcon />} metric={sales} caption={period} t={t} />
      </div>

      {scope ? (
        <div className="bos-notes-active">
          <span className="bos-caption min-w-0 flex-1 truncate">{t("sections.projects.showing", { label: t(`sections.projects.scope.${scope}`), n: groups.reduce((sum, entry) => sum + entry.items.length, 0) })}</span>
          <Button variant="ghost" size="sm" onClick={() => setScope(null)}>
            {t("sections.notes.clear")}
          </Button>
        </div>
      ) : null}

      <Card>
        <CardHead
          title={t("sections.projects.listTitle")}
          meta={t("sections.projects.listMeta", { n: items.length })}
          actions={
            <a className="bos-caption bos-link" href={sourcesHref}>
              {t("sections.today.openSources")}
            </a>
          }
        />
        {groups.length === 0 ? (
          <EmptyState icon={<ProjectIcon />} title={t("sections.projects.noneInScope")}>
            <Button size="sm" onClick={() => setScope(null)}>
              {t("sections.notes.clear")}
            </Button>
          </EmptyState>
        ) : null}
        {groups.map(({ group, items: rows }) => {
          const label = t(`sections.projects.groups.${group}`);
          return (
            <section key={group} className="bos-srv-group" aria-label={label}>
              <header className="bos-srv-group__head">
                {group === "links" ? <Chip variant="spec">{label}</Chip> : <Chip variant="role" tone={GROUP_TONE[group]}>{label}</Chip>}
                <span className="bos-chip__count">{rows.length}</span>
                <span className="bos-srv-health">{t(`sections.projects.groupHint.${group}`)}</span>
              </header>
              <ul className="bos-srv-list">
                {rows.map((item) => (
                  <ProjectRow
                    key={item.slug}
                    item={item}
                    down={trouble(item, health) === 0}
                    expanded={openSlug === item.slug}
                    inline={!mobile}
                    onToggle={() => setOpenSlug(openSlug === item.slug ? null : item.slug)}
                    t={t}
                  >
                    {openSlug === item.slug && !mobile ? <ProjectDetail item={item} t={t} /> : null}
                  </ProjectRow>
                ))}
              </ul>
            </section>
          );
        })}
      </Card>

      {mobile ? (
        <Sheet
          open={Boolean(selected)}
          onClose={() => setOpenSlug(null)}
          title={
            selected ? (
              <span className="flex min-w-0 items-center gap-2">
                {hasProjectLogo(selected.slug) ? <ProjectLogo project={selected.slug} alt="" size={20} /> : null}
                <span className="truncate">{selected.name}</span>
              </span>
            ) : (
              ""
            )
          }
        >
          {selected ? <ProjectDetail item={selected} t={t} /> : null}
        </Sheet>
      ) : null}
    </div>
  );
}

function ProjectChips({ item, t }: { item: ProjectItem; t: BosTranslate }) {
  if (item.state === null) return <Chip variant="spec">{t("sections.projects.notTracked")}</Chip>;
  return (
    <>
      <Chip variant="role" tone={item.state === "verified" ? 3 : 4}>
        {t(`sections.projects.state.${item.state === "verified" ? "verified" : "unverified"}`)}
      </Chip>
      <Chip variant="spec">{item.reporting ? t("sections.projects.reportingOn") : t("sections.projects.reportingOff")}</Chip>
      {item.source ? <StatusPill tone={item.source.tone} label={item.source.label} compact t={t} /> : null}
    </>
  );
}

function ProjectRow({
  item,
  down,
  expanded,
  inline,
  onToggle,
  t,
  children,
}: {
  item: ProjectItem;
  down: boolean;
  expanded: boolean;
  inline: boolean;
  onToggle: () => void;
  t: BosTranslate;
  children: ReactNode;
}) {
  const detailId = `project-${item.slug}-detail`;
  const shownInline = expanded && inline;
  return (
    <li id={`project-${item.slug}`} className="bos-srv bos-proj" data-open={shownInline ? "" : undefined} data-status={down ? "down" : undefined}>
      <div className="bos-srv__row">
        <button type="button" className="bos-srv__open" aria-expanded={expanded} aria-controls={shownInline ? detailId : undefined} onClick={onToggle}>
          <span className="bos-srv__flag bos-proj__logo" aria-hidden>
            {hasProjectLogo(item.slug) ? <ProjectLogo project={item.slug} alt="" size={22} /> : <ProjectIcon size={18} />}
          </span>
          <span className="bos-srv__name">
            <span className="bos-row__title">{item.name}</span>
            <span className="bos-caption truncate">{item.tagline ?? item.slug}</span>
          </span>
          <span className="bos-srv__chips">
            <ProjectChips item={item} t={t} />
          </span>
          <span className="bos-srv__load bos-proj__stats">
            {item.figures ? (
              <span className="bos-proj__stat">
                <span className="bos-num">{money(item.figures.sales, t)}</span>
                <span className="bos-caption">{t("sections.projects.sales")}</span>
              </span>
            ) : null}
            {item.mau !== null ? (
              <span className="bos-proj__stat">
                <span className="bos-num">{groupDigits(String(item.mau))}</span>
                <span className="bos-caption inline-flex items-center gap-1">
                  <GoogleAnalyticsIcon size={12} />
                  {t("sections.projects.users")}
                </span>
              </span>
            ) : null}
          </span>
          <span className="bos-srv__spark" />
          <span className="bos-srv__status">{item.health.length ? <ProjectLiveDot urls={item.health} /> : <span className="bos-caption">{t("sections.projects.noSites")}</span>}</span>
          <ChevronDownIcon size={16} className="bos-srv__chev" />
        </button>
        {item.pageHref ? (
          <a className="bos-btn bos-proj__open" data-variant="ghost" data-size="sm" href={item.pageHref} title={t("sections.projects.openPage")}>
            <span className="bos-desktop-only">{t("sections.projects.openPage")}</span>
            <ChevronRightIcon size={16} />
          </a>
        ) : null}
      </div>
      {shownInline ? (
        <div id={detailId} className="bos-srv__detail">
          {children}
        </div>
      ) : null}
    </li>
  );
}

function ProjectDetail({ item, t }: { item: ProjectItem; t: BosTranslate }) {
  const figures = item.figures;
  return (
    <div className="bos-proj-detail">
      <div className="bos-srv-detail__actions">
        {item.pageHref ? (
          <ButtonLink href={item.pageHref} size="sm" variant="primary">
            {t("sections.projects.openPage")}
          </ButtonLink>
        ) : null}
        {item.figuresHref ? (
          <ButtonLink href={item.figuresHref} size="sm">
            {t("sections.projects.openFigures")}
          </ButtonLink>
        ) : null}
        <span className="bos-caption bos-mono bos-srv-detail__fresh">{item.slug}</span>
      </div>

      {item.exclusion ? <Notice tone="warn">{t("sections.projects.excluded", { reason: item.exclusion })}</Notice> : null}

      {figures ? (
        <div className="bos-srv-detail__tiles">
          <StatTile icon={<SalesIcon size={14} />} label={t("sections.projects.tile.sales")} value={money(figures.sales, t)} caption={reasonText(figures.limit, t) ?? t("sections.projects.tile.salesCaption")} />
          <StatTile icon={<CashIcon size={14} />} label={t("sections.projects.tile.net")} value={money(figures.net, t)} caption={t("sections.projects.tile.netCaption")} />
          <StatTile
            icon={<ChartIcon size={14} />}
            label={t("sections.projects.tile.profit")}
            value={money(figures.profit, t)}
            caption={t("sections.projects.tile.profitCaption")}
            tone={figures.profit?.amount?.startsWith("-") ? "bad" : undefined}
          />
          <StatTile
            icon={<GoogleAnalyticsIcon size={14} />}
            label={t("sections.projects.tile.users")}
            value={item.mau === null ? "—" : groupDigits(String(item.mau))}
            caption={item.mau === null ? t("sections.projects.tile.usersNone") : t("sections.projects.tile.usersCaption")}
          />
        </div>
      ) : (
        <Notice>{t("sections.projects.untrackedBody")}</Notice>
      )}

      <div className="bos-proj-detail__cols">
        {item.health.length ? (
          <Card>
            <CardHead title={t("sections.projects.sites")} meta={t("sections.projects.everyMinute")} />
            <div className="bos-hub-group">
              <ProjectLiveList urls={item.health} />
            </div>
          </Card>
        ) : null}
        {item.source ? (
          <Card>
            <CardHead title={t("sections.projects.data")} />
            <div className="bos-hub-group">
              <StatusPill tone={item.source.tone} label={item.source.label} t={t} />
            </div>
          </Card>
        ) : null}
        {item.groups.map((group) => (
          <details key={group.title} className="bos-acc bos-card">
            <summary className="bos-acc__head">
              <span className="bos-h3">{stackText(group.title, t)}</span>
              <span className="bos-chip__count">{group.links.length}</span>
              <ChevronDownIcon size={16} className="bos-acc__chev" />
            </summary>
            <div className="bos-hub-group">
              <ul className="bos-hub-links">
                {group.links.map((link) => (
                  <li key={link.label}>
                    <HubLink link={link} t={t} />
                  </li>
                ))}
              </ul>
            </div>
          </details>
        ))}
      </div>
    </div>
  );
}
