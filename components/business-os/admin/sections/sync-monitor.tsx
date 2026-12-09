"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useBosLocale, useBosT } from "@/components/business-os/i18n-provider";
import { KpiCard } from "@/components/business-os/admin/parts";
import { CopyControl } from "@/components/business-os/ui/copy-control";
import { AlertIcon, CheckCircleIcon, ClockIcon, CloseIcon, DatabaseIcon } from "@/components/business-os/ui/icons";
import { Sheet } from "@/components/business-os/ui/overlay";
import { DataTable, type TableColumn } from "@/components/business-os/ui/data-table";
import { Button, Card, CardHead, EmptyState, KeyValues, Notice, StatusPill, type Tone } from "@/components/business-os/ui/primitives";
import type { SyncDatasetRow, SyncMonitorData, SyncRunRow } from "@/lib/business-os/sync/load";
import { datasetState, errorCodeLabel, formatDuration, isFailedRun, runDisplayStatus, summarizeSync, type DatasetState } from "@/lib/business-os/sync/present";
import type { BosTranslate } from "@/lib/business-os/t";
import { formatDateTime, humanize, relativeTime } from "@/lib/business-os/workspace/format";
import { describeDataset } from "@/lib/business-os/workspace/sources";
import { ProviderIcon } from "@/components/business-os/ui/provider-icon";
import { providerOf } from "@/lib/business-os/web/types";

/** A dataset's readable name, with the Google Analytics or Search Console mark when it came from one. */
function DatasetName({ endpoint }: { endpoint: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <ProviderIcon provider={providerOf(endpoint)} size={14} />
      <span className="truncate">{describeDataset(endpoint).label}</span>
    </span>
  );
}

const STATE_TONE: Record<DatasetState, Tone> = { failing: "bad", stale: "stale", paging: "info", backfill: "info", live: "ok", waiting: "muted" };
const RUN_TONE: Record<string, Tone> = { committed: "ok", resync: "info", leased: "info", failed: "bad", quarantined: "warn", abandoned: "stale" };
const RUNS_PAGE = 25;

export type MonitorSource = { connectionId: string; name: string; environment: string };

function untilText(iso: string | null, now: Date, t: BosTranslate): string | null {
  if (!iso) return null;
  const seconds = Math.round((new Date(iso).getTime() - now.getTime()) / 1000);
  if (seconds <= 0) return t("sections.sources.monitor.due");
  if (seconds < 3600) return t("sections.sources.monitor.inMin", { n: Math.max(1, Math.round(seconds / 60)) });
  return t("sections.sources.monitor.inHours", { n: Math.round(seconds / 3600) });
}

function lagText(seconds: number | null, t: BosTranslate): string | null {
  if (seconds === null) return null;
  if (seconds < 3600) return t("sections.sources.monitor.lagMin", { n: Math.max(1, Math.round(seconds / 60)) });
  if (seconds < 48 * 3600) return t("sections.sources.monitor.lagHours", { n: Math.round(seconds / 3600) });
  return t("sections.sources.monitor.lagDays", { n: Math.round(seconds / 86400) });
}

/** Headline numbers for every connected source. */
export function SyncKpis({ data, enabledConnectionIds }: { data: SyncMonitorData | undefined; enabledConnectionIds: string[] }) {
  const t = useBosT();
  if (!data || "error" in data || enabledConnectionIds.length === 0) return null;
  const summary = summarizeSync(data, enabledConnectionIds, new Date());
  return (
    <div className="bos-kpis">
      <KpiCard
        label={t("sections.sources.monitor.kpiHealthy")}
        icon={<CheckCircleIcon />}
        value={`${summary.healthy}/${summary.connected}`}
        delta={summary.healthy === summary.connected ? { text: t("sections.sources.monitor.allClear"), tone: "ok" } : { text: t("sections.sources.monitor.needsLook"), tone: "bad" }}
        t={t}
      />
      <KpiCard
        label={t("sections.sources.monitor.kpiFailing")}
        icon={<AlertIcon />}
        value={String(summary.failingDatasets)}
        caption={t("sections.sources.monitor.ofDatasets", { n: summary.totalDatasets })}
        t={t}
      />
      <KpiCard label={t("sections.sources.monitor.kpiOldest")} icon={<ClockIcon />} value={lagText(summary.oldestLagSeconds, t)} caption={t("sections.sources.monitor.kpiOldestCaption")} t={t} />
      <KpiCard
        label={t("sections.sources.monitor.kpiSuccess")}
        icon={<DatabaseIcon />}
        value={summary.successRate === null ? null : `${summary.successRate}%`}
        caption={t("sections.sources.monitor.lastRuns", { n: summary.finishedRuns })}
        t={t}
      />
    </div>
  );
}

/** Per source: every dataset's state, then its runs. A dataset row filters the runs; a run opens its detail. */
export function SyncActivity({ data, sources }: { data: SyncMonitorData | undefined; sources: MonitorSource[] }) {
  const t = useBosT();
  if (sources.length === 0) return null;
  if (!data || "error" in data) return <Notice tone="warn">{t("sections.sources.syncRunsUnavailable")}</Notice>;
  return (
    <div className="flex flex-col gap-4">
      {sources.map((source) => (
        <SourceActivity
          key={source.connectionId}
          source={source}
          datasets={data.datasets.filter((row) => row.connectionId === source.connectionId)}
          runs={data.runs.filter((run) => run.connectionId === source.connectionId)}
          t={t}
        />
      ))}
    </div>
  );
}

type DatasetFilter = "all" | "failing" | "stale";

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="bos-chip" aria-pressed={active} data-active={active ? "" : undefined} style={{ paddingInlineEnd: 10 }} onClick={onClick}>
      {children}
    </button>
  );
}

function SourceActivity({ source, datasets, runs, t }: { source: MonitorSource; datasets: SyncDatasetRow[]; runs: SyncRunRow[]; t: BosTranslate }) {
  const locale = useBosLocale();
  const now = useMemo(() => new Date(), []);
  const [filter, setFilter] = useState<DatasetFilter>("all");
  const [dataset, setDataset] = useState<string | null>(null);
  const [failedOnly, setFailedOnly] = useState(false);
  const [shown, setShown] = useState(RUNS_PAGE);
  const [openRun, setOpenRun] = useState<SyncRunRow | null>(null);

  const failing = datasets.filter((row) => datasetState(row, now) === "failing");
  const stale = datasets.filter((row) => datasetState(row, now) === "stale");
  const visible = filter === "failing" ? failing : filter === "stale" ? stale : datasets;
  const runRows = runs.filter((run) => (!dataset || run.endpoint === dataset) && (!failedOnly || isFailedRun(run, now)));

  const columns: TableColumn<SyncDatasetRow>[] = [
    {
      id: "dataset",
      header: t("sections.sources.monitor.colDataset"),
      cell: (row) => (
        <span className="flex flex-col">
          <span className="font-medium"><DatasetName endpoint={row.endpoint} /></span>
          <span className="bos-caption bos-mono">{row.endpoint}</span>
        </span>
      ),
      sortValue: (row) => row.endpoint,
    },
    {
      id: "state",
      header: t("sections.sources.monitor.colState"),
      cell: (row) => {
        const state = datasetState(row, now);
        return <StatusPill tone={STATE_TONE[state]} label={t(`sections.sources.monitor.state.${state}`)} t={t} />;
      },
      sortValue: (row) => ["failing", "stale", "waiting", "backfill", "paging", "live"].indexOf(datasetState(row, now)),
    },
    {
      id: "through",
      header: t("sections.sources.monitor.colThrough"),
      cell: (row) => <span title={row.coveredThrough ?? undefined}>{formatDateTime(row.coveredThrough, "—", locale)}</span>,
      sortValue: (row) => row.coveredThrough,
      wide: true,
    },
    {
      id: "success",
      header: t("sections.sources.monitor.colSuccess"),
      cell: (row) => <span title={row.lastSuccessAt ?? undefined}>{row.lastSuccessAt ? relativeTime(row.lastSuccessAt, now, t) : t("sections.sources.notYet")}</span>,
      sortValue: (row) => row.lastSuccessAt,
    },
    {
      id: "failures",
      header: t("sections.sources.monitor.colFailures"),
      cell: (row) => (row.failureCount > 0 ? String(row.failureCount) : "—"),
      sortValue: (row) => row.failureCount,
      align: "end",
    },
    {
      id: "next",
      header: t("sections.sources.monitor.colNext"),
      cell: (row) => untilText(row.nextAttemptAt, now, t) ?? "—",
      sortValue: (row) => row.nextAttemptAt,
      wide: true,
    },
    {
      id: "error",
      header: t("sections.sources.monitor.colError"),
      cell: (row) =>
        row.failureCount > 0 ? (
          <span className="block max-w-[28ch] truncate" title={row.lastErrorDetail ?? undefined}>
            {errorCodeLabel(row.lastErrorCode, t)}
            {row.lastErrorDetail ? ` · ${row.lastErrorDetail}` : ""}
          </span>
        ) : (
          "—"
        ),
      wide: true,
    },
  ];

  return (
    <Card>
      <CardHead
        title={t("sections.sources.monitor.title", { name: source.name })}
        meta={humanize(source.environment)}
        actions={
          <div className="bos-chips">
            <Chip active={filter === "all"} onClick={() => setFilter("all")}>
              {t("sections.sources.monitor.filterAll", { n: datasets.length })}
            </Chip>
            <Chip active={filter === "failing"} onClick={() => setFilter(filter === "failing" ? "all" : "failing")}>
              {t("sections.sources.monitor.filterFailing", { n: failing.length })}
            </Chip>
            <Chip active={filter === "stale"} onClick={() => setFilter(filter === "stale" ? "all" : "stale")}>
              {t("sections.sources.monitor.filterStale", { n: stale.length })}
            </Chip>
          </div>
        }
      />
      <DataTable
        rows={visible}
        columns={columns}
        rowKey={(row) => row.endpoint}
        label={t("sections.sources.monitor.title", { name: source.name })}
        initialSort={{ id: "state" }}
        pageSize={50}
        onRowClick={(row) => {
          setDataset(dataset === row.endpoint ? null : row.endpoint);
          setShown(RUNS_PAGE);
        }}
        mobileRow={(row) => {
          const state = datasetState(row, now);
          return {
            title: <DatasetName endpoint={row.endpoint} />,
            caption:
              row.failureCount > 0
                ? `${errorCodeLabel(row.lastErrorCode, t)} · ${t("sections.sources.monitor.tries", { n: row.failureCount })}`
                : row.lastSuccessAt
                  ? relativeTime(row.lastSuccessAt, now, t)
                  : t("sections.sources.notYet"),
            badge: <StatusPill tone={STATE_TONE[state]} label={t(`sections.sources.monitor.state.${state}`)} compact t={t} />,
          };
        }}
        empty={<EmptyState title={filter === "all" ? t("sections.sources.datasetsEmpty") : t("sections.sources.monitor.noneMatch")} />}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] px-4 pt-4 pb-2 md:px-5">
        <p className="bos-label">{t("sections.sources.recentSyncRuns")}</p>
        <div className="bos-chips">
          <Chip active={!failedOnly} onClick={() => setFailedOnly(false)}>
            {t("sections.sources.monitor.runsAll")}
          </Chip>
          <Chip active={failedOnly} onClick={() => setFailedOnly(!failedOnly)}>
            {t("sections.sources.monitor.runsFailed")}
          </Chip>
          {dataset ? (
            <button type="button" className="bos-chip" data-active="" aria-label={t("sections.sources.monitor.clearDataset")} onClick={() => setDataset(null)}>
              <DatasetName endpoint={dataset} />
              <CloseIcon size={14} />
            </button>
          ) : null}
        </div>
      </div>
      {runRows.length === 0 ? (
        <EmptyState title={runs.length === 0 ? t("sections.sources.noSyncRuns") : t("sections.sources.monitor.noneMatch")} />
      ) : (
        <ul className="bos-rows">
          {runRows.slice(0, shown).map((run) => {
            const status = runDisplayStatus(run, now);
            const showDetail = Boolean(run.errorDetail) && status !== "committed";
            const facts = [
              formatDateTime(run.startedAt, "—", locale),
              run.durationMs !== null ? formatDuration(run.durationMs) : null,
              // The detail line already starts with the HTTP status.
              run.httpStatus !== null && !showDetail ? `HTTP ${run.httpStatus}` : null,
              run.errorCode && status !== "committed" ? errorCodeLabel(run.errorCode, t) : null,
            ].filter(Boolean);
            return (
              <li key={run.id}>
                <button type="button" className="bos-row w-full text-start" aria-haspopup="dialog" onClick={() => setOpenRun(run)}>
                  <span className="bos-row__main">
                    <span className="bos-row__title truncate"><DatasetName endpoint={run.endpoint} /></span>
                    <span className="bos-caption truncate">{facts.join(" · ")}</span>
                    {showDetail ? <span className="bos-caption truncate text-[var(--color-text-dim)]">{run.errorDetail}</span> : null}
                  </span>
                  <StatusPill tone={RUN_TONE[status] ?? "muted"} label={t(`status.${status}`)} t={t} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {runRows.length > shown ? (
        <div className="px-4 py-3 md:px-5">
          <Button size="sm" variant="ghost" onClick={() => setShown(shown + RUNS_PAGE)}>
            {t("sections.sources.monitor.showMore", { n: Math.min(RUNS_PAGE, runRows.length - shown) })}
          </Button>
        </div>
      ) : null}

      <Sheet open={openRun !== null} onClose={() => setOpenRun(null)} title={openRun ? <DatasetName endpoint={openRun.endpoint} /> : ""}>
        {openRun ? <RunDetail run={openRun} now={now} locale={locale} t={t} /> : null}
      </Sheet>
    </Card>
  );
}

export function RunDetail({ run, now, locale, t }: { run: SyncRunRow; now: Date; locale: ReturnType<typeof useBosLocale>; t: BosTranslate }) {
  const status = runDisplayStatus(run, now);
  const report = [
    `${run.endpoint} · ${status}`,
    `started ${run.startedAt}${run.finishedAt ? ` · finished ${run.finishedAt}` : ""}`,
    run.httpStatus !== null ? `HTTP ${run.httpStatus}` : null,
    run.errorCode ? `code ${run.errorCode}` : null,
    run.errorDetail,
    run.requestPath ? `GET ${run.requestPath}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <StatusPill tone={RUN_TONE[status] ?? "muted"} label={t(`status.${status}`)} t={t} />
        {run.errorCode && status !== "committed" ? <span className="bos-body">{errorCodeLabel(run.errorCode, t)}</span> : null}
      </div>
      {run.errorDetail && status !== "committed" ? (
        <div className="flex items-start gap-2">
          <pre className="bos-mono min-w-0 flex-1 whitespace-pre-wrap break-words rounded-md bg-[var(--color-surface-2,var(--color-border))] p-3 text-sm">{run.errorDetail}</pre>
          <CopyControl value={report} label={t("sections.sources.monitor.copyReport")} />
        </div>
      ) : null}
      {status === "abandoned" ? <p className="bos-caption">{t("sections.sources.monitor.abandonedHint")}</p> : null}
      {run.errorCode === "cursor_rejected" || run.errorCode === "cursor_expired" ? <p className="bos-caption">{t("sections.sources.monitor.resyncHint")}</p> : null}
      <KeyValues
        rows={[
          [t("sections.sources.dataset.metaDataset"), <span key="d" className="bos-mono break-all">{run.endpoint}</span>],
          [t("sections.sources.monitor.started"), formatDateTime(run.startedAt, "—", locale)],
          [t("sections.sources.monitor.finished"), formatDateTime(run.finishedAt, "—", locale)],
          [t("sections.sources.monitor.duration"), formatDuration(run.durationMs)],
          [t("sections.sources.monitor.attempt"), String(run.attempt)],
          [t("sections.sources.monitor.http"), run.httpStatus !== null ? String(run.httpStatus) : "—"],
          [t("sections.sources.monitor.code"), run.errorCode ? <span key="c" className="bos-mono">{run.errorCode}</span> : "—"],
          [t("sections.sources.monitor.request"), run.requestPath ? <span key="r" className="bos-mono break-all">{run.requestPath}</span> : "—"],
          [t("sections.sources.monitor.worker"), run.workerId ? <span key="w" className="bos-mono">{run.workerId}</span> : "—"],
        ]}
      />
    </div>
  );
}
