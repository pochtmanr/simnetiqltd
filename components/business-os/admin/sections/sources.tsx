import { DatasetButton } from "@/components/business-os/admin/sections/dataset-button";
import { SourceConnect } from "@/components/business-os/admin/sections/source-connect";
import { SyncActivity, SyncKpis } from "@/components/business-os/admin/sections/sync-monitor";
import { AccountSources } from "@/components/business-os/admin/sections/product-accounts";
import { WebAnalytics } from "@/components/business-os/admin/sections/web-analytics";
import { errorCodeLabel } from "@/lib/business-os/sync/present";
import { hasProjectLogo, ProjectLogo } from "@/components/project-logo";
import { DatabaseIcon, SourcesIcon } from "@/components/business-os/ui/icons";
import { Markdown } from "@/components/business-os/ui/markdown";
import { ProviderIcon } from "@/components/business-os/ui/provider-icon";
import { SheetButton } from "@/components/business-os/ui/overlay";
import { Card, CardHead, EmptyState, KeyValues, Notice, Section, StatusPill } from "@/components/business-os/ui/primitives";
import type { IdentityProfile } from "@/lib/business-os/auth/authorize";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { formatDateTime, humanize, relativeTime } from "@/lib/business-os/workspace/format";
import type { SnapshotRow, WorkspaceData } from "@/lib/business-os/workspace/load";
import { sourceStateFor } from "@/lib/business-os/workspace/derive";
import { providerOf } from "@/lib/business-os/web/types";
import { describeDataset, genericRows } from "@/lib/business-os/workspace/sources";

/** Where each product's export API lives. A project without an entry can be connected by typing its address. */
const EXPORT_HOSTS: Record<string, string> = {
  doppler: "https://www.dopplervpn.org",
  smscode: "https://simnetiq.xyz",
  physics: "https://physics.it.com",
};

/**
 * Sources: headline sync numbers, one card per project (connected or not) with
 * its health, datasets and gates, then each source's dataset states and runs,
 * then quarantine. Datasets come from what was imported, so a new integration
 * appears here without UI changes.
 */
export async function Sources({ query, data, profile }: { query: WorkspaceQuery; data: WorkspaceData; profile: IdentityProfile }) {
  const { dictionary, locale } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);

  const healthRows = "error" in data.health ? null : data.health.rows;
  const snapshots = "error" in data.snapshots ? [] : data.snapshots.rows;
  const gates = "error" in data.gates ? [] : data.gates.rows;
  const orphanSnapshots = snapshots.filter((row) => row.origin !== "direct" && (!row.connectionId || !data.connections.some((connection) => connection.id === row.connectionId)));
  const owner = profile.role === "owner";
  const sync = data.sync && !("error" in data.sync) ? data.sync : null;
  const enabledConnections = data.connections.filter((connection) => connection.enabled);
  const monitorSources = enabledConnections.map((connection) => ({
    connectionId: connection.id,
    name: data.projects.find((project) => project.slug === connection.projectSlug)?.name ?? connection.projectSlug ?? connection.id,
    environment: connection.environment,
  }));

  const notConnectedBody = (status: string) =>
    status === "off" ? t("sections.sources.offBody") : t("sections.sources.notConnectedBody");

  return (
    <div className="flex flex-col gap-8">
      {healthRows === null ? <Notice>{t("sections.sources.healthUnavailable")}</Notice> : null}

      <SyncKpis data={data.sync} enabledConnectionIds={enabledConnections.map((connection) => connection.id)} />

      <Section title={t("sections.sources.connectionsTitle")} description={t("sections.sources.connectionsDesc")}>
        {data.projects.length === 0 ? (
          <Card>
            <EmptyState icon={<SourcesIcon />} title={t("sections.sources.noProjectsTitle")}>
              {t("sections.sources.noProjectsBody")}
            </EmptyState>
          </Card>
        ) : (
          <div className="bos-grid-3">
            {data.projects.map((project) => {
              const connection = data.connections.find((row) => row.projectSlug === project.slug);
              const state = sourceStateFor(data, project.slug, t);
              const health = connection ? healthRows?.find((row) => row.connectionId === connection.id) : undefined;
              const detail = connection ? sync?.health.find((row) => row.connectionId === connection.id) : undefined;
              const failingNotice =
                connection?.enabled && detail && detail.failingDatasets > 0 ? (
                  <Notice tone={detail.status === "outage" ? "bad" : "warn"}>
                    <span className="flex flex-col gap-1">
                      <span className="font-medium">
                        {t("sections.sources.monitor.failingNotice", { n: detail.failingDatasets, error: errorCodeLabel(detail.lastErrorCode, t) })}
                      </span>
                      {detail.lastErrorDetail ? <span className="bos-mono break-words text-sm">{detail.lastErrorDetail}</span> : null}
                      {detail.lastErrorAt ? <span className="bos-caption">{t("sections.sources.monitor.lastFailed", { when: relativeTime(detail.lastErrorAt, undefined, t) })}</span> : null}
                    </span>
                  </Notice>
                ) : null;
              const datasets = connection ? snapshots.filter((row) => row.connectionId === connection.id) : [];
              const projectGates = gates.filter((gate) => gate.projectSlug === project.slug);
              const verified = projectGates.filter((gate) => gate.state === "verified").length;
              const connect = owner ? (
                <SheetButton
                  title={connection ? t("sections.sources.sheetRefresh", { name: project.name }) : t("sections.sources.sheetConnect", { name: project.name })}
                  size="sm"
                  variant={connection?.enabled ? "ghost" : "primary"}
                  label={connection?.enabled ? t("sections.sources.refreshDatasets") : connection ? t("sections.sources.switchOn") : t("sections.sources.connectBtn")}
                >
                  <SourceConnect
                    projectSlug={project.slug}
                    baseUrl={connection?.baseUrl ?? EXPORT_HOSTS[project.slug] ?? ""}
                    secretReference={connection?.secretReference ?? `BUSINESS_OS_SOURCE_${project.slug.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_PRODUCTION`}
                    connectionId={connection?.id ?? null}
                  />
                </SheetButton>
              ) : null;
              return (
                <Card key={project.id} as="article">
                  <CardHead
                    title={
                      <span className="flex items-center gap-2">
                        {hasProjectLogo(project.slug) ? <ProjectLogo project={project.slug} alt="" size={20} /> : null}
                        {project.name}
                      </span>
                    }
                    meta={connection ? humanize(connection.environment) : undefined}
                    actions={<StatusPill tone={state.tone} label={state.label} t={t} />}
                  />
                  <div className="flex flex-col gap-4 p-4 md:p-5">
                    {connection?.enabled ? (
                      <>
                        {failingNotice}
                        <KeyValues
                          rows={[
                            [t("sections.sources.lastSync"), <span key="s" title={health?.lastSuccessAt ?? undefined}>{health?.lastSuccessAt ? relativeTime(health.lastSuccessAt, undefined, t) : t("sections.sources.notYet")}</span>],
                            [t("sections.sources.endpoint"), <span key="u" className="bos-mono break-all">{connection.baseUrl}</span>],
                            [t("sections.sources.secretReference"), <span key="r" className="bos-mono break-all">{connection.secretReference}</span>],
                          ]}
                        />
                        <div className="flex flex-col gap-2">
                          <p className="bos-label">{t("sections.sources.datasets")}</p>
                          {datasets.length === 0 ? <p className="bos-caption">{t("sections.sources.datasetsEmpty")}</p> : <DatasetList rows={datasets} query={query} t={t} />}
                        </div>
                      </>
                    ) : (
                      <p className="bos-body">{notConnectedBody(state.status)}</p>
                    )}
                    {projectGates.length > 0 ? (
                      <details className="flex flex-col gap-2">
                        <summary className="bos-caption cursor-pointer">
                          {t("sections.sources.gatesSummary", { verified: String(verified), total: String(projectGates.length) })}
                        </summary>
                        <p className="bos-caption mt-2">{t("sections.sources.gatesHint")}</p>
                        <ul className="mt-2 flex flex-wrap gap-1.5">
                          {projectGates.map((gate) => (
                            <li key={`${gate.dataset}-${gate.basis}`}>
                              <StatusPill status={gate.state} label={`${describeDataset(gate.dataset).label} · ${humanize(gate.basis).toLowerCase()}`} t={t} />
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                    {connect ? <div>{connect}</div> : !connection ? <p className="bos-caption">{t("sections.sources.ownerRequired")}</p> : null}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </Section>

      <WebAnalytics data={data} owner={owner} canSync={profile.role !== "read_only"} t={t} renderDatasets={(rows) => <DatasetList rows={rows} query={query} t={t} />} />

      <AccountSources data={data} canSync={profile.role !== "read_only"} t={t} locale={locale} />

      {orphanSnapshots.length > 0 ? (
        <Section title={t("sections.sources.otherDataTitle")} description={t("sections.sources.otherDataDesc")}>
          <Card pad>
            <DatasetList rows={orphanSnapshots} query={query} t={t} />
          </Card>
        </Section>
      ) : null}

      {monitorSources.length > 0 ? (
        <Section title={t("sections.sources.monitor.sectionTitle")} description={t("sections.sources.monitor.sectionDesc")}>
          <SyncActivity data={data.sync} sources={monitorSources} />
        </Section>
      ) : null}

      <Section title={t("sections.sources.quarantineTitle")} description={t("sections.sources.quarantineDesc")}>
        <Card className="overflow-hidden">
          {"error" in data.quarantine ? (
            <div className="p-4">
              <Notice>{t("sections.sources.quarantineUnavailable")}</Notice>
            </div>
          ) : data.quarantine.rows.length === 0 ? (
            <EmptyState title={t("sections.sources.quarantineEmpty")} />
          ) : (
            <ul className="bos-rows">
              {data.quarantine.rows.map((row, index) => (
                <li key={`${row.endpoint}-${index}`} className="bos-row">
                  <span className="bos-row__main">
                    <span className="bos-row__title bos-mono">{row.endpoint}</span>
                    <span className="bos-caption">{formatDateTime(row.createdAt)}</span>
                  </span>
                  <StatusPill status="quarantined" label={humanize(row.reason)} t={t} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </Section>

      {"error" in data.gates ? <Notice>{t("sections.sources.gatesUnavailable")}</Notice> : null}
    </div>
  );
}

function DatasetList({ rows, query, t }: { rows: SnapshotRow[]; query: WorkspaceQuery; t: BosTranslate }) {
  return (
    <ul className="flex flex-col divide-y divide-[var(--color-border)]">
      {rows.map((row) => {
        const descriptor = describeDataset(row.dataset);
        const table = genericRows(row.body);
        const provider = providerOf(row.dataset);
        return (
          <li key={row.snapshotId} className="flex items-center gap-3 py-2">
            {provider === "ga4" || provider === "gsc" ? <ProviderIcon provider={provider} /> : <DatabaseIcon size={16} className="shrink-0 text-[var(--color-text-dim)]" />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{descriptor.label}</span>
              <span className="bos-caption block">{t("sections.sources.metaAsOf", { when: formatDateTime(row.dataAsOf, "unknown") })}</span>
            </span>
            <StatusPill status={row.status} t={t} />
            <DatasetButton
              title={descriptor.label}
              notes={<Markdown size="sm">{descriptor.notes}</Markdown>}
              href={descriptor.section ? workspaceHref("/admin", query, { section: descriptor.section, metric: null }) : null}
              meta={[
                [t("sections.sources.dataset.metaDataset"), row.dataset],
                [t("sections.sources.dataset.metaStatus"), humanize(row.status)],
                [t("sections.sources.dataset.metaGrain"), row.grain ?? "—"],
                [t("sections.sources.dataset.metaTimezone"), row.timezone ?? "—"],
                [t("sections.sources.dataset.metaCoverage"), row.coverage ?? "—"],
                [t("sections.sources.dataset.metaAsOf"), formatDateTime(row.dataAsOf, "unknown")],
              ]}
              columns={table.columns}
              rows={table.rows}
              total={table.total}
            />
          </li>
        );
      })}
    </ul>
  );
}