import { KpiCard } from "@/components/business-os/admin/parts";
import { GenericTable } from "@/components/business-os/admin/tables";
import { SeriesChart, type ChartRow } from "@/components/business-os/ui/charts";
import { AudienceIcon, RepeatIcon } from "@/components/business-os/ui/icons";
import { Markdown } from "@/components/business-os/ui/markdown";
import { Card, CardHead, EmptyState, Notice, Section, StatusPill } from "@/components/business-os/ui/primitives";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { formatDateTime, formatShortDate, groupDigits, humanize } from "@/lib/business-os/workspace/format";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";
import { funnelDenominators, operationRows, readTrafficReports, subscriptionView, trafficPresentation, type TrafficReport } from "@/lib/business-os/workspace/present";
import { NOT_A_COUNT, dateKey, genericRows, numericKeys } from "@/lib/business-os/workspace/sources";

const count = (value: string | null) => (value === null ? null : groupDigits(value));

/* ---------- Subscriptions ---------- */

export async function Subscriptions({ data }: { data: WorkspaceData }) {
  const { dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  if ("error" in data.snapshots) return <Notice>{t("sections.insights.subscriptionsUnavailable")}</Notice>;
  const subscriptions = data.snapshots.rows.filter((row) => row.dataset === "subscriptions/summary");
  const operations = data.snapshots.rows.filter((row) => row.dataset === "operations/daily");
  return (
    <div className="flex flex-col gap-8">
      {subscriptions.length === 0 ? (
        <Card>
          <EmptyState icon={<RepeatIcon />} title={t("sections.insights.noSubscriptionsTitle")}>
            {t("sections.insights.noSubscriptionsBody")}
          </EmptyState>
        </Card>
      ) : null}
      {subscriptions.map((row) => {
        const view = subscriptionView(row.body);
        return (
          <Section
            key={row.snapshotId}
            title={humanize(row.projectSlug ?? "Project")}
            description={t("sections.insights.sectionAsOf", { when: formatDateTime(row.dataAsOf, "unknown") })}
            actions={<StatusPill status={row.status} t={t} />}
          >
            {view.state === "missing" ? <Notice>{t("sections.insights.metricsUnavailable")}</Notice> : null}
            {view.state === "unsupported" ? (
              <Notice>{t("sections.insights.notReported", { reason: humanize(view.reason).toLowerCase() })}</Notice>
            ) : null}
            {view.state === "ready" ? (
              <div className="bos-kpis">
                <KpiCard label={t("sections.insights.mrr")} metric={view.mrr} />
                <KpiCard label={t("sections.insights.contracts")} value={count(view.contracts.value)} caption={view.contracts.reason ? humanize(view.contracts.reason) : undefined} />
                <KpiCard label={t("sections.insights.customers")} value={count(view.customers.value)} caption={view.customers.reason ? humanize(view.customers.reason) : undefined} />
                <KpiCard label={t("sections.insights.paidAccess")} value={count(view.paidAccess.value)} caption={view.paidAccess.reason ? humanize(view.paidAccess.reason) : undefined} />
              </div>
            ) : null}
            {view.state !== "missing" ? view.warnings.map((warning) => <p key={warning} className="bos-caption">{warning}</p>) : null}
          </Section>
        );
      })}

      <Section title={t("sections.insights.operationsTitle")} description={t("sections.insights.operationsDesc")}>
        {operations.length === 0 ? (
          <Card>
            <EmptyState title={t("sections.insights.noOperationsTitle")} />
          </Card>
        ) : null}
        {operations.map((row) => {
          const view = operationRows(row.body);
          if (!view) return <Notice key={row.snapshotId}>{t("sections.insights.operationsUnreadable")}</Notice>;
          const flowNames = [...new Set(view.flows.map((flow) => flow.name))];
          const dates = [...new Set(view.flows.map((flow) => flow.date))].sort();
          const chart: ChartRow[] = dates.map((date) => {
            const point: ChartRow = { label: formatShortDate(date) };
            for (const name of flowNames) {
              const hit = view.flows.find((flow) => flow.date === date && flow.name === name);
              point[name] = hit ? Number(hit.count) : null;
            }
            return point;
          });
          const stocks = view.stocks.map((stock) => ({ date: stock.date, name: humanize(stock.name), count: groupDigits(stock.count) }));
          return (
            <div key={row.snapshotId} className="bos-grid-2">
              <Card>
                <CardHead title={t("sections.insights.dailyFlows", { project: humanize(row.projectSlug ?? "project") })} actions={<StatusPill status={row.status} t={t} />} />
                <div className="p-3 md:p-5">
                  <SeriesChart kind="bar" unit="count" stacked data={chart} series={flowNames.map((name) => ({ key: name, label: humanize(name) }))} empty={t("sections.insights.noFlows")} />
                </div>
              </Card>
              <Card className="overflow-hidden">
                <CardHead title={t("sections.insights.stocks")} meta={t("sections.insights.stocksMeta")} />
                <GenericTable label={t("sections.insights.stocks")} columns={["date", "name", "count"]} rows={stocks} />
              </Card>
              {view.warnings.map((warning) => (
                <p key={warning} className="bos-caption">
                  {warning}
                </p>
              ))}
            </div>
          );
        })}
      </Section>
    </div>
  );
}

/* ---------- Audience ---------- */

function headlineValue(report: TrafficReport): string | null {
  const row = report.rows[0];
  if (!row) return null;
  const numeric = Object.entries(row).find(([key, value]) => !NOT_A_COUNT.test(key) && (typeof value === "number" || (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)))));
  return numeric ? groupDigits(String(numeric[1])) : null;
}

export async function Audience({ data }: { data: WorkspaceData }) {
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
