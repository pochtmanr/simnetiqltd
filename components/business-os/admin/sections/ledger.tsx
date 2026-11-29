import { NewEntryButton } from "@/components/business-os/admin/chrome";
import { DrillTable, ExpensesTable, SalesTable } from "@/components/business-os/admin/tables";
import { Card, CardHead, Notice, Section } from "@/components/business-os/ui/primitives";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { humanize, metricLabel } from "@/lib/business-os/workspace/format";
import { OBSERVATION_LIMIT, type WorkspaceData } from "@/lib/business-os/workspace/load";
import { filterLabeledRows } from "@/lib/business-os/workspace/present";

export async function Sales({ query, data }: { query: WorkspaceQuery; data: WorkspaceData }) {
  const { dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  const rows =
    "error" in data.observations
      ? null
      : filterLabeledRows(
          data.observations.rows.filter((row) => !query.project || row.projectSlug === query.project),
          query,
        );
  const capped = !("error" in data.observations) && data.observations.rows.length >= OBSERVATION_LIMIT;
  const metricTitle = query.metric ? metricLabel(query.metric, t) : humanize(query.metric ?? "");
  return (
    <div className="flex flex-col gap-8">
      {query.metric ? (
        <Section
          title={t("sections.ledger.behindTitle", { metric: metricTitle })}
          description={t("sections.ledger.behindDesc")}
          actions={
            <a className="bos-caption bos-link" href={workspaceHref("/admin", query, { metric: null })}>
              {t("sections.ledger.backToSales")}
            </a>
          }
        >
          {data.drill && "error" in data.drill ? <Notice tone="bad">{t("sections.ledger.drillError", { error: humanize(data.drill.error).toLowerCase() })}</Notice> : null}
          {data.drill && "records" in data.drill ? (
            <Card className="overflow-hidden">
              <DrillTable records={data.drill.records} />
            </Card>
          ) : null}
        </Section>
      ) : null}
      <Section title={query.metric ? t("sections.ledger.allSalesTitle") : undefined}>
        {rows === null ? (
          <Notice>{t("sections.ledger.salesUnavailable")}</Notice>
        ) : (
          <Card className="overflow-hidden">
            <CardHead
              title={t("sections.ledger.recordCount", { n: rows.length })}
              meta={capped ? t("sections.ledger.recordsMeta", { limit: OBSERVATION_LIMIT }) : undefined}
            />
            <SalesTable rows={rows} projects={data.projects} />
          </Card>
        )}
      </Section>
    </div>
  );
}

export async function Expenses({ query, data, canWrite }: { query: WorkspaceQuery; data: WorkspaceData; canWrite: boolean }) {
  const { dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  if ("error" in data.expenses) return <Notice>{t("sections.ledger.expensesUnavailable")}</Notice>;
  const rows = data.expenses.rows.filter((row) => {
    if (query.project && row.projectSlug && row.projectSlug !== query.project) return false;
    if (query.currency && row.currency !== query.currency) return false;
    if (query.status && row.status !== query.status) return false;
    return true;
  });
  const drafts = rows.filter((row) => row.status === "draft").length;
  const sourceOwned = rows.filter((row) => row.sourceOwner === "project").length;
  const categories = "error" in data.categories ? null : data.categories.rows;
  return (
    <div className="flex flex-col gap-4">
      {query.source ? <Notice>{t("sections.ledger.sourceFilterNotice")}</Notice> : null}
      {sourceOwned > 0 ? (
        <Notice>
          {sourceOwned === 1 ? t("sections.ledger.sourceOwnedOne") : t("sections.ledger.sourceOwnedMany", { n: sourceOwned })}
        </Notice>
      ) : null}
      <Card className="overflow-hidden">
        <CardHead
          title={t("sections.ledger.expenseCount", { n: rows.length })}
          meta={drafts > 0 ? t("sections.ledger.draftsWaiting", { n: drafts }) : t("sections.ledger.allDates")}
          actions={canWrite ? <NewEntryButton projects={data.projects} categories={categories} project={query.project} kind="expense" label={t("sections.ledger.addExpense")} /> : null}
        />
        <ExpensesTable rows={rows} projects={data.projects} canWrite={canWrite} />
      </Card>
    </div>
  );
}