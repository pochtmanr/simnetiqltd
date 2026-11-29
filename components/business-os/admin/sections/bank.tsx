import { BankRules, BankTransactionsTable, RevolutConnect } from "@/components/business-os/admin/bank-client";
import { Amount, KpiCard } from "@/components/business-os/admin/parts";
import { SeriesChart } from "@/components/business-os/ui/charts";
import { CashIcon } from "@/components/business-os/ui/icons";
import { Card, CardHead, EmptyState, Notice, Section, StatusPill } from "@/components/business-os/ui/primitives";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { BANK_TRANSACTION_LIMIT, type BankData } from "@/lib/business-os/bank/load";
import { cashflow, dailyFlow, type CurrencyFlow } from "@/lib/business-os/bank/summary";
import type { BosLocale } from "@/lib/business-os/i18n";
import type { WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { formatDateTime, formatShortDate, groupDigits, humanize, periodLabel } from "@/lib/business-os/workspace/format";
import type { MoneyMetric } from "@/lib/business-os/workspace/present";

/** A bank figure is an actual amount straight from the bank. */
const actual = (amount: string, currency: string): MoneyMetric => ({ amount, currency, quality: "actual", reason: null, coverage: null });

const CALLBACK_CODES = new Set([
  "connected",
  "declined",
  "state_mismatch",
  "owner_required",
  "exchange_failed",
  "save_failed",
  "revolut_unconfigured",
  "token_key_missing",
]);

function callbackNotice(code: string | null, t: BosTranslate) {
  if (!code) return null;
  if (CALLBACK_CODES.has(code)) return { tone: code === "connected" ? ("ok" as const) : code === "declined" ? ("warn" as const) : ("bad" as const), text: t(`sections.bank.callback.${code}`) };
  if (code.startsWith("connected_"))
    return {
      tone: "warn" as const,
      text: t("sections.bank.callback.connected_partial", { detail: humanize(code.slice("connected_".length)).toLowerCase() }),
    };
  return { tone: "bad" as const, text: t("sections.bank.callback.failedGeneric", { detail: humanize(code).toLowerCase() }) };
}

function runLine(data: BankData, t: BosTranslate, locale: BosLocale): string {
  if (!data.lastRun) return t("sections.bank.notPulled");
  const when = formatDateTime(data.lastRun.finishedAt, "—", locale);
  return data.lastRun.outcome === "committed"
    ? t("sections.bank.lastPullRows", { when, n: groupDigits(String(data.lastRun.rows)) })
    : t("sections.bank.lastPullOutcome", { when, outcome: humanize(data.lastRun.outcome) });
}

export async function Bank({ query, data, canWrite, isOwner, notice }: { query: WorkspaceQuery; data: BankData | { error: string } | undefined; canWrite: boolean; isOwner: boolean; notice: string | null }) {
  const { locale, dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  if (!data || "error" in data)
    return (
      <Notice tone="bad">
        {t("sections.bank.dataUnavailable")}
        {data && "error" in data ? ` (${humanize(data.error).toLowerCase()})` : ""}.
      </Notice>
    );
  const flows = cashflow(data.transactions);
  const shown = callbackNotice(notice, t);
  const connected = data.connectedAt !== null;
  const needsReconnect = connected && data.lastRun?.outcome === "reconnect_required";

  return (
    <div className="flex flex-col gap-8">
      {shown ? <Notice tone={shown.tone}>{shown.text}</Notice> : null}

      <Card>
        <CardHead
          title={
            <span className="flex items-center gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- tiny static brand mark */}
              <img src="/logos/brands/revolut.svg" alt="" width={18} height={18} className="bos-hub-provider-logo bos-hub-brand--dark" />
              {t("sections.bank.revolutBusiness")}
              {needsReconnect ? (
                <StatusPill tone="bad" label={t("sections.bank.reconnectNeeded")} compact />
              ) : connected ? (
                <StatusPill tone="ok" label={t("sections.bank.connected")} compact />
              ) : (
                <StatusPill tone="muted" label={t("sections.bank.notConnected")} compact />
              )}
            </span>
          }
          meta={
            connected
              ? t("sections.bank.connectedMeta", { when: formatDateTime(data.connectedAt, "—", locale), runLine: runLine(data, t, locale) })
              : t("sections.bank.notConnectedMeta")
          }
          actions={isOwner && data.configured ? <RevolutConnect connected={connected && !needsReconnect} label={needsReconnect ? t("sections.bank.reconnect") : t("sections.bank.connect")} /> : null}
        />
        {!data.configured ? (
          <div className="p-4 md:p-5">
            <Notice tone="warn">{t("sections.bank.notConfigured")}</Notice>
          </div>
        ) : !isOwner && !connected ? (
          <div className="p-4 md:p-5">
            <p className="bos-caption">{t("sections.bank.ownerConnects")}</p>
          </div>
        ) : null}
      </Card>

      {data.accounts.length > 0 ? (
        <Section
          title={t("sections.bank.balancesTitle")}
          description={t("sections.bank.balancesDesc", { when: formatDateTime(data.accounts[0].asOf, "—", locale) })}
        >
          <div className="bos-kpis">
            {data.accounts
              .filter((account) => account.state === "active" || Number(account.balance) !== 0)
              .map((account) => (
                <KpiCard
                  key={account.id}
                  label={t("sections.bank.accountLabel", { name: account.name ?? t("sections.bank.accountFallback"), currency: account.currency })}
                  icon={<CashIcon size={16} />}
                  metric={actual(account.balance, account.currency)}
                  t={t}
                />
              ))}
          </div>
        </Section>
      ) : null}

      {connected || data.transactions.length > 0 ? (
        <>
          {flows.length === 0 ? null : (
            <Section
              title={t("sections.bank.cashFlowTitle", { period: periodLabel(query, locale) })}
              description={t("sections.bank.cashFlowDesc")}
            >
              <div className="flex flex-col gap-6">
                {flows.map((flow) => (
                  <CurrencyFlowCard key={flow.currency} flow={flow} daily={dailyFlow(data.transactions, flow.currency)} t={t} locale={locale} />
                ))}
              </div>
            </Section>
          )}
          <Section
            title={t("sections.bank.transactionsTitle")}
            description={`${t("sections.bank.transactionsDesc", { period: periodLabel(query, locale), count: groupDigits(String(data.transactions.length)) })}${data.truncated ? ` · ${t("sections.bank.truncated", { limit: groupDigits(String(BANK_TRANSACTION_LIMIT)) })}` : ""}`}
          >
            <Card className="overflow-hidden p-3 md:p-4">
              <BankTransactionsTable rows={data.transactions} accounts={data.accounts} canWrite={canWrite} />
            </Card>
          </Section>
          <Section title={t("sections.bank.rulesTitle")} description={t("sections.bank.rulesDesc")}>
            <Card className="bos-bank-rules">
              <BankRules rules={data.rules} canWrite={canWrite} />
            </Card>
          </Section>
        </>
      ) : (
        <Card>
          <EmptyState icon={<CashIcon />} title={t("sections.bank.noDataTitle")}>
            {t("sections.bank.noDataBody")}
          </EmptyState>
        </Card>
      )}
    </div>
  );
}

function CurrencyFlowCard({
  flow,
  daily,
  t,
  locale,
}: {
  flow: CurrencyFlow;
  daily: { day: string; moneyIn: number; moneyOut: number }[];
  t: BosTranslate;
  locale: BosLocale;
}) {
  return (
    <Card>
      <CardHead
        title={flow.currency}
        meta={flow.uncategorised > 0 ? t("sections.bank.uncategorisedCount", { n: flow.uncategorised }) : t("sections.bank.allCategorised")}
      />
      <div className="bos-kpis p-4 md:p-5" data-flat="">
        <KpiCard label={t("sections.bank.moneyIn")} metric={actual(flow.moneyIn, flow.currency)} t={t} />
        <KpiCard label={t("sections.bank.moneyOut")} metric={actual(flow.moneyOut, flow.currency)} t={t} />
        <KpiCard label={t("sections.bank.net")} metric={actual(flow.net, flow.currency)} t={t} />
        <KpiCard label={t("sections.bank.bankFees")} metric={actual(flow.fees, flow.currency)} t={t} />
      </div>
      {daily.length > 1 ? (
        <div className="px-4 pb-4 md:px-5">
          <SeriesChart
            kind="bar"
            currency={flow.currency}
            height={200}
            data={daily.map((row) => ({ label: formatShortDate(`${row.day}T12:00:00Z`, locale), in: row.moneyIn, out: row.moneyOut }))}
            series={[
              { key: "in", label: t("sections.bank.moneyIn"), color: 0 },
              { key: "out", label: t("sections.bank.moneyOut"), color: 1 },
            ]}
          />
        </div>
      ) : null}
      <div className="bos-grid-2 border-t border-[var(--color-border)]" data-even="">
        <CategoryList title={t("sections.bank.inByCategory")} rows={flow.inflows} currency={flow.currency} t={t} />
        <CategoryList title={t("sections.bank.outByCategory")} rows={flow.outflows} currency={flow.currency} t={t} />
      </div>
    </Card>
  );
}

function CategoryList({ title, rows, currency, t }: { title: string; rows: CurrencyFlow["inflows"]; currency: string; t: BosTranslate }) {
  return (
    <div className="bos-flow-cat flex flex-col gap-2 p-4 md:p-5">
      <p className="bos-label">{title}</p>
      {rows.length === 0 ? (
        <p className="bos-caption">{t("sections.bank.noneInPeriod")}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {rows.map((row) => (
            <li key={row.category ?? "none"} className="flex items-baseline justify-between gap-3 text-sm">
              <span className={row.category ? "truncate" : "truncate text-[var(--color-text-dim)]"}>
                {row.label} <span className="bos-caption">· {row.count}</span>
              </span>
              <Amount amount={row.total} currency={currency} t={t} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
