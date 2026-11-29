import { Amount, QualityPill } from "@/components/business-os/admin/parts";
import { CashIcon, DownloadIcon, StatementIcon } from "@/components/business-os/ui/icons";
import { ButtonLink, Card, CardHead, EmptyState, KeyValues, Notice, Section, StatusPill } from "@/components/business-os/ui/primitives";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { primaryReport, verifiedFor } from "@/lib/business-os/workspace/derive";
import { csvHref, workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { basisLabel, formatDate, formatDateTime, humanize, metricLabel, periodLabel } from "@/lib/business-os/workspace/format";
import type { BosLocale } from "@/lib/business-os/i18n";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";
import { OVERVIEW_METRICS, cashCaption, type ReportBucket } from "@/lib/business-os/workspace/present";

const BASE = "/admin" as const;

function bucketLabel(bucket: ReportBucket, t: BosTranslate, locale: BosLocale): string {
  const partial = bucket.partial ? ` · ${t("format.partial")}` : "";
  return `${formatDate(bucket.from, "—", locale)} – ${formatDate(bucket.to ? new Date(new Date(bucket.to).getTime() - 1).toISOString() : null, "—", locale)}${partial}`;
}

export async function Statements({ query, data }: { query: WorkspaceQuery; data: WorkspaceData }) {
  const { locale, dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  const primary = primaryReport(data);
  const report = primary.report;
  const basis = basisLabel(query.basis, t).toLowerCase();
  return (
    <div className="bos-statements flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="bos-caption">
          {t("sections.money.statementsCaption", {
            period: periodLabel(query, locale),
            basis,
            coverage: report?.coverage ?? t("sections.money.unavailableWord"),
            ukTime: t("format.ukTime"),
          })}
        </p>
        <ButtonLink href={csvHref(query)} size="sm">
          <DownloadIcon size={16} />
          {t("sections.money.downloadCsv")}
        </ButtonLink>
      </div>
      {primary.error ? <Notice tone="bad">{t("sections.money.reportError", { error: humanize(primary.error).toLowerCase() })}</Notice> : null}
      {report?.exclusions.length ? (
        <Notice tone="warn">
          {t("sections.money.exclusions", {
            list: report.exclusions.map((item) => `${item.projectSlug} (${humanize(item.reason).toLowerCase()})`).join(", "),
          })}
        </Notice>
      ) : null}
      {!report || report.buckets.length === 0 ? (
        <Card>
          <EmptyState icon={<StatementIcon />} title={t("sections.money.noBucketTitle")} />
        </Card>
      ) : (
        report.buckets.map((bucket) => <BucketStatement key={`${bucket.from}-${bucket.to}`} bucket={bucket} query={query} t={t} locale={locale} />)
      )}
      <div className="bos-statements__side flex flex-col gap-8">
        {report?.buckets[0] ? <Allocation bucket={report.buckets[0]} t={t} /> : null}
        <Legacy legacy={report?.buckets[0]?.legacy ?? null} t={t} />
      </div>
    </div>
  );
}

function BucketStatement({ bucket, query, t, locale }: { bucket: ReportBucket; query: WorkspaceQuery; t: BosTranslate; locale: BosLocale }) {
  const columns = [
    ...bucket.native.map((block) => ({ key: block.currency, label: block.currency, metrics: block.metrics, currency: block.currency })),
    ...(bucket.gbp.metrics ? [{ key: "gbp", label: t("sections.money.gbpConverted"), metrics: bucket.gbp.metrics, currency: "GBP" }] : []),
  ];
  return (
    <Section title={t("sections.money.pnlTitle")} description={bucketLabel(bucket, t, locale)}>
      <Card className="overflow-hidden">
        <div className="bos-table-wrap">
          <table className="bos-table" aria-label={t("sections.money.pnlTitle")}>
            <thead>
              <tr>
                <th>{t("sections.money.colLine")}</th>
                {columns.map((column) => (
                  <th key={column.key} data-align="end">
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {OVERVIEW_METRICS.map((metric) => (
                <tr key={metric}>
                  <td className="font-medium">{metricLabel(metric, t)}</td>
                  {columns.map((column) => {
                    const value = column.metrics[metric] ?? null;
                    return (
                      <td key={column.key} data-align="end">
                        <a
                          href={workspaceHref(BASE, query, { section: "sales", metric })}
                          className="inline-flex items-center justify-end gap-2 hover:underline"
                          title={value?.reason ? humanize(value.reason) : undefined}
                        >
                          <QualityPill metric={value} compact t={t} />
                          <Amount amount={value?.amount ?? null} currency={column.currency} t={t} />
                        </a>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {!bucket.gbp.metrics ? (
        <p className="bos-caption">
          {t("sections.money.gbpUnavailable")}
          {bucket.gbp.reason ? ` · ${humanize(bucket.gbp.reason).toLowerCase()}` : ""}.
        </p>
      ) : bucket.gbp.policyVersion ? (
        <p className="bos-caption">{t("sections.money.convertedPolicy", { version: bucket.gbp.policyVersion })}</p>
      ) : null}
    </Section>
  );
}

function Allocation({ bucket, t }: { bucket: ReportBucket; t: BosTranslate }) {
  const allocation = bucket.allocation;
  const rows: [string, string | null][] = [
    [t("sections.money.allocationBefore"), allocation.profit_before],
    [t("sections.money.allocationShared"), allocation.allocation],
    [t("sections.money.allocationAfter"), allocation.profit_after],
    [t("sections.money.companyCost"), allocation.company_cost],
    [t("sections.money.unallocated"), allocation.unallocated],
  ];
  return (
    <Section title={t("sections.money.allocationTitle")} description={allocation.reason ? humanize(allocation.reason) : t("sections.money.allocationDesc")}>
      <Card pad>
        <KeyValues rows={rows.map(([label, amount]) => [label, <Amount key={label} amount={amount} currency="GBP" t={t} />])} />
      </Card>
    </Section>
  );
}

function Legacy({ legacy, t }: { legacy: ReportBucket["legacy"]; t: BosTranslate }) {
  if (!legacy) {
    return <p className="bos-caption">{t("sections.money.legacyAbsent")}</p>;
  }
  const fields = legacy.preserved;
  const currency = legacy.currency ?? "USD";
  return (
    <Section title={t("sections.money.legacyTitle")} description={t("sections.money.legacyDesc", { version: legacy.formulaVersion ?? "sms-legacy-usd-v1" })}>
      <Card pad>
        <KeyValues
          rows={[
            [t("sections.money.legacyGross"), <Amount key="g" amount={fields?.gross ?? null} currency={currency} t={t} />],
            [t("sections.money.legacyAppleFee"), <Amount key="a" amount={fields?.apple_fee ?? null} currency={currency} t={t} />],
            [t("sections.money.legacyRefunds"), <Amount key="r" amount={fields?.refunds ?? null} currency={currency} t={t} />],
            [t("sections.money.legacyCashNet"), <Amount key="c" amount={fields?.cash_net ?? null} currency={currency} t={t} />],
            [t("sections.money.legacyNet"), <Amount key="l" amount={legacy.legacyNetAmount} currency={currency} t={t} />],
            [
              t("sections.money.legacyRealSpend"),
              <span key="s" className="text-[var(--color-text-dim)]">
                {t("format.unavailable")}
                {legacy.realSpendReason ? ` · ${humanize(legacy.realSpendReason).toLowerCase()}` : ""}
              </span>,
            ],
          ]}
        />
        {legacy.warnings.map((warning) => (
          <p key={warning} className="bos-caption mt-2">
            {warning}
          </p>
        ))}
      </Card>
    </Section>
  );
}

export async function CashAndPayouts({ query, data }: { query: WorkspaceQuery; data: WorkspaceData }) {
  const { locale, dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  const primary = primaryReport(data);
  const verified = verifiedFor(data, query.basis);
  const buckets = primary.report?.buckets ?? [];
  const balances = buckets.flatMap((bucket) => bucket.cash.balances);
  const movements = buckets.flatMap((bucket) => bucket.cash.movements);
  const residuals = buckets.flatMap((bucket) => bucket.cash.residuals);
  const unknown = t("format.unknown");
  return (
    <div className="bos-cash flex flex-col gap-8">
      {primary.error ? <Notice tone="bad">{t("sections.money.reportError", { error: humanize(primary.error).toLowerCase() })}</Notice> : null}
      <Section title={t("sections.money.balancesTitle")} description={t("sections.money.balancesDesc")}>
        {balances.length === 0 ? (
          <Card>
            <EmptyState icon={<CashIcon />} title={t("sections.money.noBalanceTitle")} />
          </Card>
        ) : (
          <div className="bos-kpis">
            {balances.map((balance) => (
              <div key={`${balance.snapshotKind}-${balance.asOf}`} className="bos-card bos-kpi">
                <div className="bos-kpi__top">
                  <span className="bos-label">{humanize(balance.snapshotKind)}</span>
                  <StatusPill status={balance.snapshotKind === "cash" && verified ? "verified" : "unverified"} t={t} />
                </div>
                <p className="bos-kpi__value">
                  <Amount amount={balance.amount} currency={balance.currency} t={t} />
                </p>
                <p className="bos-caption">
                  {cashCaption(balance.snapshotKind, verified, t)} · {t("sections.money.asOf", { when: formatDateTime(balance.asOf, unknown, locale) })} · {t("format.cash.notAdditive")}
                </p>
              </div>
            ))}
          </div>
        )}
      </Section>
      <Section title={t("sections.money.movementsTitle")} description={t("sections.money.movementsDesc")}>
        <Card className="overflow-hidden">
          {movements.length === 0 ? (
            <EmptyState title={t("sections.money.noMovements")} />
          ) : (
            <table className="bos-table" aria-label={t("sections.money.movementsTitle")}>
              <thead>
                <tr>
                  <th>{t("sections.money.colKind")}</th>
                  <th data-align="end">{t("sections.money.colAmount")}</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((movement, index) => (
                  <tr key={`${movement.kind}-${index}`}>
                    <td>
                      {humanize(movement.kind)} <span className="bos-caption">· {t("sections.money.notRevenue")}</span>
                    </td>
                    <td data-align="end">
                      <Amount amount={movement.amount} currency={movement.currency} t={t} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </Section>
      <Section title={t("sections.money.settlementsTitle")} description={t("sections.money.settlementsDesc")}>
        <Card className="overflow-hidden">
          {residuals.length === 0 ? (
            <EmptyState title={t("sections.money.allMatched")} />
          ) : (
            <>
              <CardHead title={t("sections.money.unmatchedHead", { n: residuals.length })} />
              <ul className="bos-rows">
                {residuals.map((residual, index) => (
                  <li key={index} className="bos-row">
                    <span className="bos-row__main">{t("sections.money.settlementN", { n: index + 1 })}</span>
                    <Amount amount={residual.amount} currency={residual.currency} className="font-semibold" t={t} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </Section>
    </div>
  );
}