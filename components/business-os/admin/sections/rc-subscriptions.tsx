import type { ReactNode } from "react";
import { KpiCard, percentDelta } from "@/components/business-os/admin/parts";
import { RcChartCard, RcCsvLink, RcExploreProvider, RcKpi, RcTable, type RcColumn } from "@/components/business-os/admin/sections/rc-explore";
import { RcSyncButton } from "@/components/business-os/admin/sections/rc-sync-button";
import type { ChartRow } from "@/components/business-os/ui/charts";
import { ChevronDownIcon, DownloadIcon, ExternalIcon, RevenueCatIcon } from "@/components/business-os/ui/icons";
import { ButtonLink, Card, EmptyState, Notice, Section, StatusPill } from "@/components/business-os/ui/primitives";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import type { BosLocale } from "@/lib/business-os/i18n";
import { londonDate } from "@/lib/business-os/finance/london";
import { RC_PROJECTS } from "@/lib/business-os/providers/revenuecat";
import { dayAggs, mergeAggs, monthAggs, monthKeys, RC_METRICS, trendView, type RcCell, type RcMatrix, type RcMetric, type RcMetricId, type RcRow, type RcSeriesSpec, type RcTrend, type RcWindow } from "@/lib/business-os/rc/explore";
import { appFigures, appKind, breakdown, growth, monthlyRows, valuation, type AppFigures, type BreakdownRow } from "@/lib/business-os/rc/summary";
import { rcAsOf, rcBuckets, rcCurrency, rcDelta, rcSpark, rcStale, type RcData, type rcSeries } from "@/lib/business-os/rc/view";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { formatDate, formatDateTime, formatMoney, formatMonth, formatShortDate, groupDigits } from "@/lib/business-os/workspace/format";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";

const BASE = "/admin" as const;
const TOP_COUNTRIES = 15;
/** Figures that only subscription apps have. */
const SUBSCRIPTION_METRICS = new Set<RcMetricId>(["mrr", "actives", "trials", "churn", "trialConversion", "mrrNet"]);
/** Revenue and proceeds are drawn in colours no app uses. */
const GROSS_COLOR = 3;
const NET_COLOR = 4;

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

  // Trends: one per figure, each with the selected period and the last 12 months against the time before.
  const today = londonDate(new Date());
  const dayWindow = (from: string, to: string): RcWindow => {
    const buckets = rcBuckets(from, to);
    const aggs = dayAggs(rc.days, buckets);
    return { keys: buckets.map((bucket) => bucket.key), aggs, sum: mergeAggs(aggs) };
  };
  const monthWindow = (months: string[]): RcWindow => {
    const aggs = monthAggs(monthly, months);
    return { keys: months, aggs, sum: mergeAggs(aggs) };
  };
  const lastMonth = (rc.to < today ? rc.to : today).slice(0, 7);
  const windows = { now: dayWindow(rc.from, rc.to), before: dayWindow(rc.prevFrom, rc.prevTo), months: monthWindow(monthKeys(lastMonth, 12)), monthsBefore: monthWindow(monthKeys(lastMonth, 12, 12)) };
  const day = (iso: string) => formatDate(iso, "—", locale);
  const periodText = {
    label: (key: string) => bucketLabel(key, locale),
    caption: t("sections.rc.explore.periodCaption", { from: day(rc.from), to: day(rc.to), prevFrom: day(rc.prevFrom), prevTo: day(rc.prevTo) }),
    note: today >= rc.from && today < rc.to ? t("sections.rc.explore.inProgress") : null,
    file: `${rc.from}_${rc.to}`,
  };
  const monthsText = { label: (key: string) => `${formatMonth(`${key}-15`, locale)} ${key.slice(0, 4)}`, caption: t("sections.rc.explore.monthsCaption"), file: `${windows.months.keys[0]}_${lastMonth}` };
  const buildTrend = (id: string, title: string, metric: Omit<RcMetric, "figure">, series: RcSeriesSpec[], total: Pick<RcSeriesSpec, "figure" | "projects"> | null): RcTrend => ({
    id,
    title,
    unit: metric.unit,
    currency,
    stock: metric.stock,
    additive: metric.additive,
    goodWhenUp: metric.goodWhenUp,
    series: series.map(({ key, label, color }) => ({ key, label, color })),
    hasTotal: total !== null,
    // The window's totals are the KPI cards' own, so the popup and the cards always agree.
    period: metric.daily ? trendView(windows.now, windows.before, series, total, periodText, { now: period, before: previous }) : null,
    months: trendView(windows.months, windows.monthsBefore, series, total, { ...monthsText, note: metric.daily ? null : t("sections.rc.explore.monthlyOnly") }),
  });
  const subscriptionApps = shown.filter((p) => kinds[p.slug] === "subscription").map((p) => p.slug);
  const trends: Record<string, RcTrend> = {};
  const titles: Record<RcMetricId, string> = {
    revenue: t("sections.rc.revenue"),
    proceeds: t("sections.rc.proceeds"),
    avgTransaction: t("sections.rc.avgTransaction"),
    refunds: t("sections.rc.refunds"),
    customersNew: t("sections.rc.newCustomers"),
    arppu: t("sections.rc.arppu"),
    mrr: t("sections.rc.mrr"),
    actives: t("sections.rc.actives"),
    trials: t("sections.rc.trials"),
    churn: t("sections.rc.churn"),
    trialConversion: t("sections.rc.trialConversion"),
    mrrNet: t("sections.rc.mrrNet"),
  };
  for (const id of Object.keys(RC_METRICS) as RcMetricId[]) {
    const metric: RcMetric = RC_METRICS[id];
    const slugs = SUBSCRIPTION_METRICS.has(id) ? subscriptionApps : shown.map((p) => p.slug);
    if (slugs.length === 0) continue;
    // One colour per app wherever it appears: its place in RC_PROJECTS.
    const series = slugs.map((slug) => ({ key: slug, label: rcProjectName(slug, t), color: (RC_PROJECTS as readonly string[]).indexOf(slug), figure: metric.figure, projects: [slug] }));
    trends[id] = buildTrend(id, titles[id], metric, series, slugs.length > 1 ? { figure: metric.figure, projects: slugs } : null);
  }
  trends.grossVsProceeds = buildTrend(
    "grossVsProceeds",
    t("sections.rc.grossVsProceeds"),
    { unit: "money", stock: false, additive: false, goodWhenUp: true, daily: true },
    [
      { key: "revenue", label: t("sections.rc.revenue"), color: GROSS_COLOR, figure: "revenue", projects: scope },
      { key: "proceeds", label: t("sections.rc.proceeds"), color: NET_COLOR, figure: "proceeds", projects: scope },
    ],
    null,
  );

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
  const cells = {
    text: (text: string | null): RcCell => ({ text, value: text }),
    money: (value: number | null): RcCell => ({ text: money(value), value }),
    count: (value: number | null): RcCell => ({ text: rcCount(value), value }),
    pct: (value: number | null): RcCell => ({ text: rcPct(value), value }),
  };
  const productColumns: RcColumn[] = [
    { id: "product", header: t("sections.rc.colProduct") },
    { id: "app", header: t("sections.rc.colApp") },
    { id: "revenue", header: t("sections.rc.revenue"), align: "end" },
    { id: "proceeds", header: t("sections.rc.proceeds"), align: "end" },
    { id: "transactions", header: t("sections.rc.transactions"), align: "end" },
    { id: "avgPrice", header: t("sections.rc.colAvgPrice"), align: "end" },
    { id: "share", header: t("sections.rc.share"), align: "end", bar: true },
    ...(withSubs ? [{ id: "actives", header: t("sections.rc.actives"), align: "end" } as const] : []),
  ];
  const productRows: RcRow[] = products.map((row) => ({
    key: `${row.project}|${row.segment}`,
    title: row.segment,
    cells: { product: cells.text(row.label), app: cells.text(row.project ? rcProjectName(row.project, t) : null), revenue: cells.money(row.revenue), proceeds: cells.money(row.proceeds), transactions: cells.count(row.transactions), avgPrice: cells.money(row.avgPrice), share: cells.pct(row.share), actives: cells.count(row.actives) },
  }));
  const countryColumns: RcColumn[] = [
    { id: "country", header: t("sections.rc.colCountry") },
    { id: "revenue", header: t("sections.rc.revenue"), align: "end" },
    { id: "transactions", header: t("sections.rc.transactions"), align: "end" },
    { id: "share", header: t("sections.rc.share"), align: "end", bar: true },
    { id: "customersNew", header: t("sections.rc.newCustomers"), align: "end" },
  ];
  const countryRows: RcRow[] = countries.map((row) => ({
    key: row.segment,
    pinned: row.segment === "__rest",
    cells: { country: cells.text(row.label), revenue: cells.money(row.revenue), transactions: cells.count(row.transactions), share: cells.pct(row.share), customersNew: cells.count(row.customersNew) },
  }));
  const storeColumns: RcColumn[] = [
    { id: "store", header: t("sections.rc.colStore") },
    { id: "app", header: t("sections.rc.colApp") },
    { id: "revenue", header: t("sections.rc.revenue"), align: "end" },
    { id: "proceeds", header: t("sections.rc.proceeds"), align: "end" },
    { id: "storeFee", header: t("sections.rc.storeFee"), align: "end" },
    { id: "share", header: t("sections.rc.share"), align: "end", bar: true },
  ];
  const storeRows: RcRow[] = stores.map((row) => ({
    key: `${row.project}|${row.segment}`,
    cells: { store: cells.text(rcStoreName(row.segment, t)), app: cells.text(row.project ? rcProjectName(row.project, t) : null), revenue: cells.money(row.revenue), proceeds: cells.money(row.proceeds), storeFee: cells.pct(row.revenue && row.proceeds !== null ? 1 - row.proceeds / row.revenue : null), share: cells.pct(row.share) },
  }));
  // A table's raw figures for the shown period, as a CSV link in its section head.
  const tableCsv = (name: string, title: string, columns: RcColumn[], rows: RcRow[]) => {
    const matrix: RcMatrix = [columns.map((column) => column.header), ...rows.map((row) => columns.map((column) => {
      const value = row.cells[column.id]?.value ?? null;
      return typeof value === "number" ? Math.round(value * 10_000) / 10_000 : value;
    }))];
    return <RcCsvLink rows={matrix} file={`revenuecat-${name}-${rc.from}_${rc.to}${scope ? `-${scope[0]}` : ""}.csv`} label={t("sections.rc.explore.tableCsv", { table: title })} />;
  };

  // History.
  const months = monthlyRows(monthly, scope);
  const value = valuation(months, londonDate(new Date()));
  const exportHref = (format: string) => `/api/business-os/rc/export?format=${format}${scope ? `&app=${scope[0]}` : ""}`;

  return (
    <RcExploreProvider trends={trends} className="flex flex-col gap-8">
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
          <RcKpi trend="revenue" label={t("sections.rc.revenue")} value={money(now.revenue)} spark={spark("revenue")} delta={delta("revenue")} caption={t("sections.rc.transactionsCaption", { n: rcCount(now.transactions) ?? "0" })} />
          <RcKpi trend="proceeds" label={t("sections.rc.proceeds")} value={money(now.proceeds)} spark={spark("proceeds")} delta={delta("proceeds")} caption={now.storeFee === null ? undefined : t("sections.rc.feeCaption", { pct: rcPct(now.storeFee) ?? "" })} />
          <RcKpi trend="avgTransaction" label={t("sections.rc.avgTransaction")} value={money(now.avgTransaction)} delta={delta("avgTransaction")} />
          <RcKpi trend="refunds" label={t("sections.rc.refunds")} value={money(now.refunds)} delta={delta("refunds", false)} caption={now.refundRate === null ? undefined : t("sections.rc.refundCaption", { pct: rcPct(now.refundRate) ?? "" })} />
          <RcKpi trend="customersNew" label={t("sections.rc.newCustomers")} value={rcCount(now.customersNew)} spark={spark("customers_new")} delta={delta("customersNew")} caption={now.conversion === null ? undefined : t("sections.rc.conversionCaption", { pct: rcPct(now.conversion) ?? "" })} />
          <RcKpi trend="arppu" label={t("sections.rc.arppu")} value={money(now.arppu30d)} delta={delta("arppu30d")} caption={t("sections.rc.arppuCaption")} />
        </div>
      </Section>

      {withSubs ? (
        <Section title={t("sections.rc.subsTitle")} description={t("sections.rc.subsDesc")}>
          <div className="bos-kpis">
            <RcKpi trend="mrr" label={t("sections.rc.mrr")} value={money(now.mrr)} spark={spark("mrr")} delta={delta("mrr")} caption={now.arr === null ? undefined : t("sections.rc.arrCaption", { arr: money(now.arr) ?? "" })} />
            <RcKpi trend="actives" label={t("sections.rc.actives")} value={rcCount(now.actives)} spark={spark("actives")} delta={delta("actives")} caption={now.activesNew === null ? undefined : t("sections.rc.newSubsCaption", { n: rcCount(now.activesNew) ?? "0" })} />
            <RcKpi trend="trials" label={t("sections.rc.trials")} value={rcCount(now.trials)} spark={spark("trials")} delta={delta("trials")} caption={now.trialsNew === null ? undefined : t("sections.rc.newTrialsCaption", { n: rcCount(now.trialsNew) ?? "0" })} />
            <RcKpi trend="churn" label={t("sections.rc.churn")} value={rcPct(now.churnRate)} delta={delta("churnRate", false)} caption={now.churnedActives === null ? undefined : t("sections.rc.churnCaption", { n: rcCount(now.churnedActives) ?? "0" })} />
            <RcKpi trend="trialConversion" label={t("sections.rc.trialConversion")} value={rcPct(now.trialConversion)} caption={now.trialsStarted === null ? undefined : t("sections.rc.trialCaption", { converted: rcCount(now.trialsConverted) ?? "0", started: rcCount(now.trialsStarted) ?? "0" })} />
            <RcKpi trend="mrrNet" label={t("sections.rc.mrrNet")} value={money(now.mrrNet)} caption={t("sections.rc.mrrNetCaption", { gained: money((now.mrrNew ?? 0) + (now.mrrResubscription ?? 0) + (now.mrrExpansion ?? 0)) ?? "", lost: money((now.mrrChurned ?? 0) + (now.mrrContraction ?? 0)) ?? "" })} />
          </div>
        </Section>
      ) : null}

      <div className="bos-grid-2">
        <RcChartCard trend="revenue" title={t("sections.rc.revenueTrend")} meta={currency} kind="bar" stacked empty={t("sections.rc.noData")} />
        <RcChartCard trend="grossVsProceeds" meta={currency} kind="line" empty={t("sections.rc.noData")} />
        {trends.mrr ? <RcChartCard trend="mrr" title={t("sections.rc.mrrTrend")} meta={currency} kind="line" empty={t("sections.rc.noData")} /> : null}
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

      <Section title={t("sections.rc.productsTitle")} description={t("sections.rc.productsDesc")} actions={products.length ? tableCsv("products", t("sections.rc.productsTitle"), productColumns, productRows) : undefined}>
        <Card className="overflow-hidden">{products.length ? <RcTable label={t("sections.rc.productsTitle")} columns={productColumns} rows={productRows} /> : <p className="bos-caption p-4">{t("sections.rc.noData")}</p>}</Card>
      </Section>

      <div className="bos-grid-2">
        <Section title={t("sections.rc.countriesTitle")} description={t("sections.rc.countriesDesc")} actions={countries.length ? tableCsv("countries", t("sections.rc.countriesTitle"), countryColumns, countryRows) : undefined}>
          <Card className="overflow-hidden">{countries.length ? <RcTable label={t("sections.rc.countriesTitle")} columns={countryColumns} rows={countryRows} /> : <p className="bos-caption p-4">{t("sections.rc.noData")}</p>}</Card>
        </Section>
        <Section title={t("sections.rc.storesTitle")} description={t("sections.rc.storesDesc")} actions={stores.length ? tableCsv("stores", t("sections.rc.storesTitle"), storeColumns, storeRows) : undefined}>
          <Card className="overflow-hidden">{stores.length ? <RcTable label={t("sections.rc.storesTitle")} columns={storeColumns} rows={storeRows} /> : <p className="bos-caption p-4">{t("sections.rc.noData")}</p>}</Card>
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
    </RcExploreProvider>
  );
}
