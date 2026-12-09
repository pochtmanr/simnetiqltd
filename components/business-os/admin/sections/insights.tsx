import type { ReactNode } from "react";
import { KpiCard, percentDelta } from "@/components/business-os/admin/parts";
import { SeriesChart, type ChartRow } from "@/components/business-os/ui/charts";
import { AudienceIcon, ChevronDownIcon, ExternalIcon } from "@/components/business-os/ui/icons";
import { ProviderIcon, providerLabel } from "@/components/business-os/ui/provider-icon";
import { ButtonLink, Card, CardHead, EmptyState, Notice, Section, StatusPill, type Tone } from "@/components/business-os/ui/primitives";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import type { BosLocale } from "@/lib/business-os/i18n";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { digitSeparator, formatDateTime, formatMoney, formatShortDate, groupDigits, humanize, periodLabel } from "@/lib/business-os/workspace/format";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { mauFor } from "@/lib/business-os/workspace/derive";
import { periodValue, rcCurrency } from "@/lib/business-os/rc/view";
import { rcMoney, rcPct, rcProjectName } from "@/components/business-os/admin/sections/rc-subscriptions";
import { audienceSites, type AudienceGa4, type AudienceGsc, type AudienceSite, type AudienceTotal, type GscItem } from "@/lib/business-os/web/audience";
import type { WebData, WebProvider } from "@/lib/business-os/web/types";
import { webErrorText } from "@/lib/business-os/web/view";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";
import { funnelDenominators, readTrafficReports } from "@/lib/business-os/workspace/present";

const BASE = "/admin" as const;
const K = "sections.insights";
/** Rows of a breakdown shown before the rest is folded. */
const TOP_ROWS = 10;

type Ctx = {
  t: BosTranslate;
  locale: BosLocale;
  query: WorkspaceQuery;
  data: WorkspaceData;
  web: Exclude<WebData, { error: string }> | null;
  sourcesHref: string;
  count: (value: number | null) => string | null;
  siteName: (site: AudienceSite) => string;
};

function titled(provider: string, text: string) {
  return (
    <span className="inline-flex items-center gap-2">
      <ProviderIcon provider={provider} />
      {text}
    </span>
  );
}

/* ---------- Audience ---------- */

export async function Audience({ query, data }: { query: WorkspaceQuery; data: WorkspaceData }) {
  const { dictionary, locale } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  if ("error" in data.snapshots) return <Notice>{t(`${K}.audienceUnavailable`)}</Notice>;
  const web = data.web && !("error" in data.web) ? data.web : null;
  const sites = audienceSites(web?.sites ?? [], data.snapshots.rows);
  const projectName = (slug: string) => data.projects.find((row) => row.slug === slug)?.name ?? humanize(slug);
  const separator = digitSeparator(t);
  const ctx: Ctx = {
    t,
    locale,
    query,
    data,
    web,
    sourcesHref: workspaceHref(BASE, query, { section: "integrations", metric: null }),
    count: (value) => (value === null ? null : groupDigits(String(Math.round(value)), separator)),
    siteName: (site) => (site.project ? projectName(site.project) : (site.domain ?? site.slug)),
  };
  const sources = (
    <ButtonLink size="sm" href={ctx.sourcesHref}>
      {t(`${K}.openSources`)}
    </ButtonLink>
  );
  const listFailed = data.web && "error" in data.web ? <Notice tone="warn">{t("sections.web.unavailable")}</Notice> : null;

  const projects = [...new Set(sites.flatMap((site) => (site.project ? [site.project] : [])))];
  const scoped = query.project ? sites.filter((site) => site.project === query.project) : null;
  const siteHref = (project: string | null) => workspaceHref(BASE, query, { project, metric: null });
  /** The period note and the reading guide only make sense beside figures. */
  const hasFigures = (scoped ?? sites).some((site) => site.ga4.state === "ready" || site.gsc.state === "ready");

  return (
    <div className="flex flex-col gap-8">
      {/* Header: which website, and what period the figures cover. */}
      {sites.length > 0 ? (
        <div className="bos-rchead">
          <nav className="bos-seg" aria-label={t(`${K}.siteFilter`)}>
            <a className="bos-seg__item" href={siteHref(null)} aria-current={!query.project ? "true" : undefined}>
              {t(`${K}.allSites`)}
            </a>
            {projects.map((slug) => (
              <a key={slug} className="bos-seg__item" href={siteHref(slug)} aria-current={query.project === slug ? "true" : undefined}>
                {projectName(slug)}
              </a>
            ))}
          </nav>
          <div className="bos-rchead__meta">
            {scoped?.map((site) => (site.domain ? <SiteLink key={site.slug} domain={site.domain} /> : null))}
            {hasFigures ? <span className="bos-caption">{t(`${K}.windowsNote`)}</span> : null}
          </div>
        </div>
      ) : null}
      {listFailed}

      {sites.length === 0 ? (
        <Card>
          <EmptyState icon={<AudienceIcon />} title={t(`${K}.noAnalyticsTitle`)} action={sources}>
            {t(`${K}.noAnalyticsBody`)}
          </EmptyState>
        </Card>
      ) : scoped === null ? (
        <SitesOverview sites={sites} ctx={ctx} />
      ) : scoped.length === 0 ? (
        <Card>
          <EmptyState icon={<AudienceIcon />} title={t(`${K}.noSiteTitle`)} action={sources}>
            {t(`${K}.noSiteBody`, { project: projectName(query.project ?? "") })}
          </EmptyState>
        </Card>
      ) : (
        scoped.map((site) => <SiteDetail key={site.slug} site={site} ctx={ctx} />)
      )}

      <RevenuePerVisitor query={query} data={data} t={t} />
      <Funnel ctx={ctx} />

      {hasFigures ? (
        <Folded title={t(`${K}.aboutTitle`)}>
          <ul className="bos-caption flex list-disc flex-col gap-1.5 pl-4">
            <li>{t(`${K}.about.users`)}</li>
            <li>{t(`${K}.about.rows`)}</li>
            <li>{t(`${K}.about.zones`)}</li>
          </ul>
        </Folded>
      ) : null}
    </div>
  );
}

function SiteLink({ domain }: { domain: string }) {
  return (
    <a className="bos-link inline-flex items-center gap-1 text-[0.8125rem]" href={`https://${domain}`} target="_blank" rel="noreferrer">
      {domain}
      <ExternalIcon size={14} />
    </a>
  );
}

function Folded({ title, children, id }: { title: ReactNode; children: ReactNode; id?: string }) {
  return (
    <details className="bos-acc bos-card" id={id}>
      <summary className="bos-acc__head">
        <span className="bos-h3">{title}</span>
        <ChevronDownIcon size={16} className="bos-acc__chev" />
      </summary>
      <div className="flex flex-col gap-8 p-3 md:p-5">{children}</div>
    </details>
  );
}

/* ---------- Setup and status ---------- */

/** One sentence on why a provider has no figures, or why the figures shown are old. */
function stateText(site: AudienceSite, provider: WebProvider, ctx: Ctx): string {
  const view = site[provider];
  const row = ctx.web?.sites.find((item) => item.slug === site.slug);
  const reason = view.error ? webErrorText(view.error, { provider, email: ctx.web?.serviceAccount ?? null, propertyId: row?.ga4PropertyId ?? null, siteUrl: row?.gscSiteUrl ?? null }, ctx.t) : "";
  if (view.state === "ready") return ctx.t(`${K}.state.${provider}.stale`, { when: formatDateTime(view.dataAsOf, "—", ctx.locale), reason });
  return ctx.t(`${K}.state.${provider}.${view.state}`, { reason });
}

function siteStatus(site: AudienceSite): { key: string; tone: Tone } {
  const states = [site.ga4.state, site.gsc.state];
  const ready = states.filter((state) => state === "ready").length;
  if (site.ga4.error || site.gsc.error) return { key: "error", tone: ready ? "warn" : "bad" };
  if (ready === 2) return { key: "ok", tone: "ok" };
  if (ready === 1) return { key: "partial", tone: "warn" };
  if (states.some((state) => state === "waiting" || state === "empty")) return { key: "waiting", tone: "info" };
  return { key: "setup", tone: "muted" };
}

/** A site with no figures from either provider: one card that says what is missing and where to fix it. */
function SetupState({ site, ctx }: { site: AudienceSite; ctx: Ctx }) {
  const { t } = ctx;
  const untouched = site.ga4.state === "not_set" && site.gsc.state === "not_set";
  return (
    <Card>
      <EmptyState
        icon={<AudienceIcon />}
        title={t(untouched ? `${K}.setupTitle` : `${K}.noDataTitle`, { site: site.domain ?? ctx.siteName(site) })}
        action={
          <ButtonLink variant="primary" size="sm" href={ctx.sourcesHref}>
            {t(`${K}.openSources`)}
          </ButtonLink>
        }
      >
        <ul className="flex flex-col gap-2 text-left">
          {(["ga4", "gsc"] as const).map((provider) => (
            <li key={provider} className="flex items-start gap-2">
              <ProviderIcon provider={provider} className="mt-0.5" />
              <span>{stateText(site, provider, ctx)}</span>
            </li>
          ))}
        </ul>
      </EmptyState>
    </Card>
  );
}

/** Why one provider's group has no figures, or shows old ones. Null when there is nothing to say. */
function ProviderNotice({ site, provider, ctx }: { site: AudienceSite; provider: WebProvider; ctx: Ctx }) {
  const view = site[provider];
  if (view.state === "ready" && !view.error) return null;
  return (
    <Notice
      tone={view.error ? "warn" : "info"}
      action={
        <a className="bos-link shrink-0 text-[0.8125rem]" href={ctx.sourcesHref}>
          {ctx.t(`${K}.openSources`)}
        </a>
      }
    >
      {stateText(site, provider, ctx)}
    </Notice>
  );
}

/** "Data as of …", once per provider. */
function Freshness({ view, ctx }: { view: AudienceGa4 | AudienceGsc; ctx: Ctx }) {
  return <span className="bos-caption">{ctx.t(view.imported ? `${K}.asOfImported` : `${K}.asOf`, { when: formatDateTime(view.dataAsOf, "—", ctx.locale) })}</span>;
}

/* ---------- All sites ---------- */

function SitesOverview({ sites, ctx }: { sites: AudienceSite[]; ctx: Ctx }) {
  const { t, count } = ctx;
  const head: [string | null, string][] = [
    [null, t(`${K}.colSite`)],
    ["ga4", t(`${K}.colUsers30`)],
    ["ga4", t(`${K}.colSessions`)],
    ["ga4", t(`${K}.colPageViews`)],
    ["gsc", t(`${K}.colClicks`)],
    ["gsc", t(`${K}.colImpressions`)],
    ["gsc", t(`${K}.ctr`)],
    [null, t(`${K}.colStatus`)],
  ];
  const company = sites.filter((site) => !site.project);
  return (
    <>
      <Section title={t(`${K}.overviewTitle`)} description={t(`${K}.overviewDesc`)}>
        <Card className="overflow-hidden">
          <div className="bos-table-wrap">
            <table className="bos-table" aria-label={t(`${K}.overviewTitle`)}>
              <thead>
                <tr>
                  {head.map(([provider, label], index) => (
                    <th key={label} data-align={index > 0 && index < head.length - 1 ? "end" : undefined}>
                      {provider ? titled(provider, label) : label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sites.map((site) => {
                  const status = siteStatus(site);
                  const users = site.ga4.users.find((item) => item.days === 30)?.value ?? null;
                  const cells = [users, site.ga4.totals?.sessions.value ?? null, site.ga4.totals?.pageViews.value ?? null, site.gsc.totals?.clicks.value ?? null, site.gsc.totals?.impressions.value ?? null];
                  return (
                    <tr key={site.slug}>
                      <td>
                        <a className="font-medium hover:underline" href={site.project ? workspaceHref(BASE, ctx.query, { project: site.project, metric: null }) : `#audience-${site.slug}`}>
                          {ctx.siteName(site)}
                        </a>
                        <span className="bos-caption block">{site.project ? site.domain : t(`${K}.companySite`)}</span>
                      </td>
                      {cells.map((value, index) => (
                        <td key={index} data-align="end" className="bos-num">
                          {count(value) ?? "—"}
                        </td>
                      ))}
                      <td data-align="end" className="bos-num">
                        {rcPct(site.gsc.totals?.ctr ?? null) ?? "—"}
                      </td>
                      <td>
                        <StatusPill tone={status.tone} label={t(`${K}.status.${status.key}`)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </Section>
      {company.length > 0 ? (
        <div className="flex flex-col gap-3">
          {company.map((site) => (
            <Folded key={site.slug} id={`audience-${site.slug}`} title={`${ctx.siteName(site)} · ${t(`${K}.companySite`)}`}>
              <SiteDetail site={site} ctx={ctx} />
            </Folded>
          ))}
        </div>
      ) : null}
    </>
  );
}

/* ---------- One site ---------- */

function SiteDetail({ site, ctx }: { site: AudienceSite; ctx: Ctx }) {
  const { t, locale, count } = ctx;
  const { ga4, gsc } = site;
  if (ga4.state !== "ready" && gsc.state !== "ready") return <SetupState site={site} ctx={ctx} />;

  const icon = (provider: WebProvider) => <ProviderIcon provider={provider} />;
  const last = t(`${K}.last28`);
  const delta = (total: AudienceTotal) => {
    if (total.previous === null || total.previous === 0) return null;
    const change = ((total.value - total.previous) / total.previous) * 100;
    return percentDelta(change, t(`${K}.vsPrevious28`, { change: `${change > 0 ? "+" : ""}${Math.round(change)}%` }), change > 0);
  };
  const chart = (rows: Record<string, unknown>[], keys: string[]): ChartRow[] =>
    rows.map((row) => {
      const point: ChartRow = { label: formatShortDate(String(row.date), locale) };
      for (const key of keys) {
        const value = row[key];
        point[key] = typeof value === "number" ? value : null;
      }
      return point;
    });
  const gscRows = (items: GscItem[], label: (item: GscItem) => { text: string; title?: string }) =>
    items.map((item) => {
      const shown = label(item);
      return { key: item.label, title: shown.title ?? shown.text, cells: [shown.text, count(item.clicks), count(item.impressions), rcPct(item.ctr), item.position === null ? null : item.position.toFixed(1)] };
    });
  const gscHead = (first: string) => [first, t(`${K}.clicks`), t(`${K}.impressions`), t(`${K}.ctr`), t(`${K}.colPosition`)];
  /** A search page as its path on this site; the full address stays in the tooltip. */
  const pagePath = (item: GscItem) => {
    const prefix = site.domain ? item.label.replace(/^https?:\/\/(www\.)?/, "") : item.label;
    return { text: site.domain && prefix.startsWith(site.domain) ? prefix.slice(site.domain.length) || "/" : item.label, title: item.label };
  };
  const device = (item: GscItem) => ({ text: ["DESKTOP", "MOBILE", "TABLET"].includes(item.label) ? t(`${K}.device.${item.label}`) : humanize(item.label.toLowerCase()) });

  return (
    <>
      <Section title={titled("ga4", providerLabel("ga4", t))} description={ga4.state === "ready" ? t(`${K}.gaDesc`) : undefined} actions={ga4.state === "ready" ? <Freshness view={ga4} ctx={ctx} /> : undefined}>
        <ProviderNotice site={site} provider="ga4" ctx={ctx} />
        {ga4.state === "ready" ? (
          <div className="bos-kpis" data-six={ga4.users.length === 3 && ga4.totals ? "" : undefined}>
            {ga4.users.map((item) => (
              <KpiCard key={item.days} icon={icon("ga4")} label={t(`${K}.users`, { n: item.days })} value={count(item.value)} t={t} />
            ))}
            {ga4.totals ? (
              <>
                <KpiCard icon={icon("ga4")} label={t(`${K}.sessions`)} value={count(ga4.totals.sessions.value)} spark={ga4.totals.sessions.spark} delta={delta(ga4.totals.sessions)} caption={last} t={t} />
                <KpiCard icon={icon("ga4")} label={t(`${K}.pageViews`)} value={count(ga4.totals.pageViews.value)} spark={ga4.totals.pageViews.spark} delta={delta(ga4.totals.pageViews)} caption={last} t={t} />
                <KpiCard icon={icon("ga4")} label={t(`${K}.newUsers`)} value={count(ga4.totals.newUsers.value)} spark={ga4.totals.newUsers.spark} delta={delta(ga4.totals.newUsers)} caption={last} t={t} />
              </>
            ) : null}
          </div>
        ) : null}
      </Section>

      <Section title={titled("gsc", providerLabel("gsc", t))} description={gsc.state === "ready" ? t(`${K}.gscDesc`) : undefined} actions={gsc.state === "ready" ? <Freshness view={gsc} ctx={ctx} /> : undefined}>
        <ProviderNotice site={site} provider="gsc" ctx={ctx} />
        {gsc.totals ? (
          <div className="bos-kpis">
            <KpiCard icon={icon("gsc")} label={t(`${K}.clicks`)} value={count(gsc.totals.clicks.value)} spark={gsc.totals.clicks.spark} caption={last} t={t} />
            <KpiCard icon={icon("gsc")} label={t(`${K}.impressions`)} value={count(gsc.totals.impressions.value)} spark={gsc.totals.impressions.spark} caption={last} t={t} />
            <KpiCard icon={icon("gsc")} label={t(`${K}.ctr`)} value={rcPct(gsc.totals.ctr)} caption={t(`${K}.ctrCaption`)} t={t} />
            <KpiCard icon={icon("gsc")} label={t(`${K}.position`)} value={gsc.totals.position === null ? null : gsc.totals.position.toFixed(1)} caption={t(`${K}.positionCaption`)} t={t} />
          </div>
        ) : null}
      </Section>

      {ga4.daily.length > 0 || gsc.daily.length > 0 ? (
        <div className={ga4.daily.length > 0 && gsc.daily.length > 0 ? "bos-grid-2" : undefined} data-even="">
          {ga4.daily.length > 0 ? (
            <Card>
              <CardHead title={titled("ga4", t(`${K}.trendVisitors`))} meta={t(`${K}.trendVisitorsMeta`)} />
              <div className="p-3 md:p-5">
                <SeriesChart
                  kind="line"
                  unit="count"
                  data={chart(ga4.daily, ["active_users", "sessions", "screen_page_views"])}
                  series={[
                    { key: "active_users", label: t(`${K}.dailyUsers`) },
                    { key: "sessions", label: t(`${K}.sessions`) },
                    { key: "screen_page_views", label: t(`${K}.pageViews`) },
                  ]}
                />
              </div>
            </Card>
          ) : null}
          {gsc.daily.length > 0 ? (
            <Card>
              <CardHead title={titled("gsc", t(`${K}.trendSearch`))} meta={t(`${K}.trendSearchMeta`)} />
              <div className="p-3 md:p-5">
                <SeriesChart kind="line" unit="count" data={chart(gsc.daily, ["clicks"])} series={[{ key: "clicks", label: t(`${K}.clicks`) }]} />
              </div>
            </Card>
          ) : null}
        </div>
      ) : null}

      {ga4.pages.length + ga4.countries.length + ga4.channels.length > 0 ? (
        <Section title={titled("ga4", t(`${K}.gaBreakdownTitle`))} description={t(`${K}.gaBreakdownDesc`)}>
          <div className="bos-grid-3">
            {(
              [
                ["topPages", "colPage", "pageViews", ga4.pages],
                ["topCountries", "colCountry", "colUsers", ga4.countries],
                ["topChannels", "colChannel", "sessions", ga4.channels],
              ] as const
            ).map(([title, first, metric, items]) => (
              <Breakdown key={title} provider="ga4" title={t(`${K}.${title}`)} head={[t(`${K}.${first}`), t(`${K}.${metric}`)]} rows={items.map((item) => ({ key: item.label, title: item.label, cells: [item.label, count(item.value)] }))} t={t} />
            ))}
          </div>
        </Section>
      ) : null}

      {gsc.queries.length + gsc.pages.length + gsc.countries.length + gsc.devices.length > 0 ? (
        <Section title={titled("gsc", t(`${K}.gscBreakdownTitle`))} description={t(`${K}.gscBreakdownDesc`)}>
          <div className="bos-grid-2" data-even="">
            <Breakdown provider="gsc" wide title={t(`${K}.queries`)} head={gscHead(t(`${K}.colQuery`))} rows={gscRows(gsc.queries, (item) => ({ text: item.label }))} t={t} />
            <Breakdown provider="gsc" wide title={t(`${K}.searchPages`)} head={gscHead(t(`${K}.colPage`))} rows={gscRows(gsc.pages, pagePath)} t={t} />
            <Breakdown provider="gsc" wide title={t(`${K}.searchCountries`)} head={gscHead(t(`${K}.colCountry`))} rows={gscRows(gsc.countries, (item) => ({ text: item.label.toUpperCase() }))} t={t} />
            <Breakdown provider="gsc" wide title={t(`${K}.devices`)} head={gscHead(t(`${K}.colDevice`))} rows={gscRows(gsc.devices, device)} t={t} />
          </div>
        </Section>
      ) : null}
    </>
  );
}

/** A compact top list: the first rows, then the rest folded. The first column is the label, the others are numbers. */
function Breakdown({ provider, title, head, rows, wide, t }: { provider: WebProvider; title: string; head: string[]; rows: { key: string; title: string; cells: (string | null)[] }[]; wide?: boolean; t: BosTranslate }) {
  const columns = (
    <colgroup>
      <col />
      {head.slice(1).map((label) => (
        <col key={label} data-num="" />
      ))}
    </colgroup>
  );
  const body = (items: typeof rows) => (
    <tbody>
      {items.map((row) => (
        <tr key={row.key}>
          {row.cells.map((cell, index) => (
            <td key={index} data-align={index > 0 ? "end" : undefined} className={index > 0 ? "bos-num" : "font-medium"} title={index === 0 ? row.title : undefined}>
              {cell ?? "—"}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
  const rest = rows.slice(TOP_ROWS);
  return (
    <Card className="overflow-hidden">
      <CardHead title={titled(provider, title)} />
      {rows.length === 0 ? (
        <p className="bos-caption p-4">{t(`${K}.noRows`)}</p>
      ) : (
        <div className="bos-table-wrap">
          <div className="bos-aud-tables" data-wide={wide ? "" : undefined}>
            <table className="bos-table bos-aud-table" aria-label={title}>
              {columns}
              <thead>
                <tr>
                  {head.map((label, index) => (
                    <th key={label} data-align={index > 0 ? "end" : undefined}>
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              {body(rows.slice(0, TOP_ROWS))}
            </table>
            {rest.length > 0 ? (
              <details className="bos-aud-more">
                <summary>{t(`${K}.showMore`, { n: rest.length })}</summary>
                <table className="bos-table bos-aud-table" aria-label={title}>
                  {columns}
                  {body(rest)}
                </table>
              </details>
            ) : null}
          </div>
        </div>
      )}
    </Card>
  );
}

/* ---------- Funnel ---------- */

/** Where the first funnel step is attributed. Only products that export it have it. */
function Funnel({ ctx }: { ctx: Ctx }) {
  const { t, data, query } = ctx;
  if ("error" in data.snapshots) return null;
  const funnel = funnelDenominators(readTrafficReports(data.snapshots.rows).filter((report) => !query.project || report.project === query.project));
  if (funnel.app === null && funnel.web === null && funnel.unknown === null) return null;
  const figure = (value: string | null) => (value === null ? null : groupDigits(value, digitSeparator(t)));
  return (
    <Section title={t(`${K}.funnelTitle`)} description={t(`${K}.funnelDesc`)}>
      <div className="bos-kpis">
        <KpiCard label={t(`${K}.funnelApp`)} value={figure(funnel.app)} t={t} />
        <KpiCard label={t(`${K}.funnelWeb`)} value={figure(funnel.web)} t={t} />
        <KpiCard label={t(`${K}.funnelUnknown`)} value={funnel.unknown} caption={funnel.unknown === null ? t(`${K}.funnelNotPresent`) : undefined} t={t} />
      </div>
    </Section>
  );
}

/* ---------- Revenue beside traffic ---------- */

/** Per app: website visitors this period (GA4), app revenue (RevenueCat) and revenue per visitor. */
function RevenuePerVisitor({ query, data, t }: { query: WorkspaceQuery; data: WorkspaceData; t: BosTranslate }) {
  const rc = data.rc && !("error" in data.rc) ? data.rc : null;
  const apps = rc?.projects.filter((p) => p.configured && (!query.project || p.slug === query.project)) ?? [];
  if (!rc || apps.length === 0) return null;
  const currency = rcCurrency(rc.projects);
  const rows = apps.map((p) => {
    const visitors = mauFor(data, p.slug);
    const revenue = periodValue(rc.days, "revenue", rc.from, rc.to, [p.slug]);
    return { slug: p.slug, visitors, revenue, perVisitor: visitors && revenue !== null ? revenue / visitors : null };
  });
  return (
    <Section title={t("sections.rc.audienceTitle")} description={t("sections.rc.audienceDesc", { period: periodLabel(query) })}>
      <div className="bos-kpis">
        {rows.map((row) => (
          <KpiCard
            key={row.slug}
            label={rcProjectName(row.slug, t)}
            icon={<ProviderIcon provider="ga4" />}
            value={row.perVisitor === null ? null : formatMoney(row.perVisitor.toFixed(3), currency, t)}
            caption={t("sections.rc.audienceCaption", {
              visitors: row.visitors === null ? "—" : groupDigits(String(row.visitors)),
              revenue: rcMoney(row.revenue, currency, t) ?? "—",
            })}
            href={workspaceHref("/admin", query, { section: "subscriptions", project: row.slug, metric: null })}
            t={t}
          />
        ))}
      </div>
    </Section>
  );
}
