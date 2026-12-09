import { Amount, KpiCard, QualityPill, deltaOf, series, trendPoints } from "@/components/business-os/admin/parts";
import { SeriesChart } from "@/components/business-os/ui/charts";
import { CashIcon, ProfitIcon, ProceedsIcon, SalesIcon } from "@/components/business-os/admin/sections/glyphs";
import { Card, CardHead, EmptyState, Notice, Section, StatusPill } from "@/components/business-os/ui/primitives";
import { GoogleAnalyticsIcon, SourcesIcon } from "@/components/business-os/ui/icons";
import { ProviderIcon } from "@/components/business-os/ui/provider-icon";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { attentionFor, headlineMetrics, mauTotal, primaryReport, sourceStateFor, verifiedFor } from "@/lib/business-os/workspace/derive";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { digitSeparator, formatMoney, groupDigits, humanize, metricLabel, reasonText } from "@/lib/business-os/workspace/format";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";
import { cashCaption, type MoneyMetric } from "@/lib/business-os/workspace/present";
const BASE = "/admin" as const;

export async function Overview({ query, data }: { query: WorkspaceQuery; data: WorkspaceData }) {
  const { dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  const primary = primaryReport(data);
  const trend = trendPoints(data, query.currency, t);
  const link = (section: string) => workspaceHref(BASE, query, { section, metric: null });

  return (
    <div className="flex flex-col gap-8">
      {primary.error ? <Notice tone="bad">{t("sections.overview.reportError", { error: humanize(primary.error).toLowerCase() })}</Notice> : null}
      {"error" in data.gates ? <Notice>{t("sections.overview.gatesUnavailable")}</Notice> : null}
      <AttentionCard query={query} data={data} t={t} />
      <HeadlineKpis query={query} data={data} t={t} />

      <div className="bos-grid-2">
        <Card>
          <CardHead title={t("sections.overview.trend")} meta={trend.currency ? t("sections.overview.monthlyCurrency", { currency: trend.currency }) : t("sections.overview.monthly")} />
          <div className="p-3 md:p-5">
            <SeriesChart
              kind="area"
              currency={trend.currency}
              data={trend.points.map((point) => ({
                label: point.label,
                sales: point.metrics?.gross_customer_sales?.amount != null ? Number(point.metrics.gross_customer_sales.amount) : null,
                proceeds: point.metrics?.net_proceeds?.amount != null ? Number(point.metrics.net_proceeds.amount) : null,
                profit: point.metrics?.operating_profit?.amount != null ? Number(point.metrics.operating_profit.amount) : null,
              }))}
              series={[
                { key: "sales", label: t("sections.overview.seriesSales") },
                { key: "proceeds", label: t("sections.overview.seriesProceeds") },
                { key: "profit", label: t("sections.overview.seriesProfit") },
              ]}
              empty={trend.reason ?? t("sections.overview.noMonthlyHistory")}
            />
          </div>
        </Card>
        <SourceFreshness data={data} href={link("integrations")} t={t} />
      </div>

      <ProjectTable query={query} data={data} t={t} />
    </div>
  );
}

export function AttentionCard({ query, data, t }: { query: WorkspaceQuery; data: WorkspaceData; t: BosTranslate }) {
  const attention = attentionFor(data, t);
  if (attention.length === 0) return null;
  const link = (section: string) => workspaceHref(BASE, query, { section, metric: null });
  return (
    <Card tone="warn">
      <CardHead title={t("sections.overview.needsAttention", { n: attention.length })} actions={<a className="bos-caption bos-link" href={link("integrations")}>{t("sections.overview.openSources")}</a>} />
      <ul className="flex flex-col gap-2 p-4 md:px-5">
        {attention.slice(0, 4).map((item) => (
          <li key={item.id}>
            <Notice tone={item.tone}>
              {item.provider ? (
                <span className="flex items-start gap-2">
                  <ProviderIcon provider={item.provider} className="mt-0.5" />
                  <span>{item.text}</span>
                </span>
              ) : (
                item.text
              )}
            </Notice>
          </li>
        ))}
        {attention.length > 4 ? <li className="bos-caption">{t("sections.overview.moreOnSources", { n: attention.length - 4 })}</li> : null}
      </ul>
    </Card>
  );
}

/** The headline figures for the window; the Dashboard adds monthly users. Sparklines and deltas appear only when trend data was loaded. */
export function HeadlineKpis({
  query,
  data,
  users: showUsers = false,
  salesOnly = false,
  t,
}: {
  query: WorkspaceQuery;
  data: WorkspaceData;
  users?: boolean;
  /** The Dashboard keeps only sales (and users); proceeds, profit and cash live on Money → Overview. */
  salesOnly?: boolean;
  t: BosTranslate;
}) {
  const users = showUsers ? mauTotal(data) : null;
  const primary = primaryReport(data);
  const bucket = primary.report?.buckets[0] ?? null;
  const headline = headlineMetrics(bucket);
  const trend = trendPoints(data, query.currency, t);
  const verified = verifiedFor(data, query.basis);
  const balances = bucket?.cash.balances ?? [];
  const balance = balances.find((item) => item.snapshotKind === "cash") ?? balances[0] ?? null;
  const link = (section: string, metric: WorkspaceQuery["metric"] = null) => workspaceHref(BASE, query, { section, metric });
  const delta = (metric: string) => (query.grain === "month" ? deltaOf(trend.points, metric, t) : null);
  // An empty card says why it is empty: no FX rates, several currencies, missing fees, or nothing imported yet.
  const why = (metric: MoneyMetric | null | undefined) => (headline.limit ? reasonText(headline.limit, t) : !metric || metric.amount === null ? reasonText(metric?.reason ?? "no_data", t) : null) ?? undefined;

  return (
    <Section>
      {!bucket ? (
        <Card>
          <EmptyState icon={<SalesIcon />} title={t("sections.overview.noReportTitle")}>
            {t("sections.overview.noReportBody")}
          </EmptyState>
        </Card>
      ) : (
        <div className="bos-kpis">
          <KpiCard
            label={t("sections.overview.kpiSales")}
            icon={<SalesIcon />}
            metric={headline.metrics?.gross_customer_sales ?? null}
            href={link("sales", "gross_customer_sales")}
            spark={series(trend.points, "gross_customer_sales")}
            delta={delta("gross_customer_sales")}
            caption={why(headline.metrics?.gross_customer_sales)}
            t={t}
          />
          {salesOnly ? null : (
            <>
              <KpiCard
                label={t("sections.overview.kpiProceeds")}
                icon={<ProceedsIcon />}
                metric={headline.metrics?.net_proceeds ?? null}
                href={link("sales", "net_proceeds")}
                spark={series(trend.points, "net_proceeds")}
                delta={delta("net_proceeds")}
                caption={why(headline.metrics?.net_proceeds)}
                t={t}
              />
              <KpiCard
                label={t("sections.overview.kpiProfit")}
                icon={<ProfitIcon />}
                metric={headline.metrics?.operating_profit ?? null}
                href={link("reports")}
                spark={series(trend.points, "operating_profit")}
                delta={delta("operating_profit")}
                caption={why(headline.metrics?.operating_profit)}
                t={t}
              />
              <KpiCard
                label={t("sections.overview.kpiCash")}
                icon={<CashIcon />}
                value={balance && balance.amount !== null ? formatMoney(balance.amount, balance.currency, t) : null}
                href={link("accounts")}
                caption={
                  balance
                    ? `${cashCaption(balance.snapshotKind, verified, t)}${balances.length > 1 ? ` · ${t("format.cash.balanceOf", { n: balances.length })}` : ` · ${t("format.cash.notAdditive")}`}`
                    : t("format.cash.noSnapshot")
                }
                t={t}
              />
            </>
          )}
          {users ? (
            <KpiCard
              label={t("sections.overview.kpiUsers")}
              icon={<GoogleAnalyticsIcon />}
              value={users.value === null ? "—" : groupDigits(String(users.value), digitSeparator(t))}
              href={link("traffic")}
              caption={users.value === null ? t("sections.overview.noAnalytics") : t("sections.overview.usersCaption", { count: users.counted })}
            />
          ) : null}
        </div>
      )}
    </Section>
  );
}

export function SourceFreshness({ data, href, t }: { data: WorkspaceData; href: string; t: BosTranslate }) {
  return (
    <Card>
      <CardHead title={t("sections.overview.sourcesTitle")} meta={t("sections.overview.sourcesMeta")} actions={<a className="bos-caption bos-link" href={href}>{t("sections.overview.manage")}</a>} />
      {"error" in data.health ? (
        <div className="p-4">
          <Notice>{t("sections.overview.sourceHealthUnavailable")}</Notice>
        </div>
      ) : null}
      {data.projects.length === 0 ? (
        <EmptyState icon={<SourcesIcon />} title={t("sections.overview.noProjectsTitle")}>
          {t("sections.overview.noProjectsBody")}
        </EmptyState>
      ) : (
        <ul className="bos-rows">
          {data.projects.map((project) => {
            const state = sourceStateFor(data, project.slug, t);
            return (
              <li key={project.id} className="bos-row">
                <span className="bos-row__main">
                  <span className="bos-row__title">{project.name}</span>
                </span>
                <StatusPill tone={state.tone} label={state.label} title={state.lastSuccessAt ?? undefined} />
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function ProjectTable({ query, data, t }: { query: WorkspaceQuery; data: WorkspaceData; t: BosTranslate }) {
  if (data.byProject.length === 0) return null;
  const metrics = ["gross_customer_sales", "net_proceeds", "operating_profit"] as const;
  return (
    <Section title={t("sections.overview.projectsTitle")} description={t("sections.overview.projectsDesc")}>
      <Card className="overflow-hidden">
        <div className="bos-table-wrap">
          <table className="bos-table" aria-label={t("sections.overview.projectTableAria")}>
            <thead>
              <tr>
                <th>{t("sections.overview.colProject")}</th>
                <th>{t("sections.overview.colCurrency")}</th>
                <th data-align="end">{metricLabel("gross_customer_sales", t)}</th>
                <th data-align="end">{metricLabel("net_proceeds", t)}</th>
                <th data-align="end" className="hidden sm:table-cell">
                  {metricLabel("operating_profit", t)}
                </th>
              </tr>
            </thead>
            <tbody>
              {data.byProject.flatMap((project) => {
                const name = data.projects.find((item) => item.slug === project.slug)?.name ?? project.slug;
                const projectHref = workspaceHref(BASE, query, { project: project.slug, section: "overview", metric: null });
                const blocks = project.report?.buckets[0]?.native ?? [];
                if (project.error || blocks.length === 0) {
                  return [
                    <tr key={project.slug}>
                      <td>
                        <a className="font-medium" href={projectHref}>
                          {name}
                        </a>
                      </td>
                      <td colSpan={4} className="bos-caption">
                        {project.error ? t("sections.overview.reportError", { error: humanize(project.error).toLowerCase() }) : t("sections.overview.noBucket")}
                      </td>
                    </tr>,
                  ];
                }
                return blocks.map((block, index) => (
                  <tr key={`${project.slug}-${block.currency}`}>
                    <td>
                      {index === 0 ? (
                        <a className="font-medium" href={projectHref}>
                          {name}
                        </a>
                      ) : null}
                    </td>
                    <td className="bos-caption">{block.currency}</td>
                    {metrics.map((metric) => (
                      <td key={metric} data-align="end" className={metric === "operating_profit" ? "hidden sm:table-cell" : undefined}>
                        <span className="inline-flex items-center gap-2">
                          <QualityPill metric={block.metrics[metric] ?? null} compact t={t} />
                          <Amount amount={block.metrics[metric]?.amount ?? null} currency={block.currency} t={t} />
                        </span>
                      </td>
                    ))}
                  </tr>
                ));
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </Section>
  );
}