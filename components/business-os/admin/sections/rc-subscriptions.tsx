import type { ReactNode } from "react";
import { KpiCard, percentDelta } from "@/components/business-os/admin/parts";
import { RcSyncButton } from "@/components/business-os/admin/sections/rc-sync-button";
import { SeriesChart, type ChartRow } from "@/components/business-os/ui/charts";
import { ChevronDownIcon, DownloadIcon, ExternalIcon, RevenueCatIcon } from "@/components/business-os/ui/icons";
import { ButtonLink, Card, CardHead, EmptyState, Notice, Section, StatusPill } from "@/components/business-os/ui/primitives";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import type { BosLocale } from "@/lib/business-os/i18n";
import { londonDate } from "@/lib/business-os/finance/london";
import { RC_PROJECTS } from "@/lib/business-os/providers/revenuecat";
import { appFigures, appKind, breakdown, growth, monthlyRows, valuation, type AppFigures, type BreakdownRow } from "@/lib/business-os/rc/summary";
import { rcAsOf, rcBuckets, rcCurrency, rcDelta, rcSeries, rcSpark, rcStale, type RcData } from "@/lib/business-os/rc/view";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { formatDateTime, formatMoney, formatMonth, formatShortDate, groupDigits } from "@/lib/business-os/workspace/format";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";

const BASE = "/admin" as const;
const TOP_COUNTRIES = 15;

export const rcMoney = (amount: number | null, currency: string, t: BosTranslate) => (amount === null ? null : formatMoney(amount.toFixed(2), currency, t));
export const rcCount = (value: number | null) => (value === null ? null : groupDigits(String(Math.round(value))));
/** A fraction as a percentage: 0.123 → "12.3%". */
export const rcPct = (fraction: number | null) => (fraction === null ? null : `${(fraction * 100).toFixed(Math.abs(fraction) >= 0.1 ? 0 : 1)}%`);
const signedPct = (fraction: number | null) => (fraction === null ? null : `${fraction > 0 ? "+" : ""}${rcPct(fraction)}`);

export function rcDeltaBadge(current: number | null, previous: number | null, t: BosTranslate, goodWhenUp = true) {
  const change = rcDelta(current, previous);
  if (change === null) return null;
  return percentDelta(change, t("sections.rc.vsPrevious", { change: `${change > 0 ? "+" : ""}${change}%` }), goodWhenUp ? change > 0 : change < 0);
}

export const rcProjectName = (slug: string, t: BosTranslate) => ((RC_PROJECTS as readonly string[]).includes(slug) ? t(`sections.rc.project.${slug}`) : slug);
export const rcStoreName = (segment: string, t: BosTranslate) => (["app_store", "play_store"].includes(segment) ? t(`sections.rc.store.${segment}`) : segment.replace(/_/g, " "));

/** Chart rows from a series: day labels for short spans, month labels for long ones. */
export function rcChartRows(series: ReturnType<typeof rcSeries>, locale: BosLocale): ChartRow[] {
  return series.buckets.map((bucket, index) => {
    const row: ChartRow = { label: bucketLabel(bucket, locale) };
    for (const key of series.keys) row[key] = series.values[key][index];
    return row;
  });
}

const bucketLabel = (bucket: string, locale: BosLocale) => (bucket.length === 7 ? formatMonth(`${bucket}-15`, locale) : formatShortDate(bucket, locale));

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

/** A plain table: header labels, then rows of cells. Numbers align to the end. */
function Table({ label, head, rows, first = 1 }: { label: string; head: string[]; rows: { key: string; cells: ReactNode[]; sub?: boolean }[]; first?: number }) {
  return (
    <div className="bos-table-wrap">
      <table className="bos-table" aria-label={label}>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={h} data-align={i >= first ? "end" : undefined}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell, i) => (
                <td key={i} data-align={i >= first ? "end" : undefined} className={i >= first ? `bos-num${row.sub ? " bos-caption" : ""}` : row.sub ? "bos-caption pl-6" : "font-medium"}>
                  {cell ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Folded({ title, children, open = false }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="bos-acc bos-card" open={open}>
      <summary className="bos-acc__head">
        <span className="bos-h3">{title}</span>
        <ChevronDownIcon size={16} className="bos-acc__chev" />
      </summary>
      <div className="p-3 md:p-5 flex flex-col gap-3">{children}</div>
    </details>
  );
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
        <EmptyState icon={<RevenueCatIcon />} title={problem?.title ?? t("sections.rc.unavailableTitle")} action={sync}>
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
  const appHref = (project: string | null) => workspaceHref(BASE, query, { project, metric: null });
  const money = (amount: number | null) => rcMoney(amount, currency, t);
  const period = rc.period ?? [];
  const previous = rc.previous ?? [];
  const monthly = rc.monthly ?? [];
  const labels = Object.fromEntries(rc.projects.map((p) => [p.slug, p.labels ?? {}]));

  const configured = rc.projects.filter((p) => p.configured);
  const shown = configured.filter((p) => !scope || scope.includes(p.slug));
  const kinds = Object.fromEntries(configured.map((p) => [p.slug, appKind(monthly, p.slug)]));
  const withSubs = shown.some((p) => kinds[p.slug] === "subscription");
  const now = appFigures(period, scope);
  const before = appFigures(previous, scope);
  const spark = (chart: string) => rcSpark(rc.days, chart, rc.from, rc.to, scope);
  const delta = (key: keyof AppFigures, goodWhenUp = true) => rcDeltaBadge(now[key], before[key], t, goodWhenUp);

  // Trends.
  const revenueByApp = rcSeries(rc.days, "revenue", rc.from, rc.to, "project", scope);
  const mrrByApp = rcSeries(
    rc.days,
    "mrr",
    rc.from,
    rc.to,
    "project",
    shown.filter((p) => kinds[p.slug] === "subscription").map((p) => p.slug),
  );
  const appSeries = (keys: string[]) => keys.map((key) => ({ key, label: rcProjectName(key, t) }));
  const gross = rcSpark(rc.days, "revenue", rc.from, rc.to, scope);
  const net = rcSpark(rc.days, "proceeds", rc.from, rc.to, scope);
  const grossVsNet: ChartRow[] = rcBuckets(rc.from, rc.to).map((bucket, i) => ({ label: bucketLabel(bucket.key, locale), revenue: gross[i], proceeds: net[i] }));

  // Comparison: one column per app, then the total.
  const columns = shown.map((p) => ({ slug: p.slug, now: appFigures(period, [p.slug]), before: appFigures(previous, [p.slug]) }));
  const compareRows: { key: string; label: string; cell: (fig: AppFigures, prev: AppFigures, slug: string | null) => string | null; subs?: true }[] = [
    { key: "revenue", label: t("sections.rc.revenue"), cell: (f) => money(f.revenue) },
    { key: "proceeds", label: t("sections.rc.proceeds"), cell: (f) => money(f.proceeds) },
    { key: "storeFee", label: t("sections.rc.storeFee"), cell: (f) => rcPct(f.storeFee) },
    { key: "refunds", label: t("sections.rc.refunds"), cell: (f) => money(f.refunds) },
    { key: "refundRate", label: t("sections.rc.refundRate"), cell: (f) => rcPct(f.refundRate) },
    { key: "transactions", label: t("sections.rc.transactions"), cell: (f) => rcCount(f.transactions) },
    { key: "avgTransaction", label: t("sections.rc.avgTransaction"), cell: (f) => money(f.avgTransaction) },
    { key: "customersNew", label: t("sections.rc.newCustomers"), cell: (f) => rcCount(f.customersNew) },
    { key: "conversion", label: t("sections.rc.conversion"), cell: (f) => rcPct(f.conversion) },
    { key: "arpu", label: t("sections.rc.arpu"), cell: (f) => money(f.arpu30d) },
    { key: "arppu", label: t("sections.rc.arppu"), cell: (f) => money(f.arppu30d) },
    { key: "share", label: t("sections.rc.share"), cell: (f) => rcPct(f.revenue === null || !now.revenue ? null : f.revenue / now.revenue) },
    { key: "change", label: t("sections.rc.colChange"), cell: (f, p) => signedPct(growth(f.revenue, p.revenue)) },
    { key: "mrr", label: t("sections.rc.mrr"), cell: (f) => money(f.mrr), subs: true },
    { key: "arr", label: t("sections.rc.arr"), cell: (f) => money(f.arr), subs: true },
    { key: "actives", label: t("sections.rc.actives"), cell: (f) => rcCount(f.actives), subs: true },
    { key: "trials", label: t("sections.rc.trials"), cell: (f) => rcCount(f.trials), subs: true },
    { key: "churn", label: t("sections.rc.churn"), cell: (f) => rcPct(f.churnRate), subs: true },
    { key: "trialConversion", label: t("sections.rc.trialConversion"), cell: (f) => rcPct(f.trialConversion), subs: true },
  ];
  const subsCell = (slug: string | null, value: string | null) => (slug && kinds[slug] !== "subscription" ? null : value);

  // Breakdowns.
  const products = breakdown(period, "product", scope, labels);
  const allCountries = breakdown(period, "country", scope);
  const countries: BreakdownRow[] = allCountries.slice(0, TOP_COUNTRIES);
  const rest = allCountries.slice(TOP_COUNTRIES);
  if (rest.length) {
    const add = (key: "revenue" | "transactions" | "customersNew") => (rest.every((r) => r[key] === null) ? null : rest.reduce((acc, r) => acc + (r[key] ?? 0), 0));
    const revenue = add("revenue");
    countries.push({ project: null, segment: "__rest", label: t("sections.rc.otherCountries", { n: String(rest.length) }), revenue, transactions: add("transactions"), proceeds: null, customersNew: add("customersNew"), actives: null, mrr: null, share: revenue === null || !now.revenue ? null : revenue / now.revenue, avgPrice: null });
  }
  const stores = breakdown(period, "store", scope);

  // History.
  const months = monthlyRows(monthly, scope);
  const value = valuation(months, londonDate(new Date()));
  const exportHref = (format: string) => `/api/business-os/rc/export?format=${format}${scope ? `&app=${scope[0]}` : ""}`;

  return (
    <div className="flex flex-col gap-8">
      {/* Header: which app, how fresh, and the actions. */}
      <div className="bos-rchead">
        <nav className="bos-seg" aria-label={t("sections.rc.appFilter")}>
          <a className="bos-seg__item" href={appHref(null)} aria-current={!scope ? "true" : undefined}>
            {t("sections.rc.allApps")}
          </a>
          {configured.map((p) => (
            <a key={p.slug} className="bos-seg__item" href={appHref(p.slug)} aria-current={scope?.includes(p.slug) ? "true" : undefined}>
              {rcProjectName(p.slug, t)}
            </a>
          ))}
        </nav>
        <div className="bos-rchead__meta">
          <span className="bos-caption">{t("sections.rc.asOf", { when: formatDateTime(asOf, "—", locale) })}</span>
          {stale ? <StatusPill status="stale" t={t} /> : null}
          <ButtonLink size="sm" className="gap-1.5" href={exportHref("json")} title={t("sections.rc.downloadHint")}>
            <DownloadIcon size={16} />
            {t("sections.rc.download")}
          </ButtonLink>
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
          <KpiCard label={t("sections.rc.revenue")} value={money(now.revenue)} spark={spark("revenue")} delta={delta("revenue")} caption={t("sections.rc.transactionsCaption", { n: rcCount(now.transactions) ?? "0" })} t={t} />
          <KpiCard label={t("sections.rc.proceeds")} value={money(now.proceeds)} spark={spark("proceeds")} delta={delta("proceeds")} caption={now.storeFee === null ? undefined : t("sections.rc.feeCaption", { pct: rcPct(now.storeFee) ?? "" })} t={t} />
          <KpiCard label={t("sections.rc.avgTransaction")} value={money(now.avgTransaction)} delta={delta("avgTransaction")} t={t} />
          <KpiCard label={t("sections.rc.refunds")} value={money(now.refunds)} delta={delta("refunds", false)} caption={now.refundRate === null ? undefined : t("sections.rc.refundCaption", { pct: rcPct(now.refundRate) ?? "" })} t={t} />
          <KpiCard label={t("sections.rc.newCustomers")} value={rcCount(now.customersNew)} spark={spark("customers_new")} delta={delta("customersNew")} caption={now.conversion === null ? undefined : t("sections.rc.conversionCaption", { pct: rcPct(now.conversion) ?? "" })} t={t} />
          <KpiCard label={t("sections.rc.arppu")} value={money(now.arppu30d)} delta={delta("arppu30d")} caption={t("sections.rc.arppuCaption")} t={t} />
        </div>
      </Section>

      {withSubs ? (
        <Section title={t("sections.rc.subsTitle")} description={t("sections.rc.subsDesc")}>
          <div className="bos-kpis">
            <KpiCard label={t("sections.rc.mrr")} value={money(now.mrr)} spark={spark("mrr")} delta={delta("mrr")} caption={now.arr === null ? undefined : t("sections.rc.arrCaption", { arr: money(now.arr) ?? "" })} t={t} />
            <KpiCard label={t("sections.rc.actives")} value={rcCount(now.actives)} spark={spark("actives")} delta={delta("actives")} caption={now.activesNew === null ? undefined : t("sections.rc.newSubsCaption", { n: rcCount(now.activesNew) ?? "0" })} t={t} />
            <KpiCard label={t("sections.rc.trials")} value={rcCount(now.trials)} spark={spark("trials")} delta={delta("trials")} caption={now.trialsNew === null ? undefined : t("sections.rc.newTrialsCaption", { n: rcCount(now.trialsNew) ?? "0" })} t={t} />
            <KpiCard label={t("sections.rc.churn")} value={rcPct(now.churnRate)} delta={delta("churnRate", false)} caption={now.churnedActives === null ? undefined : t("sections.rc.churnCaption", { n: rcCount(now.churnedActives) ?? "0" })} t={t} />
            <KpiCard label={t("sections.rc.trialConversion")} value={rcPct(now.trialConversion)} caption={now.trialsStarted === null ? undefined : t("sections.rc.trialCaption", { converted: rcCount(now.trialsConverted) ?? "0", started: rcCount(now.trialsStarted) ?? "0" })} t={t} />
            <KpiCard label={t("sections.rc.mrrNet")} value={money(now.mrrNet)} caption={t("sections.rc.mrrNetCaption", { gained: money((now.mrrNew ?? 0) + (now.mrrResubscription ?? 0) + (now.mrrExpansion ?? 0)) ?? "", lost: money((now.mrrChurned ?? 0) + (now.mrrContraction ?? 0)) ?? "" })} t={t} />
          </div>
        </Section>
      ) : null}

      <div className="bos-grid-2">
        <Card>
          <CardHead title={t("sections.rc.revenueTrend")} meta={currency} />
          <div className="p-3 md:p-5">
            <SeriesChart kind="bar" stacked currency={currency} data={rcChartRows(revenueByApp, locale)} series={appSeries(revenueByApp.keys)} empty={t("sections.rc.noData")} />
          </div>
        </Card>
        <Card>
          <CardHead title={t("sections.rc.grossVsProceeds")} meta={currency} />
          <div className="p-3 md:p-5">
            <SeriesChart
              kind="line"
              currency={currency}
              data={grossVsNet}
              series={[
                { key: "revenue", label: t("sections.rc.revenue") },
                { key: "proceeds", label: t("sections.rc.proceeds") },
              ]}
              empty={t("sections.rc.noData")}
            />
          </div>
        </Card>
        {mrrByApp.keys.length ? (
          <Card>
            <CardHead title={t("sections.rc.mrrTrend")} meta={currency} />
            <div className="p-3 md:p-5">
              <SeriesChart kind="line" currency={currency} data={rcChartRows(mrrByApp, locale)} series={appSeries(mrrByApp.keys)} empty={t("sections.rc.noData")} />
            </div>
          </Card>
        ) : null}
      </div>

      {columns.length > 1 ? (
        <Section title={t("sections.rc.compareTitle")} description={t("sections.rc.compareDesc")}>
          <Card className="overflow-hidden">
            <div className="bos-table-wrap">
              <table className="bos-table" aria-label={t("sections.rc.compareTitle")}>
                <thead>
                  <tr>
                    <th>{t("sections.rc.colMetric")}</th>
                    {columns.map((c) => (
                      <th key={c.slug} data-align="end">
                        <a href={appHref(c.slug)} className="hover:underline">
                          {rcProjectName(c.slug, t)}
                        </a>
                        <span className="block bos-caption font-normal">{t(`sections.rc.kind.${kinds[c.slug]}`)}</span>
                      </th>
                    ))}
                    <th data-align="end">{t("sections.rc.colTotal")}</th>
                  </tr>
                </thead>
                <tbody>
                  {compareRows
                    .filter((row) => !row.subs || withSubs)
                    .map((row) => (
                      <tr key={row.key}>
                        <td className="font-medium">{row.label}</td>
                        {columns.map((c) => (
                          <td key={c.slug} data-align="end" className="bos-num">
                            {(row.subs ? subsCell(c.slug, row.cell(c.now, c.before, c.slug)) : row.cell(c.now, c.before, c.slug)) ?? "—"}
                          </td>
                        ))}
                        <td data-align="end" className="bos-num font-medium">
                          {row.cell(now, before, null) ?? "—"}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Card>
        </Section>
      ) : null}

      <Section title={t("sections.rc.productsTitle")} description={t("sections.rc.productsDesc")}>
        <Card className="overflow-hidden">
          {products.length ? (
            <Table
              label={t("sections.rc.productsTitle")}
              first={2}
              head={[t("sections.rc.colProduct"), t("sections.rc.colApp"), t("sections.rc.revenue"), t("sections.rc.proceeds"), t("sections.rc.transactions"), t("sections.rc.colAvgPrice"), t("sections.rc.share"), ...(withSubs ? [t("sections.rc.actives")] : [])]}
              rows={products.map((row) => ({
                key: `${row.project}|${row.segment}`,
                cells: [
                  <span key="p" title={row.segment}>
                    {row.label}
                  </span>,
                  row.project ? rcProjectName(row.project, t) : null,
                  money(row.revenue),
                  money(row.proceeds),
                  rcCount(row.transactions),
                  money(row.avgPrice),
                  rcPct(row.share),
                  ...(withSubs ? [rcCount(row.actives)] : []),
                ],
              }))}
            />
          ) : (
            <p className="bos-caption p-4">{t("sections.rc.noData")}</p>
          )}
        </Card>
      </Section>

      <div className="bos-grid-2">
        <Section title={t("sections.rc.countriesTitle")} description={t("sections.rc.countriesDesc")}>
          <Card className="overflow-hidden">
            {countries.length ? (
              <Table
                label={t("sections.rc.countriesTitle")}
                head={[t("sections.rc.colCountry"), t("sections.rc.revenue"), t("sections.rc.transactions"), t("sections.rc.share"), t("sections.rc.newCustomers")]}
                rows={countries.map((row) => ({ key: row.segment, sub: row.segment === "__rest", cells: [row.label, money(row.revenue), rcCount(row.transactions), rcPct(row.share), rcCount(row.customersNew)] }))}
              />
            ) : (
              <p className="bos-caption p-4">{t("sections.rc.noData")}</p>
            )}
          </Card>
        </Section>
        <Section title={t("sections.rc.storesTitle")} description={t("sections.rc.storesDesc")}>
          <Card className="overflow-hidden">
            {stores.length ? (
              <Table
                label={t("sections.rc.storesTitle")}
                first={2}
                head={[t("sections.rc.colStore"), t("sections.rc.colApp"), t("sections.rc.revenue"), t("sections.rc.proceeds"), t("sections.rc.storeFee"), t("sections.rc.share")]}
                rows={stores.map((row) => ({
                  key: `${row.project}|${row.segment}`,
                  cells: [rcStoreName(row.segment, t), row.project ? rcProjectName(row.project, t) : null, money(row.revenue), money(row.proceeds), rcPct(row.revenue && row.proceeds !== null ? 1 - row.proceeds / row.revenue : null), rcPct(row.share)],
                }))}
              />
            ) : (
              <p className="bos-caption p-4">{t("sections.rc.noData")}</p>
            )}
          </Card>
        </Section>
      </div>

      <Section
        title={t("sections.rc.historyTitle")}
        description={t("sections.rc.historyDesc")}
        actions={
          <span className="bos-caption inline-flex items-center gap-2">
            <a className="bos-link" href={exportHref("csv")}>
              CSV
            </a>
            ·
            <a className="bos-link" href={exportHref("json")}>
              JSON
            </a>
          </span>
        }
      >
        {months.length ? (
          <>
            <div className="bos-kpis">
              <KpiCard label={t("sections.rc.ttm")} value={money(value.ttm.revenue)} caption={value.ttmGrowth === null ? t("sections.rc.ttmProceeds", { proceeds: money(value.ttm.proceeds) ?? "" }) : t("sections.rc.ttmCaption", { growth: signedPct(value.ttmGrowth) ?? "", proceeds: money(value.ttm.proceeds) ?? "" })} t={t} />
              <KpiCard label={t("sections.rc.runRate")} value={money(value.runRate?.revenue ?? null)} caption={value.runRate ? t("sections.rc.runRateCaption", { proceeds: money(value.runRate.proceeds) ?? "" }) : undefined} t={t} />
              <KpiCard label={t("sections.rc.allTime")} value={money(value.allTime.revenue)} caption={value.firstMonth ? t("sections.rc.allTimeCaption", { month: formatMonth(`${value.firstMonth}-15`, locale), proceeds: money(value.allTime.proceeds) ?? "" }) : undefined} t={t} />
              <KpiCard label={t("sections.rc.monthlyGrowth")} value={signedPct(value.avgMonthlyGrowth)} caption={t("sections.rc.monthlyGrowthCaption")} t={t} />
            </div>
            <Folded title={t("sections.rc.historyTable")}>
              <Table
                label={t("sections.rc.historyTable")}
                head={[t("sections.rc.colMonth"), t("sections.rc.revenue"), t("sections.rc.proceeds"), t("sections.rc.refunds"), t("sections.rc.transactions"), t("sections.rc.newCustomers"), ...(withSubs ? [t("sections.rc.colMrrEnd"), t("sections.rc.actives")] : [])]}
                rows={[...months].reverse().map((row) => ({
                  key: row.month,
                  cells: [formatMonth(`${row.month}-15`, locale), money(row.revenue), money(row.proceeds), money(row.refunds), rcCount(row.transactions), rcCount(row.customersNew), ...(withSubs ? [money(row.mrr), rcCount(row.actives)] : [])],
                }))}
              />
            </Folded>
          </>
        ) : (
          <Card>
            <p className="bos-caption p-4">{t("sections.rc.noHistory")}</p>
          </Card>
        )}
      </Section>

      {/* Secondary detail, folded. */}
      <div className="bos-accs">
        <Folded title={t("sections.rc.pulseTitle")}>
          <p className="bos-caption">{t("sections.rc.pulseDesc")}</p>
          <Table
            label={t("sections.rc.pulseTitle")}
            head={[t("sections.rc.colApp"), t("sections.rc.revenue28"), t("sections.rc.newCustomers28"), t("sections.rc.activeUsers28")]}
            rows={shown.map((p) => ({
              key: p.slug,
              cells: [rcProjectName(p.slug, t), rcMoney(p.overview.revenue ?? null, p.currency ?? currency, t), rcCount(p.overview.new_customers ?? null), rcCount(p.overview.active_users ?? null)],
            }))}
          />
        </Folded>
        <Folded title={t("sections.rc.aboutTitle")}>
          <p className="bos-caption">{t("sections.rc.aboutBody")}</p>
          <a className="inline-flex items-center gap-1.5 text-[var(--bos-link)] hover:underline" href="https://app.revenuecat.com/overview" target="_blank" rel="noreferrer">
            {t("sections.rc.openRc")}
            <ExternalIcon size={14} />
          </a>
        </Folded>
      </div>
    </div>
  );
}
