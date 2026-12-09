import type { ReactNode } from "react";
import { WebSiteForm } from "@/components/business-os/admin/sections/web-site-form";
import { WebSyncButton } from "@/components/business-os/admin/sections/web-sync-button";
import { GoogleAnalyticsIcon, SearchConsoleIcon } from "@/components/business-os/ui/icons";
import { SheetButton } from "@/components/business-os/ui/overlay";
import { Card, CardHead, KeyValues, Notice, Section, StatusPill } from "@/components/business-os/ui/primitives";
import type { BosTranslate } from "@/lib/business-os/t";
import type { WebProvider, WebSiteRow } from "@/lib/business-os/web/types";
import { webErrorText } from "@/lib/business-os/web/view";
import { relativeTime } from "@/lib/business-os/workspace/format";
import type { SnapshotRow, WorkspaceData } from "@/lib/business-os/workspace/load";

/**
 * Sources › Google Analytics & Search Console: one card per website with the
 * property and Search Console site it reads, when each last synced, what went
 * wrong, and the reports Business OS pulled for it directly.
 */
export function WebAnalytics({
  data,
  owner,
  canSync,
  t,
  renderDatasets,
}: {
  data: WorkspaceData;
  owner: boolean;
  canSync: boolean;
  t: BosTranslate;
  renderDatasets: (rows: SnapshotRow[]) => ReactNode;
}) {
  const web = data.web;
  if (!web) return null;
  const title = (
    <span className="flex items-center gap-2">
      <GoogleAnalyticsIcon size={18} />
      <SearchConsoleIcon size={18} />
      {t("sections.web.title")}
    </span>
  );
  if ("error" in web) {
    return (
      <Section title={title}>
        <Notice>{t("sections.web.unavailable")}</Notice>
      </Section>
    );
  }
  const email = web.serviceAccount;
  const snapshots = "error" in data.snapshots ? [] : data.snapshots.rows;
  const never = (iso: string | null) => (iso ? <span title={iso}>{relativeTime(iso, undefined, t)}</span> : t("sections.web.notYet"));
  const mono = (value: string | null) => (value ? <span className="bos-mono break-all">{value}</span> : <span className="bos-caption">{t("sections.web.notSet")}</span>);

  return (
    <Section title={title} description={email ? t("sections.web.desc", { email }) : undefined} actions={canSync && email ? <WebSyncButton /> : null}>
      {email ? null : <Notice tone="warn">{t("sections.web.noAccount")}</Notice>}
      <div className="bos-grid-3">
        {web.sites.map((site) => {
          const projectName = site.projectSlug ? (data.projects.find((project) => project.slug === site.projectSlug)?.name ?? site.projectSlug) : t("sections.web.company");
          const rows = snapshots.filter((row) => row.origin === "direct" && row.site === site.slug);
          const failure = (provider: WebProvider, configured: string | null) => {
            const code = site[provider].lastError;
            if (!site.enabled || !configured || !code) return null;
            const Icon = provider === "ga4" ? GoogleAnalyticsIcon : SearchConsoleIcon;
            return (
              <Notice key={provider} tone="bad">
                <span className="flex items-start gap-2">
                  <Icon size={16} className="mt-0.5 shrink-0" />
                  <span>{webErrorText(code, { provider, email, propertyId: site.ga4PropertyId, siteUrl: site.gscSiteUrl }, t)}</span>
                </span>
              </Notice>
            );
          };
          return (
            <Card key={site.id} as="article">
              <CardHead
                title={
                  <span className="flex items-center gap-2">
                    <GoogleAnalyticsIcon size={16} />
                    <SearchConsoleIcon size={16} />
                    {site.domain}
                  </span>
                }
                meta={projectName}
                actions={site.enabled ? null : <StatusPill status="off" label={t("sections.web.off")} t={t} />}
              />
              <div className="flex flex-col gap-4 p-4 md:p-5">
                {failure("ga4", site.ga4PropertyId)}
                {failure("gsc", site.gscSiteUrl)}
                <KeyValues
                  rows={[
                    [<SourceLabel key="p" icon="ga4" label={t("sections.web.property")} />, mono(site.ga4PropertyId)],
                    [<SourceLabel key="m" icon="ga4" label={t("sections.web.measurementId")} />, mono(site.ga4MeasurementId)],
                    [<SourceLabel key="g" icon="gsc" label={t("sections.web.gscSite")} />, mono(site.gscSiteUrl)],
                    [<SourceLabel key="lg" icon="ga4" label={t("sections.web.lastGa4")} />, site.ga4PropertyId ? never(site.ga4.lastOkAt) : t("sections.web.notSet")],
                    [<SourceLabel key="ls" icon="gsc" label={t("sections.web.lastGsc")} />, site.gscSiteUrl ? never(site.gsc.lastOkAt) : t("sections.web.notSet")],
                    [t("sections.web.timezone"), site.timezone ?? "—"],
                  ]}
                />
                {site.ga4PropertyId ? null : <SetupHint site={site} provider="ga4" t={t} />}
                {site.gscSiteUrl ? null : <SetupHint site={site} provider="gsc" t={t} />}
                {rows.length > 0 ? renderDatasets(rows) : null}
                {owner ? (
                  <div>
                    <SheetButton title={t("sections.web.editTitle", { domain: site.domain })} size="sm" variant="ghost" label={t("sections.web.edit")}>
                      <WebSiteForm slug={site.slug} ga4PropertyId={site.ga4PropertyId} gscSiteUrl={site.gscSiteUrl} enabled={site.enabled} />
                    </SheetButton>
                  </div>
                ) : null}
              </div>
            </Card>
          );
        })}
      </div>
    </Section>
  );
}

function SourceLabel({ icon, label }: { icon: WebProvider; label: string }) {
  const Icon = icon === "ga4" ? GoogleAnalyticsIcon : SearchConsoleIcon;
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon size={14} />
      {label}
    </span>
  );
}

function SetupHint({ site, provider, t }: { site: WebSiteRow; provider: WebProvider; t: BosTranslate }) {
  if (!site.enabled) return null;
  return <p className="bos-caption">{t(provider === "ga4" ? "sections.web.setupGa4" : "sections.web.setupGsc")}</p>;
}
