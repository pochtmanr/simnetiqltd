import { KpiCard } from "@/components/business-os/admin/parts";
import { RcSyncButton } from "@/components/business-os/admin/sections/rc-sync-button";
import { SeriesChart, type ChartRow } from "@/components/business-os/ui/charts";
import { ChevronDownIcon, ExternalIcon, RepeatIcon } from "@/components/business-os/ui/icons";
import { Card, CardHead, EmptyState, Notice, Section, StatusPill } from "@/components/business-os/ui/primitives";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import type { BosLocale } from "@/lib/business-os/i18n";
import { RC_PROJECTS } from "@/lib/business-os/providers/revenuecat";
import { periodValue, rcAsOf, rcCurrency, rcDelta, rcSeries, rcSpark, rcStale, type RcData } from "@/lib/business-os/rc/view";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { formatDateTime, formatMoney, formatMonth, formatShortDate, groupDigits } from "@/lib/business-os/workspace/format";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";

const BASE = "/admin" as const;

export const rcMoney = (amount: number | null, currency: string, t: BosTranslate) => (amount === null ? null : formatMoney(amount.toFixed(2), currency, t));
export const rcCount = (value: number | null) => (value === null ? null : groupDigits(String(Math.round(value))));

export function rcDeltaBadge(current: number | null, previous: number | null, t: BosTranslate) {
  const change = rcDelta(current, previous);
  if (change === null) return null;
  return { text: t("sections.rc.vsPrevious", { change: `${change > 0 ? "+" : ""}${change}%` }), tone: change > 0 ? ("ok" as const) : change < 0 ? ("bad" as const) : ("muted" as const) };
}

export const rcProjectName = (slug: string, t: BosTranslate) => ((RC_PROJECTS as readonly string[]).includes(slug) ? t(`sections.rc.project.${slug}`) : slug);
export const rcStoreName = (segment: string, t: BosTranslate) => (["app_store", "play_store"].includes(segment) ? t(`sections.rc.store.${segment}`) : segment.replace(/_/g, " "));

/** Chart rows from a series: day labels for short spans, month labels for long ones. */
export function rcChartRows(series: ReturnType<typeof rcSeries>, locale: BosLocale): ChartRow[] {
  return series.buckets.map((bucket, index) => {
    const row: ChartRow = { label: bucket.length === 7 ? formatMonth(`${bucket}-15`, locale) : formatShortDate(bucket, locale) };
    for (const key of series.keys) row[key] = series.values[key][index];
    return row;
  });
}

/** The selected app, when the project filter names a RevenueCat project. */
export function rcScope(query: WorkspaceQuery): string[] | null {
  return query.project && (RC_PROJECTS as readonly string[]).includes(query.project) ? [query.project] : null;
}

/** Why there is nothing to show, or null when there is data. */
function rcProblem(rc: RcData | { error: string } | undefined, t: BosTranslate): { title: string; body: string } | null {
  if (!rc || "error" in rc) return { title: t("sections.rc.unavailableTitle"), body: t("sections.rc.unavailableBody") };
  if (!rc.projects.some((p) => p.configured)) return { title: t("sections.rc.unconfiguredTitle"), body: t("sections.rc.unconfiguredBody") };
  if (!rc.projects.some((p) => p.fetchedAt)) return { title: t("sections.rc.waitingTitle"), body: t("sections.rc.waitingBody") };
  return null;
}

export async function RcSubscriptions({ query, data, canWrite }: { query: WorkspaceQuery; data: WorkspaceData; canWrite: boolean }) {
  const { dictionary, locale } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  const rc = data.rc;
  const problem = rcProblem(rc, t);
  const sync = canWrite ? <RcSyncButton /> : null;
  if (problem || !rc || "error" in rc) {
    return (
      <Card>
        <EmptyState icon={<RepeatIcon />} title={problem?.title ?? t("sections.rc.unavailableTitle")} action={sync}>
          {problem?.body}
        </EmptyState>
      </Card>
    );
  }

  const scope = rcScope(query);
  const currency = rcCurrency(rc.projects);
  const asOf = rcAsOf(rc.projects);
  const stale = rcStale(rc.projects, new Date());
  const failing = rc.projects.filter((p) => p.configured && p.lastError);
  const now = (chart: string) => periodValue(rc.days, chart, rc.from, rc.to, scope);
  const before = (chart: string) => periodValue(rc.days, chart, rc.prevFrom, rc.prevTo, scope);
  const spark = (chart: string) => rcSpark(rc.days, chart, rc.from, rc.to, scope);
  const appHref = (project: string | null) => workspaceHref(BASE, query, { project, metric: null });

  const revenueByApp = rcSeries(rc.days, "revenue", rc.from, rc.to, "project", scope);
  const mrrByApp = rcSeries(rc.days, "mrr", rc.from, rc.to, "project", scope);
  const appSeries = (keys: string[]) => keys.map((key) => ({ key, label: rcProjectName(key, t) }));
  const stores = [...new Set(rc.days.filter((d) => d.chart === "revenue" && d.segment !== "total").map((d) => d.segment))].sort();
  const shown = rc.projects.filter((p) => p.configured && (!scope || scope.includes(p.slug)));

  return (
    <div className="flex flex-col gap-8">
      {/* Header: which app, how fresh, and the one action. */}
      <div className="bos-rchead">
        <nav className="bos-seg" aria-label={t("sections.rc.appFilter")}>
          <a className="bos-seg__item" href={appHref(null)} aria-current={!scope ? "true" : undefined}>
            {t("sections.rc.allApps")}
          </a>
          {rc.projects
            .filter((p) => p.configured)
            .map((p) => (
              <a key={p.slug} className="bos-seg__item" href={appHref(p.slug)} aria-current={scope?.includes(p.slug) ? "true" : undefined}>
                {rcProjectName(p.slug, t)}
              </a>
            ))}
        </nav>
        <div className="bos-rchead__meta">
          <span className="bos-caption">{t("sections.rc.asOf", { when: formatDateTime(asOf, "—", locale) })}</span>
          {stale ? <StatusPill status="stale" t={t} /> : null}
          {sync}
        </div>
      </div>
      {failing.map((p) => (
        <Notice key={p.slug} tone="warn">
          {t("sections.rc.projectFailing", { project: rcProjectName(p.slug, t), reason: p.lastError ?? "" })}
        </Notice>
      ))}

      <Section title={t("sections.rc.kpisTitle")} description={t("sections.rc.kpisDesc")}>
        <div className="bos-kpis">
          <KpiCard label={t("sections.rc.mrr")} value={rcMoney(now("mrr"), currency, t)} spark={spark("mrr")} delta={rcDeltaBadge(now("mrr"), before("mrr"), t)} t={t} />
          <KpiCard label={t("sections.rc.actives")} value={rcCount(now("actives"))} spark={spark("actives")} delta={rcDeltaBadge(now("actives"), before("actives"), t)} t={t} />
          <KpiCard label={t("sections.rc.trials")} value={rcCount(now("trials"))} spark={spark("trials")} delta={rcDeltaBadge(now("trials"), before("trials"), t)} t={t} />
          <KpiCard label={t("sections.rc.revenue")} value={rcMoney(now("revenue"), currency, t)} spark={spark("revenue")} delta={rcDeltaBadge(now("revenue"), before("revenue"), t)} caption={t("sections.rc.transactionsCaption", { n: rcCount(now("transactions")) ?? "0" })} t={t} />
          <KpiCard label={t("sections.rc.newCustomers")} value={rcCount(now("customers_new"))} spark={spark("customers_new")} delta={rcDeltaBadge(now("customers_new"), before("customers_new"), t)} t={t} />
        </div>
      </Section>

      <div className="bos-grid-2">
        <Card>
          <CardHead title={t("sections.rc.revenueTrend")} meta={currency} />
          <div className="p-3 md:p-5">
            <SeriesChart kind="bar" stacked currency={currency} data={rcChartRows(revenueByApp, locale)} series={appSeries(revenueByApp.keys)} empty={t("sections.rc.noData")} />
          </div>
        </Card>
        <Card>
          <CardHead title={t("sections.rc.mrrTrend")} meta={currency} />
          <div className="p-3 md:p-5">
            <SeriesChart kind="line" currency={currency} data={rcChartRows(mrrByApp, locale)} series={appSeries(mrrByApp.keys)} empty={t("sections.rc.noData")} />
          </div>
        </Card>
      </div>

      <Section title={t("sections.rc.byAppTitle")} description={t("sections.rc.byAppDesc")}>
        <Card className="overflow-hidden">
          <div className="bos-table-wrap">
            <table className="bos-table" aria-label={t("sections.rc.byAppTitle")}>
              <thead>
                <tr>
                  <th>{t("sections.rc.colApp")}</th>
                  <th data-align="end">{t("sections.rc.actives")}</th>
                  <th data-align="end">{t("sections.rc.trials")}</th>
                  <th data-align="end">{t("sections.rc.mrr")}</th>
                  <th data-align="end">{t("sections.rc.revenue")}</th>
                  <th data-align="end">{t("sections.rc.colChange")}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => {
                  const only = [p.slug];
                  const revenue = periodValue(rc.days, "revenue", rc.from, rc.to, only);
                  const change = rcDelta(revenue, periodValue(rc.days, "revenue", rc.prevFrom, rc.prevTo, only));
                  return [
                    <tr key={p.slug}>
                      <td className="font-medium">
                        <a href={appHref(p.slug)} className="hover:underline">
                          {rcProjectName(p.slug, t)}
                        </a>
                      </td>
                      <td data-align="end" className="bos-num">{rcCount(periodValue(rc.days, "actives", rc.from, rc.to, only)) ?? "—"}</td>
                      <td data-align="end" className="bos-num">{rcCount(periodValue(rc.days, "trials", rc.from, rc.to, only)) ?? "—"}</td>
                      <td data-align="end" className="bos-num">{rcMoney(periodValue(rc.days, "mrr", rc.from, rc.to, only), currency, t) ?? "—"}</td>
                      <td data-align="end" className="bos-num">{rcMoney(revenue, currency, t) ?? "—"}</td>
                      <td data-align="end" className="bos-num">{change === null ? "—" : `${change > 0 ? "+" : ""}${change}%`}</td>
                    </tr>,
                    ...stores
                      .map((store) => ({ store, value: periodValue(rc.days, "revenue", rc.from, rc.to, only, store) }))
                      .filter((row) => row.value !== null)
                      .map((row) => (
                        <tr key={`${p.slug}-${row.store}`}>
                          <td className="bos-caption pl-6">{rcStoreName(row.store, t)}</td>
                          <td />
                          <td />
                          <td />
                          <td data-align="end" className="bos-num bos-caption">{rcMoney(row.value, currency, t)}</td>
                          <td />
                        </tr>
                      )),
                  ];
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </Section>

      {/* Secondary detail, folded. */}
      <div className="bos-accs">
        <details className="bos-acc bos-card">
          <summary className="bos-acc__head">
            <span className="bos-h3">{t("sections.rc.pulseTitle")}</span>
            <ChevronDownIcon size={16} className="bos-acc__chev" />
          </summary>
          <div className="p-3 md:p-5 flex flex-col gap-3">
            <p className="bos-caption">{t("sections.rc.pulseDesc")}</p>
            <div className="bos-table-wrap">
              <table className="bos-table" aria-label={t("sections.rc.pulseTitle")}>
                <thead>
                  <tr>
                    <th>{t("sections.rc.colApp")}</th>
                    <th data-align="end">{t("sections.rc.revenue28")}</th>
                    <th data-align="end">{t("sections.rc.newCustomers28")}</th>
                    <th data-align="end">{t("sections.rc.activeUsers28")}</th>
                    <th data-align="end">{t("sections.rc.churn")}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((p) => {
                    const churn = rc.days.filter((d) => d.project === p.slug && d.chart === "churn_rate" && d.day >= rc.from && d.day <= rc.to);
                    const avgChurn = churn.length ? churn.reduce((s, d) => s + d.value, 0) / churn.length : null;
                    return (
                      <tr key={p.slug}>
                        <td className="font-medium">{rcProjectName(p.slug, t)}</td>
                        <td data-align="end" className="bos-num">{rcMoney(p.overview.revenue ?? null, p.currency ?? currency, t) ?? "—"}</td>
                        <td data-align="end" className="bos-num">{rcCount(p.overview.new_customers ?? null) ?? "—"}</td>
                        <td data-align="end" className="bos-num">{rcCount(p.overview.active_users ?? null) ?? "—"}</td>
                        <td data-align="end" className="bos-num">{avgChurn === null ? "—" : `${avgChurn.toFixed(2)}%`}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </details>
        <details className="bos-acc bos-card">
          <summary className="bos-acc__head">
            <span className="bos-h3">{t("sections.rc.aboutTitle")}</span>
            <ChevronDownIcon size={16} className="bos-acc__chev" />
          </summary>
          <div className="p-3 md:p-5 flex flex-col gap-2">
            <p className="bos-caption">{t("sections.rc.aboutBody")}</p>
            <a className="inline-flex items-center gap-1.5 text-[var(--bos-link)] hover:underline" href="https://app.revenuecat.com/overview" target="_blank" rel="noreferrer">
              {t("sections.rc.openRc")}
              <ExternalIcon size={14} />
            </a>
          </div>
        </details>
      </div>
    </div>
  );
}
