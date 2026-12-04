import { KpiCard } from "@/components/business-os/admin/parts";
import { GenericTable } from "@/components/business-os/admin/tables";
import { SeriesChart, type ChartRow } from "@/components/business-os/ui/charts";
import { AudienceIcon } from "@/components/business-os/ui/icons";
import { Markdown } from "@/components/business-os/ui/markdown";
import { Card, CardHead, EmptyState, Notice, Section } from "@/components/business-os/ui/primitives";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { formatMoney, formatShortDate, groupDigits, humanize, periodLabel } from "@/lib/business-os/workspace/format";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { mauFor } from "@/lib/business-os/workspace/derive";
import { periodValue, rcCurrency } from "@/lib/business-os/rc/view";
import { rcMoney, rcProjectName } from "@/components/business-os/admin/sections/rc-subscriptions";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";
import { funnelDenominators, readTrafficReports, trafficPresentation, type TrafficReport } from "@/lib/business-os/workspace/present";
import { NOT_A_COUNT, dateKey, genericRows, numericKeys } from "@/lib/business-os/workspace/sources";

const count = (value: string | null) => (value === null ? null : groupDigits(value));

/* ---------- Audience ---------- */

function headlineValue(report: TrafficReport): string | null {
  const row = report.rows[0];
  if (!row) return null;
  const numeric = Object.entries(row).find(([key, value]) => !NOT_A_COUNT.test(key) && (typeof value === "number" || (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)))));
  return numeric ? groupDigits(String(numeric[1])) : null;
}

export async function Audience({ query, data }: { query: WorkspaceQuery; data: WorkspaceData }) {
  const { dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  if ("error" in data.snapshots) return <Notice>{t("sections.insights.audienceUnavailable")}</Notice>;
  const reports = readTrafficReports(data.snapshots.rows);
  const view = trafficPresentation(reports);
  const funnel = funnelDenominators(reports);
  const providers = [...new Set(view.dailyRows.map((row) => `${row.provider}|${row.project}`))];

  return (
    <div className="bos-audience flex flex-col gap-8">
      <Notice>{t("sections.insights.audienceNotice")}</Notice>
      <RevenuePerVisitor query={query} data={data} t={t} />
      {reports.length === 0 ? (
        <Card>
          <EmptyState icon={<AudienceIcon />} title={t("sections.insights.noAnalyticsTitle")}>
            {t("sections.insights.noAnalyticsBody")}
          </EmptyState>
        </Card>
      ) : null}

      {view.periodHeadlines.length > 0 ? (
        <div className="bos-kpis">
          {view.periodHeadlines.map((report) => (
            <KpiCard
              key={`${report.project}-${report.report}`}
              label={`${humanize(report.provider)} · ${humanize(report.report)}`}
              value={report.availability === "available" ? headlineValue(report) : null}
              caption={`${humanize(report.project)} · ${report.sourceTimezone ?? t("sections.insights.timezoneUnavailable")}${report.reason ? ` · ${humanize(report.reason)}` : ""}`}
            />
          ))}
        </div>
      ) : null}

      {providers.map((key) => {
        const [provider, project] = key.split("|");
        const rows = view.dailyRows.filter((row) => row.provider === provider && row.project === project).map((row) => row.row);
        const dateField = dateKey(rows);
        const metrics = numericKeys(rows).slice(0, 4);
        const chart: ChartRow[] = rows.map((row, index) => {
          const point: ChartRow = { label: dateField ? formatShortDate(String(row[dateField])) : String(index + 1) };
          for (const metric of metrics) point[metric] = row[metric] === null || row[metric] === undefined ? null : Number(row[metric]);
          return point;
        });
        return (
          <Card key={key} className="bos-audience__chart">
            <CardHead title={`${humanize(provider)} · ${humanize(project)}`} meta={t("sections.insights.dailyMeta")} />
            <div className="p-3 md:p-5">
              <SeriesChart kind="line" unit="count" data={chart} series={metrics.map((metric) => ({ key: metric, label: humanize(metric) }))} />
            </div>
          </Card>
        );
      })}

      {view.dimensionReports.map((report) => {
        const table = genericRows({ rows: report.rows });
        return (
          <Section
            key={`${report.project}-${report.report}`}
            title={`${humanize(report.provider)} · ${humanize(report.report)}`}
            description={t("sections.insights.dimensionDesc", {
              incomplete: report.completePropertyTotal === false ? t("sections.insights.dimensionIncomplete") : "",
            })}
          >
            <Card className="overflow-hidden">
              <GenericTable label={humanize(report.report)} columns={table.columns} rows={table.rows} />
            </Card>
            {report.limitations.length > 0 ? <Markdown size="sm">{report.limitations.map((item) => `- ${item}`).join("\n")}</Markdown> : null}
          </Section>
        );
      })}

      <Section title={t("sections.insights.funnelTitle")} description={t("sections.insights.funnelDesc")}>
        <div className="bos-kpis">
          <KpiCard label={t("sections.insights.funnelApp")} value={count(funnel.app)} />
          <KpiCard label={t("sections.insights.funnelWeb")} value={count(funnel.web)} />
          <KpiCard
            label={t("sections.insights.funnelUnknown")}
            value={funnel.unknown}
            caption={funnel.unknown === null ? t("sections.insights.funnelNotPresent") : undefined}
          />
        </div>
      </Section>
    </div>
  );
}

/* ---------- Revenue beside traffic ---------- */

/** Per app: website visitors this period (GA4), app revenue (RevenueCat) and revenue per visitor. */
function RevenuePerVisitor({ query, data, t }: { query: WorkspaceQuery; data: WorkspaceData; t: BosTranslate }) {
  const rc = data.rc && !("error" in data.rc) ? data.rc : null;
  if (!rc || !rc.projects.some((p) => p.configured)) return null;
  const currency = rcCurrency(rc.projects);
  const rows = rc.projects
    .filter((p) => p.configured)
    .map((p) => {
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
