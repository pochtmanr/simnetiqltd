import { KpiCard } from "@/components/business-os/admin/parts";
import { AccountList } from "@/components/business-os/admin/sections/account-list";
import { WebSyncButton } from "@/components/business-os/admin/sections/web-sync-button";
import { ChevronDownIcon, UserIcon } from "@/components/business-os/ui/icons";
import { Card, CardHead, KeyValues, Notice, Section, StatusPill } from "@/components/business-os/ui/primitives";
import { loadAccountRows } from "@/lib/business-os/accounts/load";
import { splitText } from "@/lib/business-os/accounts/summary";
import { ACCOUNT_ENDPOINTS, type AccountSource, type AccountSummary } from "@/lib/business-os/accounts/types";
import type { BosLocale } from "@/lib/business-os/i18n";
import type { BosTranslate } from "@/lib/business-os/t";
import { digitSeparator, formatDateTime, groupDigits, relativeTime } from "@/lib/business-os/workspace/format";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";

const SYNC_ENDPOINT = "/api/business-os/providers/accounts/sync";

/** Sign-ups per day for the last 30 UTC days, zero where the product reported none. */
function signupSpark(summary: AccountSummary, now = new Date()): number[] {
  const byDate = new Map(summary.signupsDaily.map((row) => [row.date, row.count]));
  return Array.from({ length: 30 }, (_, index) => {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 29 + index));
    return byDate.get(day.toISOString().slice(0, 10)) ?? 0;
  });
}

function errorText(code: string, t: BosTranslate): string {
  const path = `sections.accounts.error.${code}`;
  const translated = t(path);
  return translated === path ? t("sections.accounts.error.source_unavailable") : translated;
}

function registrationText(source: AccountSource, t: BosTranslate): string {
  const registration = source.registration;
  if (!registration) return "—";
  const methods = Object.entries(registration.methods)
    .filter(([, list]) => list.length > 0)
    .map(([surface, list]) => `${surface}: ${list.join(", ")}`)
    .join(" · ");
  return methods ? `${t(registration.open ? "sections.accounts.open" : "sections.accounts.closed")} · ${methods}` : t(registration.open ? "sections.accounts.open" : "sections.accounts.closed");
}

function Facts({ source, t, locale }: { source: AccountSource; t: BosTranslate; locale: BosLocale }) {
  const summary = source.summary;
  return (
    <KeyValues
      rows={[
        [t("sections.accounts.registration"), registrationText(source, t)],
        ...(summary
          ? ([
              [t("sections.accounts.byProvider"), splitText(summary.byProvider) || "—"],
              [t("sections.accounts.byPlan"), splitText(summary.byPlan) || "—"],
              [t("sections.accounts.lastSignup"), formatDateTime(summary.lastSignupAt, "—", locale)],
            ] as [string, string][])
          : []),
        [t("sections.accounts.lastSync"), source.lastOkAt ? relativeTime(source.lastOkAt, undefined, t) : t("sections.web.notYet")],
      ]}
    />
  );
}

/** A product page's Accounts block: headline counts, what registration offers, and the searchable list. Renders nothing for a product that reports no accounts. */
export async function ProjectAccounts({ data, project, t, locale, isOwner = false }: { data: WorkspaceData; project: string; t: BosTranslate; locale: BosLocale; isOwner?: boolean }) {
  const source = data.accounts?.find((item) => item.projectSlug === project) ?? null;
  if (!source) {
    return project in ACCOUNT_ENDPOINTS ? <Notice>{t("sections.accounts.pending")}</Notice> : null;
  }
  const summary = source.summary;
  const rows = summary ? await loadAccountRows(project) : [];
  const number = (value: number) => groupDigits(String(value), digitSeparator(t));
  return (
    <>
      {summary ? (
        <div className="bos-kpis bos-proj-kpis">
          <KpiCard label={t("sections.accounts.registered")} icon={<UserIcon />} value={number(summary.registered)} caption={t("sections.accounts.payingCaption", { n: number(summary.paying) })} t={t} />
          <KpiCard label={t("sections.accounts.new30")} icon={<UserIcon />} value={number(summary.new30d)} caption={t("sections.accounts.new7Caption", { n: number(summary.new7d) })} spark={signupSpark(summary)} t={t} />
          <KpiCard label={t("sections.accounts.active30")} icon={<UserIcon />} value={number(summary.active30d)} caption={t("sections.accounts.active7Caption", { n: number(summary.active7d) })} t={t} />
        </div>
      ) : null}
      <Card>
        <CardHead
          title={
            <span className="flex items-center gap-2">
              <UserIcon size={16} />
              {t("sections.accounts.title")}
            </span>
          }
          meta={source.registration ? <StatusPill tone={source.registration.open ? "ok" : "warn"} label={t(source.registration.open ? "sections.accounts.open" : "sections.accounts.closed")} t={t} /> : null}
        />
        <div className="flex flex-col gap-4 p-4 md:p-5">
          {source.lastError ? <Notice tone="bad">{errorText(source.lastError, t)}</Notice> : null}
          <Facts source={source} t={t} locale={locale} />
          {"error" in rows ? (
            <Notice>{t("sections.accounts.listUnavailable")}</Notice>
          ) : rows.length > 0 ? (
            <details className="bos-acc">
              <summary className="bos-acc__head">
                <span className="bos-h3">{t("sections.accounts.listTitle")}</span>
                <span className="bos-chip__count">{number(rows.length)}</span>
                <ChevronDownIcon size={16} className="bos-acc__chev" />
              </summary>
              <div className="pt-3">
                <AccountList project={project} rows={rows} isOwner={isOwner} />
              </div>
            </details>
          ) : null}
        </div>
      </Card>
    </>
  );
}

/** Sources › Product accounts: one card per product that reports its accounts, with freshness and what went wrong. */
export function AccountSources({ data, canSync, t, locale }: { data: WorkspaceData; canSync: boolean; t: BosTranslate; locale: BosLocale }) {
  if (!data.accounts) return null;
  const slugs = [...new Set([...Object.keys(ACCOUNT_ENDPOINTS), ...data.accounts.map((item) => item.projectSlug)])].sort();
  if (slugs.length === 0) return null;
  const title = (
    <span className="flex items-center gap-2">
      <UserIcon size={18} />
      {t("sections.accounts.sourcesTitle")}
    </span>
  );
  return (
    <Section
      title={title}
      description={t("sections.accounts.sourcesDesc")}
      actions={canSync ? <WebSyncButton endpoint={SYNC_ENDPOINT} failed={t("sections.accounts.syncFailed")} unconfigured={t("sections.accounts.unconfigured")} /> : null}
    >
      <div className="bos-grid-3">
        {slugs.map((slug) => {
          const source = data.accounts?.find((item) => item.projectSlug === slug) ?? null;
          const name = data.projects.find((project) => project.slug === slug)?.name ?? slug;
          const endpoint = ACCOUNT_ENDPOINTS[slug];
          return (
            <Card key={slug} as="article">
              <CardHead title={name} meta={endpoint ? new URL(endpoint.url).host : null} />
              <div className="flex flex-col gap-4 p-4 md:p-5">
                {source?.lastError ? <Notice tone="bad">{errorText(source.lastError, t)}</Notice> : null}
                {source ? (
                  <>
                    {source.summary ? (
                      <p className="text-sm">
                        {t("sections.accounts.sourceLine", { registered: groupDigits(String(source.summary.registered), digitSeparator(t)), new30: groupDigits(String(source.summary.new30d), digitSeparator(t)) })}
                      </p>
                    ) : null}
                    <Facts source={source} t={t} locale={locale} />
                  </>
                ) : (
                  <p className="bos-caption">{t("sections.accounts.setup", { env: endpoint?.tokenEnv ?? "" })}</p>
                )}
              </div>
            </Card>
          );
        })}
      </div>
    </Section>
  );
}
