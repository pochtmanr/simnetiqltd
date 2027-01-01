import { KpiCard } from "@/components/business-os/admin/parts";
import { ChartIcon, ChatIcon, ExpenseIcon } from "@/components/business-os/ui/icons";
import { Card, CardHead, KeyValues, Notice } from "@/components/business-os/ui/primitives";
import { ACCOUNT_ENDPOINTS } from "@/lib/business-os/accounts/types";
import type { BosTranslate } from "@/lib/business-os/t";
import { loadUsageSources } from "@/lib/business-os/usage/load";
import { usageSpark, usageWindows } from "@/lib/business-os/usage/types";
import { digitSeparator, formatMoney, groupDigits, relativeTime } from "@/lib/business-os/workspace/format";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";

function errorText(code: string, t: BosTranslate): string {
  const path = `sections.accounts.error.${code}`;
  const translated = t(path);
  return translated === path ? t("sections.accounts.error.source_unavailable") : translated;
}

const percent = (value: number | null) => (value === null ? "—" : `${Math.round(value * 100)}%`);

/**
 * A product page's Usage block: Ask volume and AI cost (per paying account when there are any),
 * practice engagement and saves over the last 30 days, and the most practised topics and saved items.
 * Renders nothing for a product that reports no usage.
 */
export async function ProjectUsage({ data, project, t }: { data: WorkspaceData; project: string; t: BosTranslate }) {
  if (!(project in ACCOUNT_ENDPOINTS)) return null;
  const sources = await loadUsageSources(project);
  if ("error" in sources) return <Notice tone="warn">{t("sections.accounts.error.source_unavailable")}</Notice>;
  const source = sources[0];
  if (!source) return <Notice>{t("sections.usage.pending")}</Notice>;

  const today = new Date().toISOString().slice(0, 10);
  const { current, previous } = usageWindows(source, today);
  const paying = data.accounts?.find((item) => item.projectSlug === project)?.summary?.paying ?? 0;
  const number = (value: number) => groupDigits(String(Math.round(value)), digitSeparator(t));
  const usd = (value: number) => formatMoney(value.toFixed(2), "USD", t);

  return (
    <>
      <div className="bos-kpis bos-proj-kpis">
        <KpiCard
          label={t("sections.usage.askMessages")}
          icon={<ChatIcon />}
          value={number(current.askMessages)}
          caption={t("sections.usage.before", { n: number(previous.askMessages) })}
          spark={usageSpark(source, "ask_messages", today)}
          t={t}
        />
        <KpiCard
          label={t("sections.usage.aiCost")}
          icon={<ExpenseIcon />}
          value={usd(current.askCostUsd)}
          caption={paying > 0 ? t("sections.usage.perPaying", { amount: usd(current.askCostUsd / paying), n: number(paying) }) : t("sections.usage.noPaying")}
          spark={usageSpark(source, "ask_cost_usd", today)}
          t={t}
        />
        <KpiCard
          label={t("sections.usage.attempts")}
          icon={<ChartIcon />}
          value={number(current.attempts)}
          caption={t("sections.usage.correct", { rate: percent(current.attemptsCorrectRate) })}
          spark={usageSpark(source, "attempts", today)}
          t={t}
        />
      </div>
      <Card>
        <CardHead
          title={
            <span className="flex items-center gap-2">
              <ChartIcon size={16} />
              {t("sections.usage.title")}
            </span>
          }
          meta={<span className="bos-caption">{t("sections.usage.window")}</span>}
        />
        <div className="flex flex-col gap-4 p-4 md:p-5">
          {source.lastError ? <Notice tone="bad">{errorText(source.lastError, t)}</Notice> : null}
          <KeyValues
            rows={[
              [t("sections.usage.costBefore"), usd(previous.askCostUsd)],
              [t("sections.usage.tokens"), number(current.askTokens)],
              [t("sections.usage.conversations"), number(current.askNewConversations)],
              [t("sections.usage.peakAskers"), number(current.askUsersPeak)],
              [t("sections.usage.diagnoses"), t("sections.usage.diagnosesValue", { n: number(current.diagnoses), rate: percent(current.diagnosisCacheHitRate) })],
              [t("sections.usage.saves"), number(current.saves)],
              [t("sections.accounts.lastSync"), source.lastOkAt ? relativeTime(source.lastOkAt, undefined, t) : t("sections.web.notYet")],
            ]}
          />
          {source.top && (source.top.topics.length > 0 || source.top.saved.length > 0) ? (
            <div className="bos-grid-2">
              <TopTable
                title={t("sections.usage.topTopics")}
                head={[t("sections.usage.colTopic"), t("sections.usage.colAttempts")]}
                rows={source.top.topics.slice(0, 10).map((row) => [row.topic, number(row.attempts)])}
                empty={t("sections.usage.none")}
              />
              <TopTable
                title={t("sections.usage.topSaved")}
                head={[t("sections.usage.colItem"), t("sections.usage.colSaves")]}
                rows={source.top.saved.slice(0, 10).map((row) => [`${row.item} · ${row.kind}`, number(row.saves)])}
                empty={t("sections.usage.none")}
              />
            </div>
          ) : null}
        </div>
      </Card>
    </>
  );
}

function TopTable({ title, head, rows, empty }: { title: string; head: [string, string]; rows: [string, string][]; empty: string }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="bos-label">{title}</p>
      {rows.length === 0 ? (
        <p className="bos-caption">{empty}</p>
      ) : (
        <div className="bos-table-wrap">
          <table className="bos-table" aria-label={title}>
            <thead>
              <tr>
                <th>{head[0]}</th>
                <th data-align="end">{head[1]}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, value]) => (
                <tr key={label}>
                  <td className="break-all">{label}</td>
                  <td data-align="end" className="bos-num">
                    {value}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
