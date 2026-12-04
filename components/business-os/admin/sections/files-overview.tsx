"use client";

import { useMemo } from "react";
import { KpiCard } from "@/components/business-os/admin/parts";
import { useBosT } from "@/components/business-os/i18n-provider";
import { ClockIcon, DatabaseIcon, DocumentIcon, TriangleIcon } from "@/components/business-os/ui/icons";
import { Chip, Meter, type ChipTone } from "@/components/business-os/ui/primitives";
import { formatQuotaBytes } from "@/lib/business-os/files/quota";
import type { DocumentRow } from "@/lib/business-os/workspace/load";

/** A list picked from the overview: files added this week, unfinished uploads, or one project's files ("project:" is company-wide). */
export type FileScope = "recent" | "incomplete" | `project:${string}`;

const WEEK_MS = 7 * 86_400_000;

/** A steady colour per project: its place in the project list, so it never shifts with file counts. */
function projectTone(slug: string, projects: { slug: string }[]): ChipTone {
  const index = projects.findIndex((project) => project.slug === slug);
  return ((Math.max(0, index) % 6) + 1) as ChipTone;
}

export const isIncomplete = (row: DocumentRow) => row.uploadStatus !== "stored" && row.origin !== "source";

export function inScope(row: DocumentRow, scope: FileScope, now = Date.now()): boolean {
  if (scope === "recent") return now - new Date(row.createdAt).getTime() < WEEK_MS;
  if (scope === "incomplete") return isIncomplete(row);
  return (row.projectSlug ?? "") === scope.slice("project:".length);
}

/** Counts and storage for the data folder, with cards and project chips that narrow the table. */
export function FilesOverview({
  rows,
  projects,
  folderCount,
  usedBytes,
  quotaBytes,
  fileCount,
  scope,
  onScope,
}: {
  rows: DocumentRow[];
  projects: { slug: string; name: string }[];
  folderCount: number;
  usedBytes: number;
  quotaBytes: number;
  /** The stored total from the usage endpoint; the loaded rows stop at the newest few thousand. */
  fileCount: number | null;
  scope: FileScope | null;
  onScope: (scope: FileScope | null) => void;
}) {
  const t = useBosT();
  const recent = useMemo(() => rows.filter((row) => inScope(row, "recent")).length, [rows]);
  const incomplete = useMemo(() => rows.filter(isIncomplete).length, [rows]);
  const byProject = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) counts.set(row.projectSlug ?? "", (counts.get(row.projectSlug ?? "") ?? 0) + 1);
    return [...counts].sort(([a, x], [b, y]) => (a === "" ? 1 : b === "" ? -1 : y - x));
  }, [rows]);
  const pct = quotaBytes > 0 ? (usedBytes / quotaBytes) * 100 : 0;
  const toggle = (next: FileScope) => onScope(scope === next ? null : next);
  const projectName = (slug: string) => (slug ? (projects.find((project) => project.slug === slug)?.name ?? slug) : t("sections.files.companyWide"));

  return (
    <div className="bos-overview">
      <div className="bos-kpis bos-overview__kpis">
        <KpiCard label={t("sections.files.overview.files")} icon={<DocumentIcon />} value={String(fileCount ?? rows.length)} caption={t("sections.files.overview.folders", { n: folderCount })} t={t} />
        <KpiCard
          label={t("sections.files.storage")}
          icon={<DatabaseIcon />}
          value={formatQuotaBytes(usedBytes)}
          delta={pct >= 80 ? { text: t("sections.files.overview.nearlyFull"), tone: "bad" } : null}
          caption={<Meter label={t("sections.files.overview.of", { quota: formatQuotaBytes(quotaBytes) })} value={pct} tone={pct >= 100 ? "bad" : pct >= 80 ? "warn" : undefined} ariaLabel={t("sections.files.storage")} />}
          t={t}
        />
        <KpiCard
          label={t("sections.files.overview.recent")}
          icon={<ClockIcon />}
          value={String(recent)}
          caption={t("sections.files.overview.recentCaption")}
          onClick={() => toggle("recent")}
          pressed={scope === "recent"}
          t={t}
        />
        <KpiCard
          label={t("sections.files.overview.incomplete")}
          icon={<TriangleIcon />}
          value={String(incomplete)}
          delta={incomplete ? { text: t("sections.files.overview.needsLook"), tone: "bad" } : { text: t("sections.files.overview.allStored"), tone: "ok" }}
          onClick={incomplete || scope === "incomplete" ? () => toggle("incomplete") : undefined}
          pressed={scope === "incomplete"}
          t={t}
        />
      </div>
      {byProject.length > 1 ? (
        <div className="bos-overview__recent" role="group" aria-label={t("sections.files.overview.byProject")}>
          <span className="bos-label">{t("sections.files.overview.byProject")}</span>
          {byProject.map(([slug, n]) => (
            <Chip
              key={slug || "_company"}
              variant={slug ? "role" : "spec"}
              tone={slug ? projectTone(slug, projects) : undefined}
              size="md"
              pressed={scope === `project:${slug}`}
              onClick={() => toggle(`project:${slug}`)}
              trailing={<span className="bos-chip__count">{n}</span>}
            >
              {projectName(slug)}
            </Chip>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function scopeLabel(scope: FileScope, projects: { slug: string; name: string }[], t: (path: string, vars?: Record<string, string | number>) => string): string {
  if (scope === "recent" || scope === "incomplete") return t(`sections.files.overview.scope.${scope}`);
  const slug = scope.slice("project:".length);
  if (!slug) return t("sections.files.overview.scope.company");
  return t("sections.files.overview.scope.project", { name: projects.find((project) => project.slug === slug)?.name ?? slug });
}
