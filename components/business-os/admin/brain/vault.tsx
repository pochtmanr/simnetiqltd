"use client";

import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { businessGet, businessPost } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import type { BosTranslate } from "@/lib/business-os/t";
import { DownloadIcon, FolderIcon, NoteIcon, UploadIcon } from "@/components/business-os/ui/icons";
import { Popover, Sheet, useSheetClose, useToast } from "@/components/business-os/ui/overlay";
import { Button, Checkbox, Notice } from "@/components/business-os/ui/primitives";
import { batchFiles, countInFolders, detectStripRoot, exportFileName, isNotePath, planImport, skipReason, type Skip, type VaultFile } from "@/lib/business-os/brain/vault";
import { folderFromPath, titleFromPath } from "@/lib/business-os/brain/wikilinks";

/** A picked file: its vault path, and how to read its text if it turns out to be a note. */
type Picked = { path: string; read: () => Promise<string> };

type Step =
  | { kind: "review"; notes: VaultFile[]; leftOut: number; duplicates: Skip[]; stripRoot: boolean }
  | { kind: "progress"; done: number; total: number }
  | { kind: "result"; created: number; updated: number; skipped: Skip[] };

const PREVIEW = 8;

function exportCountLabel(count: number, t: BosTranslate) {
  const word = count === 1 ? t("brain.vault.noteOne") : t("brain.vault.noteMany");
  return `${count.toLocaleString()} ${word}`;
}

function fromFile(file: File, path = file.webkitRelativePath || file.name): Picked {
  return { path, read: () => file.text() };
}

/** Every file entry in a zip; only notes are decompressed. */
async function fromZip(file: File): Promise<Picked[]> {
  const others: string[] = [];
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (entry) => {
      if (entry.name.endsWith("/")) return false;
      if (isNotePath(entry.name)) return true;
      others.push(entry.name);
      return false;
    },
  });
  const notes = Object.entries(entries).map(([path, bytes]) => ({ path, read: async () => strFromU8(bytes) }));
  return [...notes, ...others.map((path) => ({ path, read: async () => "" }))];
}

const isZip = (file: File) => /\.zip$/i.test(file.name);

/** Walks a dropped folder, keeping paths relative to the drop. Obsidian's settings and trash are not entered. */
async function fromEntry(entry: FileSystemEntry): Promise<Picked[]> {
  const path = entry.fullPath.replace(/^\//, "");
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    return isZip(file) ? fromZip(file) : [fromFile(file, path)];
  }
  if (/^(\.obsidian|\.trash)$/.test(entry.name)) return [];
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const children: FileSystemEntry[] = [];
  for (;;) {
    const page = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (page.length === 0) break;
    children.push(...page);
  }
  return (await Promise.all(children.map(fromEntry))).flat();
}

/** Vault menu: Obsidian folder, .zip or Markdown import through a review dialog, drag and drop, and .zip export. */
/** `onImported` runs after an import finishes, so an open note can reload the imported text. */
export function VaultMenu({ onImported }: { onImported?: () => void } = {}) {
  const router = useRouter();
  const toast = useToast();
  const t = useBosT();
  const [busy, setBusy] = useState<string | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [dragging, setDragging] = useState(false);
  const folderInput = useRef<HTMLInputElement>(null);
  const zipInput = useRef<HTMLInputElement>(null);
  const filesInput = useRef<HTMLInputElement>(null);

  async function review(load: () => Promise<Picked[]>) {
    setBusy(t("brain.vault.readingFiles"));
    try {
      const picked = await load();
      const plan = planImport(picked);
      if (plan.notes.length === 0) {
        toast(t("brain.vault.noMarkdown"), "bad");
        return;
      }
      const notes = await Promise.all(plan.notes.map(async (item) => ({ path: item.path, body: await item.read() })));
      setStep({ kind: "review", notes, leftOut: plan.leftOut, duplicates: plan.duplicates, stripRoot: detectStripRoot(notes.map((note) => note.path)) });
    } catch {
      toast(t("brain.vault.readFailed"), "bad");
    } finally {
      setBusy(null);
    }
  }

  async function runImport(notes: VaultFile[], stripRoot: boolean, duplicates: Skip[]) {
    let created = 0;
    let updated = 0;
    let done = 0;
    const skipped: Skip[] = [...duplicates];
    setStep({ kind: "progress", done, total: notes.length });
    for (const batch of batchFiles(notes)) {
      const response = await businessPost("/api/business-os/notes/import", { files: batch, stripRoot }).catch(() => null);
      const result = response?.payload.result as { created?: number; updated?: number; skipped?: Skip[] } | undefined;
      if (!response?.ok || !result) skipped.push(...batch.map((file) => ({ path: file.path, reason: "upload_failed" })));
      else {
        created += result.created ?? 0;
        updated += result.updated ?? 0;
        skipped.push(...(result.skipped ?? []));
      }
      done += batch.length;
      setStep({ kind: "progress", done, total: notes.length });
    }
    setStep({ kind: "result", created, updated, skipped });
  }

  function finish() {
    setStep(null);
    onImported?.();
    router.refresh();
  }

  function onPicked(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length === 0) return;
    void review(async () => (picked.length === 1 && isZip(picked[0]) ? fromZip(picked[0]) : picked.map((file) => fromFile(file))));
  }

  // Drag and drop anywhere on the page while the menu is mounted (writers on the notes page only).
  const stepOpen = step !== null;
  useEffect(() => {
    if (stepOpen) return;
    let depth = 0;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
    function onEnter(event: DragEvent) {
      if (!hasFiles(event)) return;
      depth += 1;
      setDragging(true);
    }
    function onOver(event: DragEvent) {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
    }
    function onLeave(event: DragEvent) {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    }
    function onDrop(event: DragEvent) {
      if (!hasFiles(event) || !event.dataTransfer) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      // Entries must be taken synchronously; the DataTransfer is emptied once this handler returns.
      const entries = Array.from(event.dataTransfer.items)
        .map((item) => item.webkitGetAsEntry?.())
        .filter((entry): entry is FileSystemEntry => Boolean(entry));
      const files = Array.from(event.dataTransfer.files);
      void review(async () => {
        if (entries.length > 0) return (await Promise.all(entries.map(fromEntry))).flat();
        return (await Promise.all(files.map((file) => (isZip(file) ? fromZip(file) : [fromFile(file)])))).flat();
      });
    }
    document.addEventListener("dragenter", onEnter);
    document.addEventListener("dragover", onOver);
    document.addEventListener("dragleave", onLeave);
    document.addEventListener("drop", onDrop);
    return () => {
      document.removeEventListener("dragenter", onEnter);
      document.removeEventListener("dragover", onOver);
      document.removeEventListener("dragleave", onLeave);
      document.removeEventListener("drop", onDrop);
      setDragging(false);
    };
    // review is recreated each render but only reads stable setters and toast.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepOpen]);

  async function exportVault() {
    setBusy(t("brain.vault.preparingExport"));
    try {
      const archive: Record<string, Uint8Array> = {};
      let count = 0;
      let offset: number | null = 0;
      while (offset !== null) {
        const response = await businessGet(`/api/business-os/notes/export?offset=${offset}`);
        const payload = (await response.json().catch(() => ({}))) as { result?: { notes: { title: string; folder: string; body: string }[]; next: number | null } };
        if (!response.ok || !payload.result) throw new Error("export_failed");
        for (const note of payload.result.notes) archive[`Business OS/${note.folder ? `${note.folder}/` : ""}${note.title}.md`] = strToU8(note.body);
        count += payload.result.notes.length;
        setBusy(t("brain.vault.preparingExportCount", { count: exportCountLabel(count, t) }));
        offset = payload.result.next;
      }
      if (count === 0) {
        toast(t("brain.vault.nothingToExport"));
        return;
      }
      const blob = new Blob([zipSync(archive) as BlobPart], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = exportFileName(new Date());
      anchor.click();
      URL.revokeObjectURL(url);
      toast(t("brain.vault.exported", { count: exportCountLabel(count, t) }));
    } catch {
      toast(t("brain.vault.exportFailed"), "bad");
    } finally {
      setBusy(null);
    }
  }

  const importing = step?.kind === "progress";
  return (
    <>
      <Popover title={t("brain.vault.title")} align="end" variant="ghost" size="sm" label={<>{t("brain.vault.title")}</>}>
        <div className="bos-vault-menu flex flex-col" role="menu">
          <VaultItem icon={<FolderIcon size={16} />} label={t("brain.vault.importFolder")} hint={t("brain.vault.importFolderHint")} onSelect={() => folderInput.current?.click()} />
          <VaultItem icon={<UploadIcon size={16} />} label={t("brain.vault.importZip")} hint={t("brain.vault.importZipHint")} onSelect={() => zipInput.current?.click()} />
          <VaultItem icon={<NoteIcon size={16} />} label={t("brain.vault.importMd")} hint={t("brain.vault.importMdHint")} onSelect={() => filesInput.current?.click()} />
          <div className="bos-menu-sep" />
          <VaultItem icon={<DownloadIcon size={16} />} label={t("brain.vault.exportAll")} hint={t("brain.vault.exportAllHint")} onSelect={() => void exportVault()} />
        </div>
      </Popover>
      <input ref={folderInput} type="file" hidden multiple onChange={onPicked} {...({ webkitdirectory: "", directory: "" } as Record<string, string>)} />
      <input ref={zipInput} type="file" hidden accept=".zip,application/zip" onChange={onPicked} />
      <input ref={filesInput} type="file" hidden multiple accept=".md,.markdown,text/markdown" onChange={onPicked} />
      {busy ? (
        <div className="basis-full">
          <Notice>{busy}</Notice>
        </div>
      ) : null}
      {dragging ? (
        <div className="bos-vault-drop" aria-hidden>
          <div className="bos-vault-drop__box">
            <UploadIcon size={28} />
            <strong>{t("brain.vault.dropTitle")}</strong>
            <span className="bos-caption">{t("brain.vault.dropHint")}</span>
          </div>
        </div>
      ) : null}
      <Sheet
        open={stepOpen}
        onClose={() => {
          if (importing) return;
          if (step?.kind === "result") finish();
          else setStep(null);
        }}
        title={step?.kind === "result" ? t("brain.vault.sheetDone") : step?.kind === "progress" ? t("brain.vault.sheetImporting") : t("brain.vault.sheetImport")}
        footer={
          step?.kind === "review" ? (
            <>
              <Button onClick={() => setStep(null)}>{t("common.cancel")}</Button>
              <Button variant="primary" onClick={() => void runImport(step.notes, step.stripRoot, step.duplicates)}>
                {t("brain.vault.importBtn", { count: exportCountLabel(step.notes.length, t) })}
              </Button>
            </>
          ) : step?.kind === "result" ? (
            <Button variant="primary" onClick={finish}>
              {t("brain.vault.done")}
            </Button>
          ) : null
        }
      >
        {step?.kind === "review" ? <Review step={step} onStripRoot={(stripRoot) => setStep({ ...step, stripRoot })} t={t} /> : null}
        {step?.kind === "progress" ? <Progress done={step.done} total={step.total} t={t} /> : null}
        {step?.kind === "result" ? <Result step={step} t={t} /> : null}
      </Sheet>
    </>
  );
}

function VaultItem({ icon, label, hint, onSelect }: { icon: ReactNode; label: string; hint: string; onSelect: () => void }) {
  const close = useSheetClose();
  return (
    <button
      type="button"
      role="menuitem"
      className="bos-menu-item bos-vault-item"
      onClick={() => {
        close();
        onSelect();
      }}
    >
      {icon}
      <span className="bos-vault-item__text">
        <span>{label}</span>
        <span className="bos-caption">{hint}</span>
      </span>
    </button>
  );
}

function Review({ step, onStripRoot, t }: { step: Extract<Step, { kind: "review" }>; onStripRoot: (value: boolean) => void; t: BosTranslate }) {
  const paths = step.notes.map((note) => note.path);
  const inFolders = countInFolders(paths, step.stripRoot);
  const nested = paths.some((path) => path.includes("/"));
  const example = paths.find((path) => path.split("/").length >= 3);
  const exampleText = example
    ? t("brain.vault.stripExample", { path: example, folder: folderFromPath(example, true) })
    : t("brain.vault.stripExampleDefault");
  return (
    <div className="bos-vault">
      <ul className="bos-vault-stats">
        <li>
          <strong>{step.notes.length === 1 ? t("brain.vault.foundOne") : t("brain.vault.foundMany", { n: step.notes.length })}</strong>
        </li>
        {inFolders > 0 ? (
          <li>
            <strong>{t("brain.vault.willFolder", { n: inFolders.toLocaleString() })}</strong>
          </li>
        ) : null}
        {step.leftOut > 0 ? (
          <li>
            <strong>{t("brain.vault.leftOut", { n: step.leftOut })}</strong>
          </li>
        ) : null}
        {step.duplicates.length > 0 ? (
          <li>
            <strong>{t("brain.vault.dupSkipped", { n: step.duplicates.length })}</strong>
          </li>
        ) : null}
      </ul>
      <p className="bos-body">{t("brain.vault.importExplain")}</p>
      {nested ? <Checkbox label={t("brain.vault.stripRootLabel", { example: exampleText })} checked={step.stripRoot} onChange={(event) => onStripRoot(event.target.checked)} /> : null}
      <div>
        <h3 className="bos-vault-heading">{t("brain.vault.previewHeading")}</h3>
        <ul className="bos-vault-list">
          {step.notes.slice(0, PREVIEW).map((note) => {
            const folder = folderFromPath(note.path, step.stripRoot);
            return (
              <li key={note.path}>
                <span className="bos-vault-list__path">{note.path}</span>
                <span className="bos-vault-list__to">
                  → {titleFromPath(note.path)}
                  {folder ? <span className="bos-caption"> {t("brain.vault.inFolder", { folder })}</span> : null}
                </span>
              </li>
            );
          })}
        </ul>
        {step.notes.length > PREVIEW ? (
          <p className="bos-caption">
            {t("brain.vault.andMore", {
              count:
                step.notes.length - PREVIEW === 1
                  ? `1 ${t("brain.vault.moreNoteOne")}`
                  : `${step.notes.length - PREVIEW} ${t("brain.vault.moreNoteMany")}`,
            })}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Progress({ done, total, t }: { done: number; total: number; t: BosTranslate }) {
  const percent = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="bos-vault">
      <p className="bos-body" aria-live="polite">
        {t("brain.vault.importingProgress", { done: done.toLocaleString(), total: total.toLocaleString() })}
      </p>
      <div
        className="bos-vault-bar"
        role="progressbar"
        aria-label={t("brain.vault.progressAria")}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-valuetext={t("brain.vault.progressVal", { done, total })}
      >
        <span style={{ width: `${percent}%` }} />
      </div>
      <p className="bos-caption">{t("brain.vault.keepOpen")}</p>
    </div>
  );
}

function Result({ step, t }: { step: Extract<Step, { kind: "result" }>; t: BosTranslate }) {
  return (
    <div className="bos-vault">
      <dl className="bos-vault-result">
        <div>
          <dt>{t("brain.vault.resultNew")}</dt>
          <dd>{step.created.toLocaleString()}</dd>
        </div>
        <div>
          <dt>{t("brain.vault.resultUpdated")}</dt>
          <dd>{step.updated.toLocaleString()}</dd>
        </div>
        <div data-tone={step.skipped.length ? "bad" : undefined}>
          <dt>{t("brain.vault.resultSkipped")}</dt>
          <dd>{step.skipped.length.toLocaleString()}</dd>
        </div>
      </dl>
      {step.skipped.length > 0 ? (
        <details className="bos-vault-skipped">
          <summary>{step.skipped.length === 1 ? t("brain.vault.seeSkippedOne") : t("brain.vault.seeSkippedMany", { n: step.skipped.length })}</summary>
          <ul className="bos-vault-list">
            {step.skipped.map((item, index) => (
              <li key={`${item.path}-${index}`}>
                <span className="bos-vault-list__path">{item.path || t("brain.vault.noName")}</span>
                <span className="bos-caption">{skipReason(item.reason, t)}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <p className="bos-body">{t("brain.vault.allImported")}</p>
      )}
    </div>
  );
}
