"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CompanyProfileCard } from "@/components/business-os/admin/sections/company-profile";
import { DeadlineRow } from "@/components/business-os/admin/sections/deadline-row";
import { explainUpload, uploadDocument } from "@/components/business-os/admin/upload";
import { businessGet, businessPost, resultRecord } from "@/components/business-os/business-post";
import { DocumentIcon, InfoIcon, UploadIcon } from "@/components/business-os/ui/icons";
import { Markdown } from "@/components/business-os/ui/markdown";
import { Sheet, useToast } from "@/components/business-os/ui/overlay";
import { Button, ButtonLink, Card, CardHead, EmptyState, Input, Notice, StatusPill } from "@/components/business-os/ui/primitives";
import { useBosLocale, useBosT } from "@/components/business-os/i18n-provider";
import {
  CHECKLIST_FOLDER,
  checklistGroupLabel,
  checklistItemTitle,
  checklistItemWhat,
  checklistItemWhere,
  checklistProgress,
  checklistRows,
  type ChecklistGroup,
  type ChecklistRow,
  type ChecklistState,
} from "@/lib/business-os/company/checklist";
import { upcomingDeadlines } from "@/lib/business-os/company/deadlines";
import type { CompanyChecklist, PickableFile } from "@/lib/business-os/company/load";
import { companyDatesFrom } from "@/lib/business-os/company/profile";
import { ACCEPTED_EXTENSIONS } from "@/lib/business-os/files/kinds";
import { formatDate } from "@/lib/business-os/workspace/format";

const STATE_TONE: Record<ChecklistState, "ok" | "bad" | "muted"> = {
  on_file: "ok",
  missing: "bad",
  not_due: "muted",
  optional: "muted",
};

function StatePill({ row }: { row: ChecklistRow }) {
  const t = useBosT();
  const locale = useBosLocale();
  const label =
    row.state === "not_due" && row.notBefore
      ? t("sections.checklist.states.notUntil", { date: formatDate(row.notBefore, undefined, locale) })
      : t(`sections.checklist.states.${row.state}`);
  return <StatusPill tone={STATE_TONE[row.state]} label={label} />;
}

/** The documents the company should hold, what is on file, and what it must file next. */
export function CompanyChecklistScreen({ checklist, today, canWrite, filesHref }: { checklist: CompanyChecklist | undefined; today: string; canWrite: boolean; filesHref: string }) {
  const router = useRouter();
  const toast = useToast();
  const t = useBosT();
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<ChecklistRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [picking, setPicking] = useState<ChecklistRow | null>(null);
  const [about, setAbout] = useState<ChecklistRow | null>(null);
  const [syncing, setSyncing] = useState(false);

  const ready = checklist && "filesByTag" in checklist ? checklist : null;
  const rows = useMemo(() => (ready ? checklistRows(ready.filesByTag, today) : []), [ready, today]);
  const groups = useMemo(() => {
    const map = new Map<ChecklistGroup, ChecklistRow[]>();
    for (const row of rows) map.set(row.group, [...(map.get(row.group) ?? []), row]);
    return [...map.entries()];
  }, [rows]);

  if (!ready) return <Notice tone="bad">{t("sections.checklist.loadError")}</Notice>;
  const progress = checklistProgress(rows);
  const dates = companyDatesFrom(ready.profile);
  const deadlines = upcomingDeadlines(dates, today, 8);

  function choose(row: ChecklistRow) {
    target.current = row;
    input.current?.click();
  }

  async function upload(file: File | undefined) {
    const row = target.current;
    if (!file || !row) return;
    setBusy(row.tag);
    setProblem(null);
    const error = await uploadDocument(file, { folder: CHECKLIST_FOLDER, tags: [row.tag] }, t);
    setBusy(null);
    if (error) {
      setProblem(`${row.title}: ${error}`);
      return;
    }
    toast(t("sections.checklist.toastOnFile", { title: checklistItemTitle(row.tag, t) }));
    router.refresh();
  }

  async function useExisting(file: PickableFile) {
    const row = picking;
    if (!row) return;
    if (file.tags.length >= 12) {
      setProblem(t("sections.checklist.tagLimit", { file: file.title }));
      setPicking(null);
      return;
    }
    setBusy(row.tag);
    setProblem(null);
    setPicking(null);
    const saved = await businessPost("/api/business-os/documents/update", { documentId: file.id, tags: [...file.tags, row.tag] });
    setBusy(null);
    if (!saved.ok) {
      setProblem(`${row.title}: ${explainUpload(saved.payload, t)}`);
      return;
    }
    toast(t("sections.checklist.toastOnFile", { title: checklistItemTitle(row.tag, t) }));
    router.refresh();
  }

  async function syncGuides() {
    setSyncing(true);
    const synced = await businessPost("/api/business-os/company/guides/sync", {});
    setSyncing(false);
    const result = resultRecord(synced.payload);
    if (!synced.ok || !result) {
      toast(t("sections.checklist.guidesToastFail"), "bad");
      return;
    }
    const skipped = Array.isArray(result.skipped) ? result.skipped : [];
    toast(
      t("sections.checklist.guidesToast", {
        created: Number(result.created ?? 0),
        updated: Number(result.updated ?? 0),
        unchanged: Number(result.unchanged ?? 0),
        skipped: skipped.length > 0 ? t("sections.checklist.guidesSkipped", { list: skipped.join(", ") }) : "",
      }),
    );
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      <input ref={input} type="file" hidden accept={ACCEPTED_EXTENSIONS.join(",")} onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }} />

      <Card pad>
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="bos-h3">{t("sections.checklist.progress", { onFile: progress.onFile, required: progress.required })}</h3>
            <div className="flex flex-wrap items-center gap-3">
              {canWrite ? (
                <Button size="sm" variant="ghost" onClick={syncGuides} disabled={syncing}>
                  {syncing ? t("sections.checklist.syncing") : t("sections.checklist.syncGuides")}
                </Button>
              ) : null}
              <a className="bos-caption bos-link" href={filesHref}>
                {t("sections.checklist.openFolder")}
              </a>
            </div>
          </div>
          <span className="bos-vault-bar" aria-hidden>
            <span style={{ width: progress.required > 0 ? `${(progress.onFile / progress.required) * 100}%` : "0%" }} />
          </span>
          <p className="bos-caption">{t("sections.checklist.intro")}</p>
        </div>
      </Card>

      {problem ? <Notice tone="bad">{problem}</Notice> : null}

      <div className="bos-checklist-top">
        <Card>
          <CardHead title={t("sections.checklist.fileNextTitle")} meta={t("sections.checklist.fileNextMeta")} />
          <ul className="bos-rows">
            {deadlines.map((item) => (
              <DeadlineRow key={item.id} item={item} today={today} />
            ))}
          </ul>
          {dates.vatStagger ? null : (
            <div className="p-4 pt-0">
              <Notice>{t("sections.checklist.vatMissing")}</Notice>
            </div>
          )}
        </Card>

        <CompanyProfileCard profile={ready.profile} canWrite={canWrite} />
      </div>

      <div className="bos-checklist-groups">
        {groups.map(([group, items]) => (
          <Card key={group}>
            <CardHead
              title={checklistGroupLabel(group, t)}
              meta={t("sections.checklist.groupMeta", { onFile: items.filter((row) => row.state === "on_file").length, total: items.length })}
            />
            <ul className="bos-rows">
              {items.map((row) => (
                <li key={row.tag} className="bos-check" data-state={row.state}>
                  <div className="bos-check__main">
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" className="bos-row__title bos-check__title" aria-haspopup="dialog" onClick={() => setAbout(row)}>
                        {checklistItemTitle(row.tag, t)}
                      </button>
                      <Button size="sm" variant="ghost" iconOnly aria-label={t("sections.checklist.about", { title: checklistItemTitle(row.tag, t) })} aria-haspopup="dialog" onClick={() => setAbout(row)}>
                        <InfoIcon size={16} />
                      </Button>
                      <StatePill row={row} />
                    </div>
                    <p className="bos-body">{checklistItemWhat(row.tag, t)}</p>
                    <p className="bos-caption">
                      {t("sections.checklist.wherePrefix")} {checklistItemWhere(row.tag, t)}
                    </p>
                    {row.files.length > 0 ? (
                      <p className="bos-caption">
                        {`${t("sections.checklist.onFile")} ${row.files.map((file) => file.title).join(", ")}`}
                      </p>
                    ) : null}
                  </div>
                  {canWrite ? (
                    <div className="bos-check__actions">
                      <Button size="sm" variant={row.state === "missing" ? "primary" : "secondary"} onClick={() => choose(row)} disabled={busy !== null}>
                        <UploadIcon size={16} />
                        {busy === row.tag ? t("sections.checklist.uploading") : row.files.length > 0 ? t("sections.checklist.addAnother") : t("sections.checklist.upload")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setPicking(row)} disabled={busy !== null}>
                        {t("sections.checklist.useFile")}
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>

      <FilePicker row={picking} files={ready.recent} onClose={() => setPicking(null)} onPick={useExisting} />

      <Sheet open={about !== null} onClose={() => setAbout(null)} title={about ? checklistItemTitle(about.tag, t) : ""} kind="dialog" size="wide">
        {about ? <Guide key={about.tag} row={about} /> : null}
      </Sheet>
    </div>
  );
}

/** What the document is and whether it is on file. The guide is fetched on open; its sections flow into two columns on a wide screen. */
function Guide({ row }: { row: ChecklistRow }) {
  const t = useBosT();
  const [guide, setGuide] = useState<{ markdown: string; noteTitle: string } | "missing" | "failed" | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const response = await businessGet(`/api/business-os/company/guide?tag=${encodeURIComponent(row.tag)}`).catch(() => null);
      const payload = response ? ((await response.json().catch(() => ({}))) as { result?: { markdown: string; noteTitle: string } }) : {};
      if (cancelled) return;
      setGuide(response?.ok && payload.result ? payload.result : response?.status === 404 ? "missing" : "failed");
    })();
    return () => {
      cancelled = true;
    };
  }, [row.tag]);

  const written = guide && typeof guide === "object" ? guide : null;
  return (
    <div className="bos-guide">
      <div className="bos-guide__state">
        <StatePill row={row} />
        <span className="bos-caption min-w-0 flex-1">
          {row.files.length > 0 ? `${t("sections.checklist.onFile")} ${row.files.map((file) => file.title).join(", ")}` : t("sections.checklist.nothingOnFile")}
        </span>
        <ButtonLink size="sm" variant="secondary" href={`/admin?section=notes${written ? `&noteTitle=${encodeURIComponent(written.noteTitle)}` : ""}`}>
          {t("sections.checklist.openNotes")}
        </ButtonLink>
      </div>
      {written ? (
        <div className="bos-guide__text">
          {written.markdown.split(/\n(?=## )/).map((section, index) => (
            <section key={index}>
              <Markdown>{section}</Markdown>
            </section>
          ))}
        </div>
      ) : guide === "missing" ? (
        <EmptyState icon={<DocumentIcon />} title={t("sections.checklist.guideMissingTitle")}>
          {checklistItemWhat(row.tag, t)} {t("sections.checklist.wherePrefix")} {checklistItemWhere(row.tag, t)}
        </EmptyState>
      ) : guide === "failed" ? (
        <Notice tone="bad">{t("sections.checklist.guideLoadFail")}</Notice>
      ) : (
        <p className="bos-caption">{t("sections.checklist.guideLoading")}</p>
      )}
    </div>
  );
}

function FilePicker({ row, files, onClose, onPick }: { row: ChecklistRow | null; files: PickableFile[]; onClose: () => void; onPick: (file: PickableFile) => void }) {
  const t = useBosT();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = files.filter((file) => !row || !file.tags.includes(row.tag)).filter((file) => !q || `${file.title} ${file.folder}`.toLowerCase().includes(q));
  return (
    <Sheet open={row !== null} onClose={onClose} title={row ? t("sections.checklist.pickerTitle", { title: checklistItemTitle(row.tag, t).toLowerCase() }) : ""}>
      <div className="flex flex-col gap-3">
        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("sections.checklist.filterPlaceholder")} aria-label={t("sections.checklist.filterLabel")} />
        {shown.length === 0 ? (
          <EmptyState icon={<DocumentIcon />} title={files.length === 0 ? t("sections.checklist.noFilesTitle") : t("sections.checklist.noMatchTitle")}>
            {t("sections.checklist.pickerEmpty")}
          </EmptyState>
        ) : (
          <ul className="bos-rows">
            {shown.slice(0, 100).map((file) => (
              <li key={file.id}>
                <button type="button" className="bos-row" onClick={() => onPick(file)}>
                  <span className="bos-row__main">
                    <span className="bos-row__title">{file.title}</span>
                    <span className="bos-caption">{file.folder || t("sections.checklist.allFiles")}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
