import { hasProjectLogo, ProjectLogo } from "@/components/project-logo";
import { cookies } from "next/headers";
import { MobileTabBar, NewEntryButton, ProjectSwitcher } from "@/components/business-os/admin/chrome";
import { CommandPalette, PaletteTrigger } from "@/components/business-os/admin/command-palette";
import { QuickAddSheet } from "@/components/business-os/admin/tasks/quick-add-sheet";
import { COMPANY_PANEL_COOKIE, CompanyPanel, CompanyPanelButton, CompanyPanelProvider } from "@/components/business-os/admin/company-panel";
import { navItem, navItemCopy, sectionHref } from "@/components/business-os/admin/nav";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { AdminSection } from "@/components/business-os/admin/sections";
import { AdminSidebar } from "@/components/business-os/admin/sidebar";
import { SIDEBAR_COOKIE, parseSidebarPrefs } from "@/components/business-os/admin/sidebar-prefs";
import { PeriodControl } from "@/components/business-os/ui/date-picker";
import { CloseIcon, FilterIcon } from "@/components/business-os/ui/icons";
import { StepUpProvider } from "@/components/business-os/step-up";
import { SheetButton, ToastProvider } from "@/components/business-os/ui/overlay";
import { Button, ButtonLink, Field, Select } from "@/components/business-os/ui/primitives";
import type { IdentityProfile } from "@/lib/business-os/auth/authorize";
import { attentionFor, sourcesNeedAttention } from "@/lib/business-os/workspace/derive";
import { BASES, workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { basisHint, basisLabel, humanize, metricLabel } from "@/lib/business-os/workspace/format";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";

const BASE = "/admin" as const;

export async function AdminWorkspace({
  query,
  data,
  profile,
  brokerEnabled,
  telegramConfigured,
}: {
  query: WorkspaceQuery;
  data: WorkspaceData;
  profile: IdentityProfile;
  brokerEnabled: boolean;
  telegramConfigured: boolean;
}) {
  const { dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  const item = navItem(query.section, query.project);
  const copy = navItemCopy(item, t);
  const canWrite = profile.role !== "read_only";
  const categories = "error" in data.categories ? null : data.categories.rows;
  const sourcesAlert = sourcesNeedAttention(data);
  const attentionCount = attentionFor(data).length;
  let sidebarPrefs = parseSidebarPrefs(undefined);
  let companyDocked = false;
  try {
    const jar = await cookies();
    sidebarPrefs = parseSidebarPrefs(jar.get(SIDEBAR_COOKIE)?.value);
    companyDocked = jar.get(COMPANY_PANEL_COOKIE)?.value === "1";
  } catch {
    /* static tests and other non-request renders */
  }

  const companyLink = (section: string) => sectionHref(BASE, query, section);

  return (
    <div className="bos admin-shell bos-app">
      <ToastProvider>
        <StepUpProvider>
          <CompanyPanelProvider initialDocked={companyDocked}>
            <AdminSidebar
              canWrite={canWrite}
              query={query}
              initialPrefs={sidebarPrefs}
              attentionCount={attentionCount}
              sourcesAlert={sourcesAlert}
              serversAlert={data.serversAlert ?? false}
              supportUnread={data.support?.unread ?? 0}
              account={{ name: humanize(profile.organizationSlug) || t("chrome.account"), role: t(`auth.roles.${profile.role}`) }}
            />

            <div className="bos-main">
              <main className="bos-content" data-section={query.section}>
                <div className="bos-page-head">
                  <div className="bos-page-identity">
                    {item.project && hasProjectLogo(item.project) ? (
                      <span className="bos-project-mark" aria-hidden><ProjectLogo project={item.project} alt="" size={30} /></span>
                    ) : null}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h1 className="bos-title">{copy.label}</h1>
                        {canWrite ? null : (
                          <span className="bos-pill" data-tone="muted" data-outline="">
                            {t("chrome.viewOnly")}
                          </span>
                        )}
                      </div>
                      <p className="bos-caption bos-page-head__intro mt-1">{copy.description}</p>
                    </div>
                  </div>
                  <div className="bos-page-head__tools">
                    {query.section === "home" && canWrite ? <NewEntryButton projects={data.projects} categories={categories} project={query.project} fly /> : null}
                    <CompanyPanelButton />
                    <span className="bos-page-head__search">
                      <PaletteTrigger compact />
                    </span>
                  </div>
                  {item.periodic === "period" ? (
                    <div className="bos-page-head__row">
                      <PeriodControl base={BASE} query={query} />
                    </div>
                  ) : item.periodic ? (
                    <FilterRow query={query} data={data} scopeOnly={item.periodic === "scope"} t={t} />
                  ) : null}
                </div>
                <AdminSection
                  query={query}
                  data={data}
                  profile={profile}
                  canWrite={canWrite}
                  brokerEnabled={brokerEnabled}
                  telegramConfigured={telegramConfigured}
                />
              </main>
            </div>

            <CompanyPanel checklist={data.checklist} links={{ records: companyLink("records"), documents: companyLink("documents") }} />
            {canWrite ? <QuickAddSheet projects={data.projects} me={profile.userId} /> : null}
            <CommandPalette query={query} projects={data.projects} categories={categories} canWrite={canWrite} isOwner={profile.role === "owner"} />
            <MobileTabBar query={query} projects={data.projects} categories={categories} canWrite={canWrite} sourcesAlert={sourcesAlert || (data.serversAlert ?? false)} />
          </CompanyPanelProvider>
        </StepUpProvider>
      </ToastProvider>
    </div>
  );
}

function distinct(values: (string | null | undefined)[], current: string | null): string[] {
  const set = new Set(values.filter((value): value is string => Boolean(value)));
  if (current) set.add(current);
  return [...set].sort();
}

/** Period, basis, project and the secondary filters, all carried in the URL. */
function FilterRow({ query, data, scopeOnly, t }: { query: WorkspaceQuery; data: WorkspaceData; scopeOnly: boolean; t: BosTranslate }) {
  const observations = "error" in data.observations ? [] : data.observations.rows;
  const expenses = "error" in data.expenses ? [] : data.expenses.rows;
  const currencies = distinct([...observations.map((row) => row.currency), ...expenses.map((row) => row.currency)], query.currency);
  const sources = distinct(observations.map((row) => row.source), query.source);
  const statuses = distinct([...observations.map((row) => row.status), ...expenses.map((row) => row.status)], query.status);
  const bases = query.section === "reports" || query.basis === "sms_legacy" ? BASES : BASES.filter((basis) => basis !== "sms_legacy");
  const project = data.projects.find((item) => item.slug === query.project);

  const chips: [string, string][] = [];
  if (query.project) chips.push([t("chrome.chipProject", { name: project?.name ?? query.project }), workspaceHref(BASE, query, { project: null })]);
  if (query.currency) chips.push([t("chrome.chipCurrency", { code: query.currency }), workspaceHref(BASE, query, { currency: null })]);
  if (query.source) chips.push([t("chrome.chipSource", { name: humanize(query.source) }), workspaceHref(BASE, query, { source: null })]);
  if (query.status) chips.push([t("chrome.chipStatus", { name: humanize(query.status) }), workspaceHref(BASE, query, { status: null })]);
  if (query.metric) chips.push([t("chrome.chipDrill", { name: metricLabel(query.metric, t) }), workspaceHref(BASE, query, { metric: null })]);
  const secondary = [query.currency, query.source, query.status].filter(Boolean).length;

  return (
    <div className="flex flex-col gap-3">
      <div className="bos-page-head__row">
        {scopeOnly ? null : <PeriodControl base={BASE} query={query} />}
        <ProjectSwitcher base={BASE} query={query} projects={data.projects} />
        <div className="bos-seg" role="group" aria-label={t("chrome.countSalesWhen")} hidden={scopeOnly}>
          {bases.map((basis) => (
            <a
              key={basis}
              className="bos-seg__item"
              href={workspaceHref(BASE, query, { basis, metric: null })}
              aria-current={query.basis === basis ? "true" : undefined}
              title={basisHint(basis, t)}
            >
              {basisLabel(basis, t)}
            </a>
          ))}
        </div>
        <SheetButton
          title={t("chrome.filters")}
          variant="ghost"
          label={
            <>
              <FilterIcon size={16} />
              {t("chrome.filters")}
              {secondary > 0 ? <span className="bos-count !bg-[var(--bos-accent)]">{secondary}</span> : null}
            </>
          }
        >
          <form action={BASE} className="bos-form">
            <input type="hidden" name="section" value={query.section} />
            <input type="hidden" name="grain" value={query.grain} />
            <input type="hidden" name="basis" value={query.basis} />
            <input type="hidden" name="anchor" value={query.anchor} />
            {query.grain === "custom" ? (
              <>
                <input type="hidden" name="from" value={query.from} />
                <input type="hidden" name="to" value={query.to} />
              </>
            ) : null}
            {query.project ? <input type="hidden" name="project" value={query.project} /> : null}
            <Field label={t("chrome.currency")} htmlFor="filter-currency" hint={t("chrome.filterCurrencyHint")}>
              <Select id="filter-currency" name="currency" defaultValue={query.currency ?? ""}>
                <option value="">{t("chrome.anyCurrency")}</option>
                {currencies.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("chrome.source")} htmlFor="filter-source" hint={t("chrome.filterSourceHint")}>
              <Select id="filter-source" name="source" defaultValue={query.source ?? ""}>
                <option value="">{t("chrome.anySource")}</option>
                {sources.map((value) => (
                  <option key={value} value={value}>
                    {humanize(value)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("chrome.status")} htmlFor="filter-status">
              <Select id="filter-status" name="status" defaultValue={query.status ?? ""}>
                <option value="">{t("chrome.anyStatus")}</option>
                {statuses.map((value) => (
                  <option key={value} value={value}>
                    {humanize(value)}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex justify-end gap-2 border-t border-[var(--color-border)] pt-4">
              <ButtonLink href={workspaceHref(BASE, query, { currency: null, source: null, status: null })}>{t("chrome.clearFilters")}</ButtonLink>
              <Button type="submit" variant="primary">
                {t("chrome.applyFilters")}
              </Button>
            </div>
          </form>
        </SheetButton>
      </div>
      {chips.length > 0 ? (
        <div className="bos-chips" aria-label={t("chrome.activeFilters")}>
          {chips.map(([label, remove]) => (
            <a key={label} className="bos-chip" href={remove} aria-label={t("chrome.removeFilter", { label })}>
              {label}
              <CloseIcon size={14} />
            </a>
          ))}
          {chips.length > 1 ? (
            <a className="bos-caption bos-link" href={workspaceHref(BASE, query, { project: null, currency: null, source: null, status: null, metric: null })}>
              {t("chrome.clearAll")}
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
