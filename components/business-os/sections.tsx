import type { ReactNode } from "react";
import { Files } from "@/components/business-os/admin/sections/files";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { EntryForm } from "@/components/business-os/entry-form";
import { ExpenseActions } from "@/components/business-os/expense-actions";
import { ToastProvider } from "@/components/business-os/ui/overlay";
import { csvHref, workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { attentionFor, headlineMetrics, primaryReport, verifiedFor } from "@/lib/business-os/workspace/derive";
import { DOCUMENT_LIMIT, type WorkspaceData } from "@/lib/business-os/workspace/load";
import {
  cashCaption,
  displayAmount,
  filterLabeledRows,
  funnelDenominators,
  operationRows,
  OVERVIEW_METRICS,
  readTrafficReports,
  subscriptionView,
  trafficPresentation,
  type CurrencyBlock,
  type FinancialReportView,
  type MoneyMetric,
  type ReportBucket,
} from "@/lib/business-os/workspace/present";

const PROJECT_METRICS = ["gross_customer_sales", "net_proceeds", "operating_profit"] as const;

const METRIC_LABELS: Record<string, string> = {
  gross_customer_sales: "Sales",
  net_proceeds: "Proceeds",
  direct_costs: "Direct costs",
  operating_expenses: "Operating expenses",
  operating_profit: "Operating profit",
  net_profit: "Net profit",
};

const TG_CARD = "rounded-2xl border border-border bg-surface";
const TG_ROW = "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-3 text-start text-sm font-semibold";

function LaterPanel({ title, t }: { title: string; t: BosTranslate }) {
  return (
    <section className={`${TG_CARD} px-4 py-4`}>
      <h2 className="font-display text-lg font-bold">{title}</h2>
      <p className="mt-2 text-sm text-text-dim">{t("tg.laterBody")}</p>
    </section>
  );
}

function Glyph({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

function homeBlock(report: FinancialReportView | null): { metrics: Record<string, MoneyMetric | null> | null; limit: string | null; bucket: ReportBucket | null } {
  const bucket = report?.buckets[0] ?? null;
  return { ...headlineMetrics(bucket), bucket };
}

function figureDetail(metric: MoneyMetric | null, limit: string | null): string {
  if (!metric) return limit ?? "unavailable";
  const shown = displayAmount(metric);
  return shown.reason ? `${shown.quality} · ${shown.reason}` : shown.quality;
}

function StatTile({ href, label, value, detail, icon }: { href: string; label: string; value: string; detail: string; icon: ReactNode }) {
  return (
    <a href={href} className="block h-full rounded-2xl border border-border bg-surface px-3 py-3">
      <p className="font-display text-2xl font-bold leading-tight break-words">{value}</p>
      <p className="mt-1 flex items-center gap-1.5 text-xs text-text-dim">
        <span className="text-primary">{icon}</span>
        {label}
      </p>
      <p className="mt-1 truncate text-xs text-text-dim">{detail}</p>
    </a>
  );
}

function HomeRows({ base, query, links }: { base: "/admin" | "/tg"; query: WorkspaceQuery; links: readonly (readonly [string, string])[] }) {
  return (
    <nav className={`${TG_CARD} divide-y divide-border p-1`}>
      {links.map(([section, label]) => (
        <a key={section} href={workspaceHref(base, query, { section, metric: null })} className={TG_ROW}>
          <span className="flex-1">{label}</span>
          <span aria-hidden className="text-text-dim">›</span>
        </a>
      ))}
    </nav>
  );
}

function nativeFigures(block: CurrencyBlock): string {
  return PROJECT_METRICS.map((metric) => `${METRIC_LABELS[metric]} ${displayAmount(block.metrics[metric] ?? null).text}`).join(" · ");
}

function MoneyValue({
  metric,
  basis,
  windowLabel,
}: {
  metric: MoneyMetric | null;
  basis?: string | null;
  windowLabel?: string | null;
}) {
  const shown = displayAmount(metric);
  return (
    <>
      <p className="text-lg">{shown.text}</p>
      <p className="text-xs text-text-dim">
        {shown.quality}
        {shown.reason ? ` · ${shown.reason}` : ""}
        {metric?.coverage ? ` · ${metric.coverage}` : ""}
        {metric?.currency ? ` · ${metric.currency}` : ""}
        {basis ? ` · ${basis}` : ""}
        {windowLabel ? ` · ${windowLabel}` : ""}
      </p>
    </>
  );
}

function windowLabel(from: string | null, to: string | null): string {
  return `${from ?? "Unavailable"} to ${to ?? "Unavailable"}`;
}

function ReportBlocks({
  report,
  query,
  base,
  verifiedCash,
  surface = "admin",
}: {
  report: FinancialReportView;
  query: WorkspaceQuery;
  base: "/admin" | "/tg";
  verifiedCash: boolean;
  surface?: "admin" | "tg";
}) {
  if (report.buckets.length === 0) return <p className="text-sm text-text-dim">No report bucket for this window.</p>;
  return (
    <div className="flex flex-col gap-6">
      {report.buckets.map((bucket) => (
        <Bucket key={`${bucket.from}-${bucket.to}`} bucket={bucket} query={query} base={base} verifiedCash={verifiedCash} basis={report.basis} surface={surface} />
      ))}
    </div>
  );
}

function Bucket({
  bucket,
  query,
  base,
  verifiedCash,
  basis,
  surface,
}: {
  bucket: ReportBucket;
  query: WorkspaceQuery;
  base: "/admin" | "/tg";
  verifiedCash: boolean;
  basis: string | null;
  surface: "admin" | "tg";
}) {
  const period = windowLabel(bucket.from, bucket.to);
  const cardBasis = basis ?? query.basis;
  const tile = surface === "tg" ? "rounded-2xl border border-border bg-surface px-3 py-3" : "rounded-md border border-border bg-surface px-3 py-3";
  const panel = surface === "tg" ? "rounded-2xl border border-border bg-surface px-3 py-3" : "rounded-md border border-border px-3 py-3";
  return (
    <section className="flex flex-col gap-4">
      <p className="text-xs text-text-dim">
        {period} · {cardBasis} · {bucket.partial ? "partial bucket" : "full bucket"} · Europe/London
      </p>
      {bucket.native.map((block) => (
        <div key={block.currency} className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">{block.currency}</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {OVERVIEW_METRICS.map((metric) => (
              <a
                key={metric}
                href={workspaceHref(base, query, { section: "sales", metric })}
                className={tile}
              >
                <p className="text-xs text-text-dim">{METRIC_LABELS[metric]}</p>
                <MoneyValue metric={block.metrics[metric] ?? null} basis={cardBasis} windowLabel={period} />
              </a>
            ))}
          </div>
        </div>
      ))}
      <div className={panel}>
        <h3 className="text-sm font-medium">GBP</h3>
        {bucket.gbp.metrics ? (
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {OVERVIEW_METRICS.map((metric) => (
              <a
                key={metric}
                href={workspaceHref(base, query, { section: "sales", metric })}
                className={tile}
              >
                <p className="text-xs text-text-dim">{METRIC_LABELS[metric]}</p>
                <MoneyValue metric={bucket.gbp.metrics?.[metric] ?? null} basis={cardBasis} windowLabel={period} />
              </a>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm">Unavailable{bucket.gbp.reason ? ` · ${bucket.gbp.reason}` : ""}</p>
        )}
        {bucket.gbp.policyVersion ? <p className="mt-2 text-xs text-text-dim">Policy {bucket.gbp.policyVersion}</p> : null}
      </div>
      <AllocationView allocation={bucket.allocation} />
      <CashView bucket={bucket} verifiedCash={verifiedCash} surface={surface} />
      <LegacyView legacy={bucket.legacy} surface={surface} />
    </section>
  );
}

function AllocationView({ allocation }: { allocation: Record<string, string | null> }) {
  const rows = [
    ["Before shared allocation", allocation.profit_before],
    ["Shared allocation", allocation.allocation],
    ["After shared allocation", allocation.profit_after],
    ["Company cost", allocation.company_cost],
    ["Unallocated remainder", allocation.unallocated],
  ];
  return (
    <section>
      <h3 className="text-sm font-medium">Shared allocation</h3>
      {allocation.reason ? <p className="text-sm text-text-dim">Reason {allocation.reason}</p> : null}
      <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
        {rows.map(([label, amount]) => (
          <div key={label}>
            <dt className="text-text-dim">{label}</dt>
            <dd>{amount === null ? "Unavailable" : `${amount} GBP`}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function CashView({ bucket, verifiedCash, surface }: { bucket: ReportBucket; verifiedCash: boolean; surface: "admin" | "tg" }) {
  const balanceCard = surface === "tg" ? "rounded-2xl border border-border bg-surface px-3 py-2" : "rounded-md border border-border px-3 py-2";
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Cash and payouts</h3>
      {bucket.cash.balances.length === 0 ? <p className="text-sm text-text-dim">No balance snapshot in this window.</p> : null}
      <ul className="flex flex-col gap-2 text-sm">
        {bucket.cash.balances.map((balance) => (
          <li key={`${balance.snapshotKind}-${balance.asOf}`} className={balanceCard}>
            <p>{balance.amount === null ? "Unavailable" : `${balance.amount} ${balance.currency ?? ""}`}</p>
            <p className="text-xs text-text-dim">
              {cashCaption(balance.snapshotKind, verifiedCash)} · as of {balance.asOf ?? "unknown"} · not additive
            </p>
          </li>
        ))}
      </ul>
      {bucket.cash.movements.length > 0 ? (
        <ul className="text-sm">
          {bucket.cash.movements.map((movement, index) => (
            <li key={`${movement.kind}-${index}`}>
              {movement.kind}: {movement.amount === null ? "Unavailable" : `${movement.amount} ${movement.currency ?? ""}`} · not revenue
            </li>
          ))}
        </ul>
      ) : null}
      {bucket.cash.residuals.length > 0 ? (
        <p className="text-sm text-text-dim">{bucket.cash.residuals.length} unmatched settlements in this window.</p>
      ) : null}
    </section>
  );
}

function LegacyView({ legacy, surface }: { legacy: ReportBucket["legacy"]; surface: "admin" | "tg" }) {
  if (!legacy) return <p className="text-sm text-text-dim">Frozen SMS legacy snapshot is absent for this window.</p>;
  const fields = legacy.preserved;
  return (
    <section className={surface === "tg" ? "rounded-2xl border border-border bg-surface px-3 py-3 text-sm" : "rounded-md border border-border px-3 py-3 text-sm"}>
      <h3 className="font-medium">Frozen SMS legacy</h3>
      <p className="text-xs text-text-dim">
        {legacy.formulaVersion ?? "sms-legacy-usd-v1"} · {legacy.currency ?? "USD"} · cash net is proceeds, not bank cash
      </p>
      <dl className="mt-2 grid gap-1">
        <div>Gross {fields?.gross ?? "Unavailable"}</div>
        <div>Apple fee {fields?.apple_fee ?? "Unavailable"}</div>
        <div>Refunds {fields?.refunds ?? "Unavailable"}</div>
        <div>Cash net {fields?.cash_net ?? "Unavailable"}</div>
        <div>Legacy net {legacy.legacyNetAmount ?? "Unavailable"}</div>
        <div>Real spend Unavailable{legacy.realSpendReason ? ` · ${legacy.realSpendReason}` : ""}</div>
      </dl>
      {legacy.warnings.map((warning) => (
        <p key={warning} className="mt-1 text-xs text-text-dim">
          {warning}
        </p>
      ))}
    </section>
  );
}

function salesRows(data: WorkspaceData, query: WorkspaceQuery) {
  if ("error" in data.observations) return data.observations;
  const scoped = data.observations.rows.filter((row) => !query.project || row.projectSlug === query.project);
  return {
    rows: filterLabeledRows(
      scoped.map((row) => ({ ...row, currency: row.currency, source: row.source, status: row.status })),
      query,
    ),
  };
}

export async function WorkspaceSection({
  surface,
  base,
  query,
  data,
  canWrite,
}: {
  surface: "admin" | "tg";
  base: "/admin" | "/tg";
  query: WorkspaceQuery;
  data: WorkspaceData;
  canWrite: boolean;
}) {
  const { dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  const section = query.section;
  if (section === "documents") {
    const docs = data.documents;
    const rows = docs && "rows" in docs ? docs.rows : [];
    let error: string | null = null;
    if (!docs) error = "not_loaded";
    else if ("error" in docs) error = docs.error;
    return (
      <div className="bos" data-surface={surface}>
        <ToastProvider>
          <Files rows={rows} error={error} projects={data.projects} canWrite={canWrite} limit={DOCUMENT_LIMIT} />
        </ToastProvider>
      </div>
    );
  }
  if (section === "records" || section === "timeline") {
    const title = section === "records" ? t("tg.businessRecords") : t("tg.timeline");
    return <LaterPanel title={title} t={t} />;
  }
  if (section === "more") return <MoreLinks base={base} query={query} t={t} />;
  if (section === "add" || section === "expenses") {
    return (
      <div className="flex flex-col gap-6" data-surface={surface}>
        <EntryForm projects={data.projects} categories={"error" in data.categories ? null : data.categories.rows} canWrite={canWrite} />
        {section === "expenses" ? <Expenses data={data} query={query} canWrite={canWrite} surface={surface} /> : null}
      </div>
    );
  }
  if (section === "projects") return <Projects data={data} surface={surface} />;
  if (section === "sales") return <Sales query={query} data={data} surface={surface} />;
  if (section === "subscriptions") return <Subscriptions data={data} surface={surface} />;
  if (section === "traffic") return <Traffic data={data} surface={surface} />;
  if (section === "accounts") return <Accounts data={data} query={query} base={base} surface={surface} />;
  if (section === "reports") return <Reports data={data} query={query} base={base} surface={surface} />;
  if (section === "integrations") return <Integrations data={data} surface={surface} />;
  if (section === "settings") return null;
  if (section === "money") return <Money data={data} query={query} base={base} t={t} />;
  return <TgHome data={data} query={query} base={base} t={t} />;
}

function TgHome({ data, query, base, t }: { data: WorkspaceData; query: WorkspaceQuery; base: "/admin" | "/tg"; t: BosTranslate }) {
  const primary = primaryReport(data);
  const attention = attentionFor(data, t);
  const block = homeBlock(primary.report);
  const verified = verifiedFor(data, query.basis);
  const missing = !primary.report || primary.report.buckets.length === 0;
  return (
    <div className="flex flex-col gap-5">
      {primary.error ? <p className={`${TG_CARD} px-4 py-4 text-sm`}>Report {primary.error.replaceAll("_", " ")}.</p> : null}
      {"error" in data.gates ? <p className={`${TG_CARD} px-4 py-4 text-sm`}>{t("tg.gatesUnavailable")}</p> : null}
      {"error" in data.health ? <p className={`${TG_CARD} px-4 py-4 text-sm`}>{t("tg.healthUnavailable")}</p> : null}
      {missing ? (
        <p className={`${TG_CARD} px-4 py-4 text-sm`}>{t("tg.noReportBucket")}</p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {(["gross_customer_sales", "net_proceeds", "operating_profit"] as const).map((metric) => (
            <StatTile
              key={metric}
              href={workspaceHref(base, query, { section: "sales", metric })}
              label={METRIC_LABELS[metric] ?? metric}
              value={displayAmount(block.metrics?.[metric] ?? null).text}
              detail={figureDetail(block.metrics?.[metric] ?? null, block.limit)}
              icon={metric === "gross_customer_sales" ? <SalesIcon /> : metric === "net_proceeds" ? <ProceedsIcon /> : <ProfitIcon />}
            />
          ))}
          {attention.length > 0 ? (
            <StatTile
              href={workspaceHref(base, query, { section: "money", metric: null })}
              label={t("tg.attention")}
              value={String(attention.length)}
              detail={attention[0]?.text ?? ""}
              icon={<AttentionIcon />}
            />
          ) : (
            <CashTile bucket={block.bucket} verified={verified} href={workspaceHref(base, query, { section: "accounts", metric: null })} />
          )}
        </div>
      )}
      <HomeRows
        base={base}
        query={query}
        links={[
          ["money", t("tg.tabs.money")],
          ["add", t("tg.tabs.add")],
          ["documents", t("tg.tabs.documents")],
          ["projects", t("nav.groups.projects")],
        ]}
      />
      <ProjectRows data={data} query={query} base={base} />
      {data.connections.length === 0 ? <p className={`${TG_CARD} px-4 py-4 text-sm`}>{t("tg.noSourceRegistered")}</p> : null}
    </div>
  );
}

function CashTile({ bucket, verified, href }: { bucket: ReportBucket | null; verified: boolean; href: string }) {
  const balance = bucket?.cash.balances.find((item) => item.snapshotKind === "cash") ?? bucket?.cash.balances[0] ?? null;
  const value = !balance || balance.amount === null ? "Unavailable" : `${balance.amount}${balance.currency ? ` ${balance.currency}` : ""}`;
  const detail = balance ? cashCaption(balance.snapshotKind, verified) : "No balance snapshot in this window.";
  return <StatTile href={href} label="Cash" value={value} detail={detail} icon={<CashIcon />} />;
}

function ProjectRows({ data, query, base }: { data: WorkspaceData; query: WorkspaceQuery; base: "/admin" | "/tg" }) {
  return (
    <section className={`${TG_CARD} p-1`}>
      {data.byProject.length === 0 ? <p className="px-3 py-3 text-sm text-text-dim">No project report in this window.</p> : null}
      {data.byProject.map((project) => {
        const name = data.projects.find((item) => item.slug === project.slug)?.name ?? project.slug;
        const bucket = project.report?.buckets[0];
        const natives = bucket?.native ?? [];
        return (
          <a key={project.slug} href={workspaceHref(base, query, { project: project.slug, section: "overview", metric: null })} className={TG_ROW}>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{name}</span>
              {project.error ? <span className="mt-1 block text-xs font-normal text-text-dim">Report {project.error.replaceAll("_", " ")}.</span> : null}
              {!project.error && natives.length === 0 ? <span className="mt-1 block text-xs font-normal text-text-dim">No report bucket for this window.</span> : null}
              {!project.error
                ? natives.map((block) => (
                    <span key={block.currency} className="mt-1 block text-xs font-normal text-text-dim">
                      {block.currency} · {nativeFigures(block)}
                    </span>
                  ))
                : null}
            </span>
            <span aria-hidden className="text-text-dim">›</span>
          </a>
        );
      })}
    </section>
  );
}

function SalesIcon() {
  return (
    <Glyph>
      <path d="M6 7h12v12H6z" />
      <path d="M9 7V5h6v2" />
      <path d="M9 12h6" />
    </Glyph>
  );
}

function ProceedsIcon() {
  return (
    <Glyph>
      <path d="M12 5v10" />
      <path d="m8 11 4 4 4-4" />
      <path d="M6 19h12" />
    </Glyph>
  );
}

function ProfitIcon() {
  return (
    <Glyph>
      <path d="M5 16V8" />
      <path d="M5 16h14" />
      <path d="M9 16v-3" />
      <path d="M13 16V9" />
      <path d="M17 16v-5" />
    </Glyph>
  );
}

function AttentionIcon() {
  return (
    <Glyph>
      <circle cx="12" cy="12" r="7" />
      <path d="M12 8v5" />
      <path d="M12 16h.01" />
    </Glyph>
  );
}

function CashIcon() {
  return (
    <Glyph>
      <rect x="3" y="7" width="18" height="12" rx="2" />
      <path d="M3 11h18" />
    </Glyph>
  );
}

function Money({ data, query, base, t }: { data: WorkspaceData; query: WorkspaceQuery; base: "/admin" | "/tg"; t: BosTranslate }) {
  const attention = attentionFor(data, t);
  return (
    <div className="flex flex-col gap-5">
      <HomeRows
        base={base}
        query={query}
        links={[
          ["sales", "Sales"],
          ["expenses", "Expenses"],
          ["accounts", "Accounts"],
          ["subscriptions", "Subscriptions"],
          ["reports", "Reports"],
        ]}
      />
      <section className={`${TG_CARD} px-4 py-4`}>
        <h2 className="font-display text-lg font-bold">Attention</h2>
        {attention.length === 0 ? <p className="mt-2 text-sm text-text-dim">No attention items in this window.</p> : null}
        <ul className="mt-2 flex flex-col gap-2 text-sm">
          {attention.map((item) => (
            <li key={item.id}>{item.text}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Projects({ data, surface }: { data: WorkspaceData; surface: "admin" | "tg" }) {
  const exclusions = data.company.report?.exclusions ?? data.byProject.flatMap((project) => project.report?.exclusions ?? []);
  return (
    <section>
      <h2 className={surface === "tg" ? "font-display text-lg font-bold" : "text-lg font-medium"}>Projects</h2>
      <ul className={surface === "tg" ? `${TG_CARD} mt-3 divide-y divide-border p-1 text-sm` : "mt-3 flex flex-col gap-2 text-sm"}>
        {data.projects.map((project) => {
          const exclusion = exclusions.find((item) => item.projectSlug === project.slug);
          return (
            <li key={project.id} className={surface === "tg" ? "px-3 py-3" : "rounded-md border border-border px-3 py-2"}>
              <p className="font-medium">{project.name}</p>
              <p className="text-text-dim">
                {project.state}
                {project.reportingEnabled ? "" : " · reporting disabled"}
                {exclusion ? ` · ${exclusion.reason}` : ""}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Sales({ data, query, surface }: { data: WorkspaceData; query: WorkspaceQuery; surface: "admin" | "tg" }) {
  const rows = salesRows(data, query);
  return (
    <section className="flex flex-col gap-4">
      <h2 className={surface === "tg" ? "font-display text-lg font-bold" : "text-lg font-medium"}>Sales and transactions</h2>
      {query.metric ? <p className="text-sm text-text-dim">Drill-through for {query.metric.replaceAll("_", " ")}.</p> : null}
      {data.drill && "error" in data.drill ? <p className="text-sm text-error">Drill {data.drill.error.replaceAll("_", " ")}.</p> : null}
      {data.drill && "records" in data.drill ? (
        <ul className="flex flex-col gap-2 text-sm">
          {data.drill.records.length === 0 ? <li className="text-text-dim">No drill records for this metric.</li> : null}
          {data.drill.records.map((record, index) => (
            <li key={String(record.observation_id ?? index)} className={surface === "tg" ? "rounded-2xl border border-border bg-surface px-3 py-3" : "rounded-md border border-border px-3 py-2"}>
              <p>
                {String(record.record_type ?? "record")} · revision {String(record.revision ?? "")} · {String(record.formula_version ?? "")}
              </p>
              <p>{typeof record.original_amount === "string" ? `${record.original_amount} ${String(record.original_currency ?? "")}` : "Unavailable"}</p>
            </li>
          ))}
        </ul>
      ) : null}
      {"error" in rows ? <p className="text-sm text-text-dim">Sales rows are unavailable.</p> : null}
      {"rows" in rows && rows.rows.length === 0 ? <p className="text-sm text-text-dim">No observations in this window.</p> : null}
      {"rows" in rows ? (
        <ul className="flex flex-col gap-2 text-sm">
          {rows.rows.map((row) => (
            <li key={row.id} className={surface === "tg" ? "rounded-2xl border border-border bg-surface px-3 py-3" : "rounded-md border border-border px-3 py-2"}>
              <p>
                {row.recordType} · {row.status} · {row.quality} · {row.projectSlug ?? "unknown project"}
              </p>
              <p>{row.amount === null ? "Unavailable" : `${row.amount} ${row.currency ?? ""}`}{row.amountReason ? ` · ${row.amountReason}` : ""}</p>
              <p className="text-xs text-text-dim">
                {row.occurredAt} · {row.source ?? "source unspecified"} · {row.channel ?? "channel unspecified"} · {row.store ?? "store unspecified"} · {row.processor ?? "processor unspecified"}
              </p>
              <p className="text-xs text-text-dim">
                {row.formulaVersion} · revision {row.revision}
                {row.supersedesRevision ? ` · replaces ${row.supersedesRevision}` : ""} · {row.postingRole}
              </p>
              {row.components.length > 0 ? (
                <ul className="mt-1 text-xs text-text-dim">
                  {row.components.map((component) => (
                    <li key={component.componentId}>
                      {component.componentType} · {component.quality} · {component.amount === null ? "Unavailable" : `${component.amount} ${component.currency ?? ""}`} · {component.postingRole}
                      {component.reason ? ` · ${component.reason}` : ""}
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function Expenses({ data, query, canWrite, surface }: { data: WorkspaceData; query: WorkspaceQuery; canWrite: boolean; surface: "admin" | "tg" }) {
  if ("error" in data.expenses) return <p className="text-sm text-text-dim">Expenses are unavailable.</p>;
  const rows = data.expenses.rows.filter((row) => {
    if (query.project && row.projectSlug && row.projectSlug !== query.project) return false;
    if (query.currency && row.currency !== query.currency) return false;
    if (query.status && row.status !== query.status) return false;
    return true;
  });
  return (
    <section className="flex flex-col gap-3">
      <h2 className={surface === "tg" ? "font-display text-lg font-bold" : "text-lg font-medium"}>Expenses</h2>
      {query.source ? <p className="text-sm text-text-dim">The source filter applies to sales rows.</p> : null}
      {rows.length === 0 ? <p className="text-sm text-text-dim">No expenses match these filters.</p> : null}
      <ul className="flex flex-col gap-3 text-sm">
        {rows.map((expense) => (
          <li key={expense.id} className={surface === "tg" ? "rounded-2xl border border-border bg-surface px-3 py-3" : "rounded-md border border-border px-3 py-3"}>
            <p>
              {expense.workflowKind} · {expense.status} · {expense.sourceOwner === "simnetiq" ? "Central" : expense.projectSlug ?? "Source project"}
            </p>
            <p>{expense.amount === null ? "Unavailable" : `${expense.amount} ${expense.currency ?? ""}`}</p>
            <p className="text-xs text-text-dim">
              {expense.vendor ?? "No vendor"} · service {expense.serviceOn ?? "unset"} · tax {expense.taxAmount ?? "unset"}
            </p>
            {expense.allocations.length > 0 ? (
              <ul className="mt-1 text-xs text-text-dim">
                {expense.allocations.map((allocation) => (
                  <li key={allocation.id}>
                    {allocation.projectSlug ?? "project"} · {allocation.amount ?? "Unavailable"}
                  </li>
                ))}
              </ul>
            ) : null}
            {expense.sourceOwner === "project" ? (
              <p className="mt-2 text-text-dim">Edited in the source project. This workspace does not change source-owned expenses.</p>
            ) : canWrite ? (
              <ExpenseActions expense={expense} projects={data.projects} />
            ) : (
              <p className="mt-2 text-text-dim">Read-only membership.</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Subscriptions({ data, surface }: { data: WorkspaceData; surface: "admin" | "tg" }) {
  if ("error" in data.snapshots) return <p className="text-sm text-text-dim">Subscription snapshots are unavailable.</p>;
  const subscriptions = data.snapshots.rows.filter((row) => row.dataset === "subscriptions/summary");
  const operations = data.snapshots.rows.filter((row) => row.dataset === "operations/daily");
  return (
    <section className="flex flex-col gap-4">
      <h2 className={surface === "tg" ? "font-display text-lg font-bold" : "text-lg font-medium"}>Doppler subscriptions</h2>
      {subscriptions.length === 0 ? <p className="text-sm text-text-dim">No subscription snapshot is imported. MRR stays unavailable.</p> : null}
      {subscriptions.map((row) => {
        const view = subscriptionView(row.body);
        return (
          <article key={row.snapshotId} className={surface === "tg" ? "rounded-2xl border border-border bg-surface px-3 py-3 text-sm" : "rounded-md border border-border px-3 py-3 text-sm"}>
            <p className="text-xs text-text-dim">
              {row.projectSlug ?? "project"} · {row.status} · as of {row.dataAsOf ?? "unknown"}
            </p>
            {view.state === "missing" ? <p>Subscription metrics are unavailable.</p> : null}
            {view.state === "unsupported" ? (
              <p>
                Unsupported · {view.reason}. MRR is not zero.
              </p>
            ) : null}
            {view.state === "ready" ? (
              <dl className="mt-2 grid gap-1">
                <div>Recurring contracts {view.contracts.value ?? "Unavailable"}{view.contracts.reason ? ` · ${view.contracts.reason}` : ""}</div>
                <div>Customers {view.customers.value ?? "Unavailable"}{view.customers.reason ? ` · ${view.customers.reason}` : ""}</div>
                <div>Paid access {view.paidAccess.value ?? "Unavailable"}{view.paidAccess.reason ? ` · ${view.paidAccess.reason}` : ""}</div>
                <div>
                  MRR <MoneyValue metric={view.mrr} />
                </div>
              </dl>
            ) : null}
            {view.state !== "missing" ? view.warnings.map((warning) => <p key={warning} className="text-xs text-text-dim">{warning}</p>) : null}
          </article>
        );
      })}
      <h3 className="text-sm font-medium">Supported operations</h3>
      {operations.length === 0 ? <p className="text-sm text-text-dim">No operations snapshot is imported.</p> : null}
      {operations.map((row) => {
        const operationsView = operationRows(row.body);
        if (!operationsView) return <p key={row.snapshotId}>Operations snapshot is unreadable.</p>;
        return (
          <article key={row.snapshotId} className="text-sm">
            <p className="text-xs text-text-dim">{row.projectSlug} · {row.status}</p>
            <ul>
              {operationsView.flows.map((flow) => (
                <li key={`${flow.date}-${flow.name}`}>
                  {flow.date} · {flow.name} · {flow.count}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-text-dim">Stocks are not added across days.</p>
            <ul>
              {operationsView.stocks.map((stock) => (
                <li key={`${stock.date}-${stock.name}`}>
                  {stock.date} · {stock.name} · {stock.count}
                </li>
              ))}
            </ul>
            {operationsView.warnings.map((warning) => (
              <p key={warning} className="text-xs text-text-dim">{warning}</p>
            ))}
          </article>
        );
      })}
    </section>
  );
}

function Traffic({ data, surface }: { data: WorkspaceData; surface: "admin" | "tg" }) {
  if ("error" in data.snapshots) return <p className="text-sm text-text-dim">Analytics snapshots are unavailable.</p>;
  const reports = readTrafficReports(data.snapshots.rows);
  const view = trafficPresentation(reports);
  const funnel = funnelDenominators(reports);
  return (
    <section className="flex flex-col gap-4">
      <h2 className={surface === "tg" ? "font-display text-lg font-bold" : "text-lg font-medium"}>Traffic</h2>
      <p className="text-sm text-text-dim">Distinct users stay with their provider, grain, and timezone. Daily rows are not a period total.</p>
      {reports.length === 0 ? <p className="text-sm text-text-dim">No analytics snapshot has been imported. Visitor totals stay unavailable.</p> : null}
      <p className="text-sm">Combined distinct users: Unavailable</p>
      {view.periodHeadlines.map((report) => (
        <article key={`${report.project}-${report.report}-${report.origin}`} className={surface === "tg" ? "rounded-2xl border border-border bg-surface px-3 py-3 text-sm" : "rounded-md border border-border px-3 py-3 text-sm"}>
          <h3 className="font-medium">
            {report.provider} · {report.report} · {report.project}
          </h3>
          <p className="text-xs text-text-dim">
            {report.sourceTimezone ?? "timezone unavailable"} · {report.grain ?? "grain stored on the snapshot"} · {report.status} · {report.availability}
            {report.reason ? ` · ${report.reason}` : ""}
          </p>
          {report.availability !== "available" ? <p>Unavailable</p> : null}
          <ul>
            {report.rows.map((row, index) => (
              <li key={index}>{Object.entries(row).map(([key, value]) => `${key} ${value === null ? "unavailable" : String(value)}`).join(" · ")}</li>
            ))}
          </ul>
          {report.limitations.map((limitation) => (
            <p key={limitation} className="text-xs text-text-dim">{limitation}</p>
          ))}
        </article>
      ))}
      {view.dailyRows.length > 0 ? (
        <div>
          <h3 className="text-sm font-medium">Daily rows</h3>
          <ul className="mt-2 text-sm">
            {view.dailyRows.map((row, index) => (
              <li key={index}>
                {row.provider} · {row.project} · {Object.entries(row.row).map(([key, value]) => `${key} ${value === null ? "unavailable" : String(value)}`).join(" · ")}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {view.dimensionReports.map((report) => (
        <article key={`${report.project}-${report.report}-${report.origin}`} className="text-sm">
          <h3 className="font-medium">{report.provider} dimension rows</h3>
          <p className="text-xs text-text-dim">
            These rows are not a property total{report.completePropertyTotal === false ? " and the page is not a complete property total" : ""}. Query rows are not joined to customers.
          </p>
          <ul>
            {report.rows.map((row, index) => (
              <li key={index}>{Object.entries(row).map(([key, value]) => `${key} ${String(value)}`).join(" · ")}</li>
            ))}
          </ul>
        </article>
      ))}
      <section className="text-sm">
        <h3 className="font-medium">Funnel denominators</h3>
        <p>App {funnel.app ?? "Unavailable"}</p>
        <p>Web {funnel.web ?? "Unavailable"}</p>
        <p>Unknown attribution {funnel.unknown ?? "not present in the imported rows"}</p>
      </section>
    </section>
  );
}

function Accounts({ data, query, base, surface }: { data: WorkspaceData; query: WorkspaceQuery; base: "/admin" | "/tg"; surface: "admin" | "tg" }) {
  const primary = primaryReport(data);
  return (
    <section className="flex flex-col gap-3">
      <h2 className={surface === "tg" ? "font-display text-lg font-bold" : "text-lg font-medium"}>Accounts and payouts</h2>
      {primary.error ? <p className="text-sm text-error">Report {primary.error.replaceAll("_", " ")}.</p> : null}
      {primary.report ? <ReportBlocks report={primary.report} query={query} base={base} verifiedCash={verifiedFor(data, query.basis)} surface={surface} /> : null}
    </section>
  );
}

function Reports({ data, query, base, surface }: { data: WorkspaceData; query: WorkspaceQuery; base: "/admin" | "/tg"; surface: "admin" | "tg" }) {
  const primary = primaryReport(data);
  return (
    <section className="flex flex-col gap-3">
      <h2 className={surface === "tg" ? "font-display text-lg font-bold" : "text-lg font-medium"}>Reports</h2>
      <p className="text-sm text-text-dim">
        {query.grain} · {query.basis} · {query.from} to {query.to} · coverage {primary.report?.coverage ?? "unavailable"}
      </p>
      {primary.error ? <p className="text-sm text-error">Report {primary.error.replaceAll("_", " ")}.</p> : null}
      {primary.report ? <ReportBlocks report={primary.report} query={query} base={base} verifiedCash={verifiedFor(data, query.basis)} surface={surface} /> : <LegacyView legacy={null} surface={surface} />}
      <a className={surface === "tg" ? "flex min-h-11 w-fit items-center rounded-xl bg-primary px-4 text-sm font-semibold text-white" : "min-h-11 w-fit rounded-md border border-border px-3 py-2 text-sm"} href={csvHref(query)}>
        Download CSV
      </a>
    </section>
  );
}

function Integrations({ data, surface }: { data: WorkspaceData; surface: "admin" | "tg" }) {
  return (
    <section className="flex flex-col gap-4 text-sm">
      <h2 className={surface === "tg" ? "font-display text-lg font-bold" : "text-lg font-medium"}>Integrations</h2>
      {data.connections.length === 0 ? <p className="text-text-dim">No source connection is registered.</p> : null}
      <ul className="flex flex-col gap-2">
        {data.connections.map((connection) => {
          const health = "error" in data.health ? null : data.health.rows.find((row) => row.connectionId === connection.id);
          return (
            <li key={connection.id} className={surface === "tg" ? "rounded-2xl border border-border bg-surface px-3 py-3" : "rounded-md border border-border px-3 py-2"}>
              <p>{connection.projectSlug ?? "project"} · {connection.environment}</p>
              <p className="break-all text-xs text-text-dim">{connection.baseUrl}</p>
              <p className="text-xs text-text-dim">Secret reference {connection.secretReference}</p>
              <p className="text-xs text-text-dim">Health {health?.status ?? ("error" in data.health ? "unavailable" : "unconfigured")}</p>
            </li>
          );
        })}
      </ul>
      {"error" in data.runs ? <p className="text-text-dim">Sync runs are unavailable.</p> : null}
      {"rows" in data.runs && data.runs.rows.length === 0 ? <p className="text-text-dim">No sync runs yet.</p> : null}
      {"rows" in data.runs ? (
        <ul>
          {data.runs.rows.map((run, index) => (
            <li key={`${run.endpoint}-${index}`}>
              {run.endpoint} · {run.status}
              {run.errorCode ? ` · ${run.errorCode}` : ""}
            </li>
          ))}
        </ul>
      ) : null}
      {"error" in data.quarantine ? <p className="text-text-dim">Quarantine is unavailable.</p> : null}
      {"rows" in data.quarantine ? (
        <ul>
          {data.quarantine.rows.map((row, index) => (
            <li key={`${row.endpoint}-${index}`}>
              {row.endpoint} · {row.reason}
            </li>
          ))}
        </ul>
      ) : null}
      {"error" in data.gates ? <p className="text-text-dim">Dataset gates are unavailable.</p> : null}
      {"rows" in data.gates ? (
        <ul>
          {data.gates.rows.map((gate) => (
            <li key={`${gate.projectSlug}-${gate.dataset}-${gate.basis}`}>
              {gate.projectSlug} · {gate.dataset} · {gate.basis} · {gate.state}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function MoreLinks({ base, query, t }: { base: "/admin" | "/tg"; query: WorkspaceQuery; t: BosTranslate }) {
  const links = [
    ["projects", t("nav.groups.projects")],
    ["traffic", t("tg.traffic")],
    ["timeline", t("tg.timeline")],
    ["records", t("tg.businessRecords")],
    ["integrations", t("tg.integrations")],
    ["settings", t("chrome.settings")],
  ] as const;
  return (
    <nav className={`${TG_CARD} divide-y divide-border p-1`} aria-label={t("tg.moreAria")}>
      {links.map(([section, label]) => (
        <a key={section} className={TG_ROW} href={workspaceHref(base, query, { section, metric: null })}>
          <span className="flex-1">{label}</span>
          <span aria-hidden className="text-text-dim">›</span>
        </a>
      ))}
    </nav>
  );
}
