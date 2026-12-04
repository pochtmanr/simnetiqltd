"use client";

import { useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CompanyInfoCard } from "@/components/business-os/admin/sections/company-card";
import { DrivePanel } from "@/components/business-os/admin/sections/drive";
import { FilesOverview, inScope, scopeLabel, type FileScope } from "@/components/business-os/admin/sections/files-overview";
import { explainUpload, uploadDocument } from "@/components/business-os/admin/upload";
import { useBosT } from "@/components/business-os/i18n-provider";
import type { BosTranslate } from "@/lib/business-os/t";
import { businessGet, businessPost } from "@/components/business-os/business-post";
import { DataTable, type TableColumn } from "@/components/business-os/ui/data-table";
import { DocumentIcon, FolderIcon, ImageIcon, PlusIcon, SearchIcon, TrashIcon, UploadIcon } from "@/components/business-os/ui/icons";
import { Sheet, useIsMobile, useToast } from "@/components/business-os/ui/overlay";
import { Button, Card, CardHead, EmptyState, Field, Input, KeyValues, Notice, Select, StatusPill } from "@/components/business-os/ui/primitives";
import { ACCEPTED_EXTENSIONS, formatBytes, kindOf, normalizeFolder, parseTags } from "@/lib/business-os/files/kinds";
import { formatQuotaBytes, STORAGE_QUOTA_BYTES, type StorageUsage } from "@/lib/business-os/files/quota";
import { safeNoteTitle } from "@/lib/business-os/brain/prepare";
import { formatDate, humanize } from "@/lib/business-os/workspace/format";
import type { DocumentRow } from "@/lib/business-os/workspace/load";

type Projects = { slug: string; name: string }[];
type UploadState = { key: string; name: string; status: "hashing" | "uploading" | "verifying" | "done" | "failed"; progress: number; error?: string };
type SearchHit = { id: string; snippet: string | null };

const PARALLEL_UPLOADS = 3;

function parentOf(folder: string): string {
  const cut = folder.lastIndexOf("/");
  return cut < 0 ? "" : folder.slice(0, cut);
}

function leafOf(folder: string): string {
  return folder.slice(folder.lastIndexOf("/") + 1);
}

/** Every folder that holds a file, plus all of their ancestors, plus folders made this session. */
function allFolders(rows: DocumentRow[], extra: string[]): string[] {
  const set = new Set<string>();
  for (const folder of [...rows.map((row) => row.folder), ...extra]) {
    let current = folder;
    while (current) {
      set.add(current);
      current = parentOf(current);
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}

function FileGlyph({ mime }: { mime: string | null }) {
  return kindOf(mime) === "image" ? <ImageIcon size={16} /> : <DocumentIcon size={16} />;
}

/** Renders a search snippet, highlighting the terms the database wrapped in << >>. */
function Snippet({ text }: { text: string }) {
  const parts = text.split(/(<<.*?>>)/g);
  return (
    <span className="bos-caption bos-snippet">
      {parts.map((part, index) => (part.startsWith("<<") && part.endsWith(">>") ? <mark key={index}>{part.slice(2, -2)}</mark> : <span key={index}>{part}</span>))}
    </span>
  );
}

function StorageUsageBar({ usedBytes, quotaBytes, fileCount, t }: { usedBytes: number; quotaBytes: number; fileCount: number | null; t: BosTranslate }) {
  const usagePct = Math.min(100, Math.round((usedBytes / quotaBytes) * 100));
  return (
    <div className="bos-usage" aria-label={t("sections.files.storage")}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{t("sections.files.storage")}</span>
        <span className="bos-caption bos-num">
          {formatQuotaBytes(usedBytes)} / {formatQuotaBytes(quotaBytes)}
          {fileCount !== null ? t("sections.files.fileCount", { n: fileCount }) : null}
        </span>
      </div>
      <div className="bos-usage__track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={usagePct}>
        <div className="bos-usage__fill" style={{ width: `${usagePct}%` }} data-warn={usagePct >= 80 ? "" : undefined} data-full={usagePct >= 100 ? "" : undefined} />
      </div>
    </div>
  );
}

function uploadStatusLabel(status: UploadState["status"], t: BosTranslate): string {
  if (status === "hashing") return t("sections.files.statusPreparing");
  if (status === "uploading") return t("sections.files.statusUploading");
  if (status === "verifying") return t("sections.files.statusChecking");
  if (status === "done") return t("sections.files.statusStored");
  return t("sections.files.statusFailed");
}

export function Files({ rows, error, projects, canWrite, limit }: { rows: DocumentRow[]; error: string | null; projects: Projects; canWrite: boolean; limit: number }) {
  const router = useRouter();
  const toast = useToast();
  const t = useBosT();
  const [folder, setFolderState] = useState("");
  const [madeFolders, setMadeFolders] = useState<string[]>([]);
  const [queue, setQueue] = useState<UploadState[]>([]);
  const [over, setOver] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selected, setSelected] = useState<DocumentRow | null>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [panel, setPanel] = useState<"files" | "connectors">("files");
  const [scope, setScope] = useState<FileScope | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // The folder lives in the URL so other screens can link straight into one.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    // Google sends the owner back here with the outcome, which the Drive panel shows.
    if (params.has("drive")) setPanel("connectors");
    const wanted = normalizeFolder(params.get("folder") ?? "");
    if (!wanted) return;
    setFolderState(wanted);
    // An empty folder has no files to build the tree from, so keep it listed.
    setMadeFolders((list) => (list.includes(wanted) ? list : [...list, wanted]));
  }, []);

  function setFolder(next: string) {
    setFolderState(next);
    const url = new URL(window.location.href);
    if (next) url.searchParams.set("folder", next);
    else url.searchParams.delete("folder");
    window.history.replaceState(window.history.state, "", url);
  }

  useEffect(() => {
    const controller = new AbortController();
    async function loadUsage() {
      try {
        const response = await businessGet("/api/business-os/documents/usage", { signal: controller.signal });
        const payload = (await response.json().catch(() => ({}))) as { result?: StorageUsage };
        if (response.ok && payload.result) setUsage(payload.result);
      } catch {
        if (!controller.signal.aborted) setUsage(null);
      }
    }
    void loadUsage();
    return () => controller.abort();
  }, [rows]);

  const folders = useMemo(() => allFolders(rows, madeFolders), [rows, madeFolders]);
  const [counts, sizes] = useMemo(() => {
    const count = new Map<string, number>();
    const size = new Map<string, number>();
    for (const row of rows) {
      let current = row.folder;
      count.set("", (count.get("") ?? 0) + 1);
      while (current) {
        count.set(current, (count.get(current) ?? 0) + 1);
        size.set(current, (size.get(current) ?? 0) + (row.byteSize ?? 0));
        current = parentOf(current);
      }
    }
    return [count, size];
  }, [rows]);
  const children = folders.filter((item) => parentOf(item) === folder);
  const byId = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const searching = hits !== null;
  // "All files" means every file, newest first, like a drive's home; a folder lists only what sits directly in it.
  const base = searching ? hits.flatMap((hit) => byId.get(hit.id) ?? []) : scope || folder === "" ? rows : rows.filter((row) => row.folder === folder);
  const visible = scope ? base.filter((row) => inScope(row, scope)) : base;
  const across = searching || scope !== null;
  // Lists drawn from more than one folder show where each file lives.
  const mixed = across || folder === "";
  const snippets = useMemo(() => new Map((hits ?? []).map((hit) => [hit.id, hit.snippet])), [hits]);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setHits(null);
      setSearchError(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await businessGet(`/api/business-os/documents/search?q=${encodeURIComponent(q)}`, { signal: controller.signal });
        const payload = (await response.json().catch(() => ({}))) as { result?: { id: string; snippet: string | null }[]; error?: string };
        if (!response.ok || !Array.isArray(payload.result)) {
          setSearchError(t("sections.files.searchUnavailable"));
          return;
        }
        setSearchError(null);
        setHits(payload.result.map((hit) => ({ id: hit.id, snippet: hit.snippet && /<<.*>>/.test(hit.snippet) ? hit.snippet : null })));
      } catch {
        if (!controller.signal.aborted) setSearchError(t("sections.files.searchUnavailable"));
      }
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  function patch(key: string, next: Partial<UploadState>) {
    setQueue((list) => list.map((item) => (item.key === key ? { ...item, ...next } : item)));
  }

  async function uploadOne(file: File, key: string, target: string): Promise<boolean> {
    const error = await uploadDocument(file, { folder: target }, t, (stage) => patch(key, stage));
    patch(key, error ? { status: "failed", error } : { status: "done" });
    return !error;
  }

  async function upload(files: File[]) {
    if (!canWrite || files.length === 0) return;
    const target = folder;
    const batch = files.map((file, index) => ({ file, key: `${Date.now()}-${index}-${file.name}` }));
    setQueue((list) => [...list.filter((item) => item.status !== "done"), ...batch.map(({ file, key }) => ({ key, name: file.name, status: "hashing" as const, progress: 0 }))]);
    let next = 0;
    let stored = 0;
    async function worker() {
      while (next < batch.length) {
        const item = batch[next++];
        try {
          if (await uploadOne(item.file, item.key, target)) stored += 1;
        } catch {
          patch(item.key, { status: "failed", error: t("sections.files.uploadFailedGeneric") });
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(PARALLEL_UPLOADS, batch.length) }, worker));
    if (stored > 0) {
      toast(stored === 1 ? t("sections.files.uploadedOne") : t("sections.files.uploadedMany", { n: stored }));
      router.refresh();
    }
    if (stored < batch.length) toast(t("sections.files.uploadFailedMany", { failed: batch.length - stored, total: batch.length }), "bad");
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setOver(false);
    void upload(Array.from(event.dataTransfer.files));
  }

  const columns: TableColumn<DocumentRow>[] = [
    {
      id: "title",
      header: t("sections.files.colName"),
      sortValue: (row) => row.title.toLowerCase(),
      cell: (row) => (
        <span className="inline-flex min-w-0 items-start gap-2">
          <span className="mt-0.5 text-[var(--color-text-dim)]">
            <FileGlyph mime={row.mimeType} />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">{row.title}</span>
            {searching && snippets.get(row.id) ? <Snippet text={snippets.get(row.id) ?? ""} /> : null}
            {mixed && row.folder ? (
              <span className="bos-caption inline-flex items-center gap-1">
                <FolderIcon size={12} />
                {row.folder}
              </span>
            ) : null}
          </span>
        </span>
      ),
    },
    { id: "type", header: t("sections.files.colType"), wide: true, sortValue: (row) => row.mimeType ?? "", cell: (row) => <span className="bos-caption">{humanize(kindOf(row.mimeType) ?? "file")}</span> },
    { id: "size", header: t("sections.files.colSize"), align: "end", wide: true, sortValue: (row) => row.byteSize ?? 0, cell: (row) => <span className="bos-caption bos-num">{formatBytes(row.byteSize)}</span> },
    {
      id: "added",
      header: t("sections.files.colAdded"),
      align: "end",
      sortValue: (row) => row.createdAt,
      cell: (row) =>
        row.uploadStatus === "stored" || row.origin === "source" ? (
          <span className="bos-caption">{formatDate(row.createdAt)}</span>
        ) : (
          <StatusPill status="pending" label={t("sections.files.incomplete")} />
        ),
    },
  ];

  const crumbs = folder ? folder.split("/") : [];
  const usedBytes = usage?.usedBytes ?? rows.reduce((sum, row) => sum + (row.byteSize ?? 0), 0);
  const quotaBytes = usage?.quotaBytes ?? STORAGE_QUOTA_BYTES;

  if (error) {
    return (
      <div className="bos-files-layout flex flex-col gap-4">
        <CompanyInfoCard />
        <Notice tone="bad">{t("sections.files.unavailable")}</Notice>
      </div>
    );
  }

  return (
    <div className="bos-files-layout flex flex-col gap-4">
      {/* First on phones, folded until tapped; on wide screens CSS moves it to the side column. */}
      <CompanyInfoCard />
      {rows.length > 0 ? (
        <FilesOverview
          rows={rows}
          projects={projects}
          folderCount={folders.length}
          usedBytes={usedBytes}
          quotaBytes={quotaBytes}
          fileCount={usage?.fileCount ?? null}
          scope={scope}
          onScope={(next) => {
            setScope(next);
            setPanel("files");
          }}
        />
      ) : null}

      <div className="bos-files">
        <nav className="bos-files__tree" aria-label={t("sections.files.foldersAria")}>
          <button
            type="button"
            className="bos-folder"
            aria-current={panel === "files" && folder === "" && !across ? "true" : undefined}
            onClick={() => {
              setPanel("files");
              setScope(null);
              setFolder("");
            }}
          >
            <FolderIcon size={16} />
            <span className="bos-folder__name">{t("sections.files.allFiles")}</span>
            <span className="bos-folder__count">{counts.get("") ?? 0}</span>
          </button>
          {folders.map((item) => (
            <button
              key={item}
              type="button"
              className="bos-folder"
              style={{ paddingInlineStart: `${10 + 14 * item.split("/").length}px` }}
              aria-current={panel === "files" && folder === item && !across ? "true" : undefined}
              onClick={() => {
                setPanel("files");
                setQuery("");
                setScope(null);
                setFolder(item);
              }}
            >
              <FolderIcon size={16} />
              <span className="bos-folder__name">{leafOf(item)}</span>
              <span className="bos-folder__count">{counts.get(item) ?? 0}</span>
            </button>
          ))}
          <button type="button" className="bos-folder bos-folder--sep" aria-current={panel === "connectors" ? "true" : undefined} onClick={() => setPanel("connectors")}>
            <FolderIcon size={16} />
            <span className="bos-folder__name">{t("sections.files.connectors")}</span>
          </button>
        </nav>

        {panel === "connectors" ? (
          <div className="flex min-w-0 flex-col gap-4">
            <Button type="button" variant="ghost" className="bos-files__alt self-start" onClick={() => setPanel("files")}>
              {t("sections.files.backToFiles")}
            </Button>
            <DrivePanel folder={folder} canWrite={canWrite} onImported={() => router.refresh()} />
          </div>
        ) : (
          <div
            className="bos-drop flex min-w-0 flex-col gap-4"
            data-over={over ? "" : undefined}
            onDragOver={(event) => {
              if (!canWrite) return;
              event.preventDefault();
              setOver(true);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
            }}
            onDrop={onDrop}
          >
            {rows.length === 0 ? <StorageUsageBar usedBytes={usedBytes} quotaBytes={quotaBytes} fileCount={usage?.fileCount ?? null} t={t} /> : null}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[12rem] flex-1">
                <span className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-[var(--color-text-dim)]">
                  <SearchIcon size={16} />
                </span>
                <Input
                  type="search"
                  aria-label={t("sections.files.searchLabel")}
                  placeholder={t("sections.files.searchPlaceholder")}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="!ps-9"
                />
              </div>
              <Button type="button" variant="ghost" className="bos-files__alt" onClick={() => setPanel("connectors")}>
                {t("sections.files.connectors")}
              </Button>
              {canWrite ? (
                <>
                  <Button onClick={() => setNewFolderOpen(true)}>
                    <PlusIcon size={16} />
                    {t("sections.files.folderBtn")}
                  </Button>
                  <Button variant="primary" onClick={() => input.current?.click()}>
                    <UploadIcon size={16} />
                    {t("common.upload")}
                  </Button>
                  <input
                    ref={input}
                    type="file"
                    multiple
                    hidden
                    accept={ACCEPTED_EXTENSIONS.join(",")}
                    onChange={(event) => {
                      void upload(Array.from(event.target.files ?? []));
                      event.target.value = "";
                    }}
                  />
                </>
              ) : null}
            </div>

            {searchError ? <Notice tone="warn">{searchError}</Notice> : null}

            {scope ? (
              <div className="bos-notes-active">
                <span className="bos-caption min-w-0 flex-1 truncate">{t("sections.files.overview.showing", { label: scopeLabel(scope, projects, t), n: visible.length })}</span>
                <Button variant="ghost" size="sm" onClick={() => setScope(null)}>
                  {t("sections.notes.clear")}
                </Button>
              </div>
            ) : null}

            {!across ? (
              <div className="bos-crumbs" aria-label={t("sections.files.currentFolderAria")}>
                <button type="button" aria-current={folder === "" ? "true" : undefined} onClick={() => setFolder("")}>
                  {t("sections.files.allFiles")}
                </button>
                {crumbs.map((part, index) => {
                  const path = crumbs.slice(0, index + 1).join("/");
                  return (
                    <span key={path} className="inline-flex items-center gap-1">
                      <span className="bos-caption">/</span>
                      <button type="button" aria-current={path === folder ? "true" : undefined} onClick={() => setFolder(path)}>
                        {part}
                      </button>
                    </span>
                  );
                })}
              </div>
            ) : null}

            {queue.length > 0 ? (
              <Card>
                <CardHead
                  title={t("sections.files.uploadsTitle")}
                  actions={
                    queue.every((item) => item.status === "done" || item.status === "failed") ? (
                      <button type="button" className="bos-caption bos-link" onClick={() => setQueue([])}>
                        {t("sections.notes.clear")}
                      </button>
                    ) : null
                  }
                />
                <ul className="bos-queue">
                  {queue.map((item) => (
                    <li key={item.key} className="bos-queue__item">
                      <span className="bos-queue__name" title={item.error ?? item.name}>
                        {item.name}
                        {item.error ? <span className="bos-caption block whitespace-normal">{item.error}</span> : null}
                      </span>
                      {item.status === "uploading" ? <span className="bos-caption bos-num">{Math.round(item.progress * 100)}%</span> : null}
                      <StatusPill
                        tone={item.status === "done" ? "ok" : item.status === "failed" ? "bad" : "info"}
                        label={uploadStatusLabel(item.status, t)}
                      />
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}

            {!across && children.length > 0 ? (
              <section className="flex flex-col gap-2" aria-label={t("sections.files.foldersTitle")}>
                <p className="bos-label">{t("sections.files.foldersTitle")}</p>
                <ul className="bos-ftiles">
                  {children.map((item) => (
                    <li key={item}>
                      <button type="button" className="bos-ftile" onClick={() => setFolder(item)}>
                        <span className="bos-ftile__icon" aria-hidden>
                          <FolderIcon size={26} />
                        </span>
                        <span className="bos-ftile__name" title={leafOf(item)}>
                          {leafOf(item)}
                        </span>
                        <span className="bos-caption">
                          {t(counts.get(item) === 1 ? "sections.files.folderMetaOne" : "sections.files.folderMeta", { n: counts.get(item) ?? 0, size: formatBytes(sizes.get(item) ?? 0) })}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {!across && children.length > 0 && visible.length > 0 ? <p className="bos-label">{folder === "" ? t("sections.files.recentTitle") : t("sections.files.filesTitle")}</p> : null}

            {!across && children.length > 0 && visible.length === 0 ? null : (
            <Card className="overflow-hidden">
              <DataTable
                label={searching ? t("sections.files.searchResults") : t("sections.files.tableLabel")}
                rows={visible}
                columns={columns}
                rowKey={(row) => row.id}
                initialSort={searching ? undefined : { id: "added", desc: true }}
                onRowClick={setSelected}
                mobileRow={(row) => ({
                  title: row.title,
                  caption: `${mixed && row.folder ? `${row.folder} · ` : ""}${humanize(kindOf(row.mimeType) ?? "file")} · ${formatBytes(row.byteSize)} · ${formatDate(row.createdAt)}`,
                  badge: row.uploadStatus === "stored" || row.origin === "source" ? undefined : <StatusPill status="pending" label={t("sections.files.incomplete")} />,
                })}
                empty={
                  searching ? (
                    <EmptyState icon={<SearchIcon />} title={t("sections.files.noMatchesTitle")}>
                      {t("sections.files.noMatchesBody")}
                    </EmptyState>
                  ) : (
                    <EmptyState
                      icon={<FolderIcon />}
                      title={scope ? t("sections.files.overview.noneInScope") : folder ? t("sections.files.emptyFolderTitle") : t("sections.files.emptyTitle")}
                      action={
                        scope ? (
                          <Button size="sm" onClick={() => setScope(null)}>
                            {t("sections.notes.clear")}
                          </Button>
                        ) : canWrite ? (
                          <span className="flex flex-wrap justify-center gap-2">
                            <Button size="sm" variant="primary" onClick={() => input.current?.click()}>
                              <UploadIcon size={14} />
                              {t("common.upload")}
                            </Button>
                            {!folder ? (
                              <Button size="sm" onClick={() => setPanel("connectors")}>
                                {t("sections.files.overview.fromDrive")}
                              </Button>
                            ) : null}
                          </span>
                        ) : undefined
                      }
                    >
                      {scope ? null : canWrite ? t("sections.files.emptyBodyWrite") : t("sections.files.emptyBodyRead")}
                    </EmptyState>
                  )
                }
              />
            </Card>
            )}
            {rows.length >= limit ? <p className="bos-caption">{t("sections.files.newestLimit", { limit })}</p> : null}
          </div>
        )}

        <NewFolderSheet
          open={newFolderOpen}
          parent={folder}
          onClose={() => setNewFolderOpen(false)}
          onCreate={(path) => {
            setMadeFolders((list) => [...list, path]);
            setFolder(path);
            setNewFolderOpen(false);
          }}
        />
        <FileSheet
          key={selected?.id ?? "none"}
          row={selected}
          folders={folders}
          projects={projects}
          canWrite={canWrite}
          onClose={() => setSelected(null)}
          onChanged={() => {
            setSelected(null);
            router.refresh();
          }}
        />
      </div>
    </div>
  );
}

function NewFolderSheet({ open, parent, onClose, onCreate }: { open: boolean; parent: string; onClose: () => void; onCreate: (path: string) => void }) {
  const t = useBosT();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const path = normalizeFolder(parent ? `${parent}/${name}` : name);
    if (!path || !name.trim()) {
      setError(t("sections.files.upload.errors.folder_invalid"));
      return;
    }
    setName("");
    setError(null);
    onCreate(path);
  }
  return (
    <Sheet open={open} onClose={onClose} title={t("sections.files.newFolderTitle")} kind="dialog">
      <form className="bos-form" onSubmit={submit}>
        <Field
          label={t("sections.files.folderNameLabel")}
          htmlFor="folder-name"
          hint={parent ? t("sections.files.folderInsideHint", { parent }) : t("sections.files.folderTopHint")}
          error={error}
        >
          <Input id="folder-name" value={name} onChange={(event) => setName(event.target.value)} autoFocus maxLength={60} />
        </Field>
        <p className="bos-caption">{t("sections.files.folderPersistHint")}</p>
        <Button type="submit" variant="primary" block>
          {t("sections.files.create")}
        </Button>
      </form>
    </Sheet>
  );
}

type Preview = { status: "loading" } | { status: "ready"; url: string; text?: string } | { status: "none"; reason?: string };

const PREVIEW_TEXT_BYTES = 200 * 1024;

/** The start of a text file, without downloading the rest of a large one. */
async function readStart(url: string): Promise<string | null> {
  const response = await fetch(url);
  if (!response.ok || !response.body) return null;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  while (size < PREVIEW_TEXT_BYTES) {
    const { done, value } = await reader.read();
    if (done) return text;
    size += value.byteLength;
    text += decoder.decode(value, { stream: true });
  }
  void reader.cancel();
  return `${text}\n…`;
}

/** Inline preview of a stored file. Mounted once per opened file, so the one-minute link is requested once. */
function FilePreview({ row, mobile, fallbackAction }: { row: DocumentRow; mobile: boolean; fallbackAction: ReactNode }) {
  const t = useBosT();
  const previewFailed = t("sections.files.previewFailed");
  const kind = kindOf(row.mimeType);
  // Phone webviews cannot render a PDF inline.
  const previewable = row.origin === "central" && row.uploadStatus === "stored" && (kind === "image" || kind === "text" || (kind === "pdf" && !mobile));
  const [preview, setPreview] = useState<Preview>(previewable ? { status: "loading" } : { status: "none" });
  const requested = useRef(false);

  useEffect(() => {
    if (!previewable || requested.current) return;
    requested.current = true;
    void (async () => {
      try {
        const response = await businessPost("/api/business-os/documents/file", { documentId: row.id, preview: true });
        const url = typeof response.payload.url === "string" ? response.payload.url : null;
        if (!response.ok || !url) {
          setPreview({ status: "none", reason: explainUpload(response.payload, t) });
          return;
        }
        if (kind !== "text") {
          setPreview({ status: "ready", url });
          return;
        }
        const text = await readStart(url);
        setPreview(text === null ? { status: "none", reason: previewFailed } : { status: "ready", url, text });
      } catch {
        setPreview({ status: "none", reason: previewFailed });
      }
    })();
  }, [previewable, kind, row.id]);

  const shown: Preview = previewable ? preview : { status: "none" };
  return (
    <div className="bos-file-preview" data-empty={shown.status === "none" ? "" : undefined}>
      {shown.status === "loading" ? (
        <span className="bos-caption">{t("sections.files.previewLoading")}</span>
      ) : shown.status === "none" ? (
        <EmptyState icon={<FileGlyph mime={row.mimeType} />} title={shown.reason ?? t("sections.files.previewNone")} action={fallbackAction} />
      ) : shown.text !== undefined ? (
        <pre>{shown.text}</pre>
      ) : kind === "image" ? (
        // eslint-disable-next-line @next/next/no-img-element -- a one-minute signed link, not an optimizable asset
        <img src={shown.url} alt={row.title} onError={() => setPreview({ status: "none", reason: previewFailed })} />
      ) : (
        <iframe src={shown.url} title={row.title} />
      )}
    </div>
  );
}

function FileSheet({
  row,
  folders,
  projects,
  canWrite,
  onClose,
  onChanged,
}: {
  row: DocumentRow | null;
  folders: string[];
  projects: Projects;
  canWrite: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const t = useBosT();
  const mobile = useIsMobile();
  const [pending, setPending] = useState<"save" | "delete" | "open" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const editable = canWrite && row?.origin === "central";
  const stored = row?.uploadStatus === "stored";

  async function open(preview: boolean) {
    if (!row) return;
    // Open the window during the click so Safari does not block it, then point it at the signed link.
    const popup = window.open("", "_blank");
    setPending("open");
    const response = await businessPost("/api/business-os/documents/file", { documentId: row.id, preview, name: row.title });
    setPending(null);
    const url = typeof response.payload.url === "string" ? response.payload.url : null;
    if (!response.ok || !url) {
      popup?.close();
      setError(explainUpload(response.payload, t));
      return;
    }
    if (popup) popup.location.href = url;
    else window.location.assign(url);
  }

  async function makeNote() {
    if (!row) return;
    setPending("open");
    setError(null);
    const title = safeNoteTitle(row.title);
    const body = `${row.summary ? `${row.summary}\n\n` : ""}${row.tags.map((tag) => `#${tag}`).join(" ")}\n`;
    const response = await businessPost("/api/business-os/notes/save", { title, folder: row.folder, body, documentId: row.id });
    setPending(null);
    const id = (response.payload.result as { id?: string } | undefined)?.id;
    if (!response.ok || !id) {
      setError(
        response.payload.error === "note_title_taken" ? t("sections.files.noteTitleTaken", { title }) : explainUpload(response.payload, t),
      );
      return;
    }
    window.location.assign(`/admin?section=notes&note=${id}`);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!row) return;
    const form = new FormData(event.currentTarget);
    const tags = parseTags(String(form.get("tags") ?? ""));
    if (tags === null) {
      setError(t("sections.files.upload.errors.tag_invalid"));
      return;
    }
    setPending("save");
    setError(null);
    const response = await businessPost("/api/business-os/documents/update", {
      documentId: row.id,
      title: String(form.get("title") ?? ""),
      folder: String(form.get("folder") ?? ""),
      tags,
      vendor: String(form.get("vendor") ?? ""),
      category: String(form.get("category") ?? ""),
      project: String(form.get("project") ?? ""),
      documentOn: String(form.get("documentOn") ?? ""),
    });
    setPending(null);
    if (!response.ok) {
      setError(explainUpload(response.payload, t));
      return;
    }
    toast(t("sections.files.fileUpdated"));
    onChanged();
  }

  async function remove() {
    if (!row) return;
    setPending("delete");
    setError(null);
    const response = await businessPost("/api/business-os/documents/delete", { documentId: row.id }, { confirm: `Delete ${row.title}` });
    setPending(null);
    if (!response.ok) {
      setError(explainUpload(response.payload, t));
      setConfirmDelete(false);
      return;
    }
    toast(t("sections.files.fileDeleted"));
    onChanged();
  }

  let body: ReactNode = null;
  if (row) {
    // Word and Excel files cannot be shown in a browser tab, so they only download.
    const kind = kindOf(row.mimeType);
    const viewable = kind === "pdf" || kind === "image" || kind === "text";
    const downloadButton = stored ? (
      <Button onClick={() => open(false)} disabled={pending !== null}>
        {t("sections.files.download")}
      </Button>
    ) : null;
    const openButton = stored && viewable ? (
      <Button onClick={() => open(true)} disabled={pending !== null}>
        {t("sections.files.open")}
      </Button>
    ) : null;
    body = (
      <div className="bos-file-view">
        <FilePreview key={row.id} row={row} mobile={mobile} fallbackAction={openButton ?? downloadButton} />
        <div className="bos-file-view__side">
          {error ? <Notice tone="bad">{error}</Notice> : null}
          {row.origin === "source" ? <Notice>{t("sections.files.sourceReadOnly")}</Notice> : null}
          {!stored && row.origin === "central" ? <Notice tone="warn">{t("sections.files.uploadIncomplete")}</Notice> : null}
          {stored ? (
            <div className="flex flex-wrap gap-2">
              {openButton}
              {downloadButton}
              {editable ? (
                <Button variant="ghost" onClick={() => void makeNote()} disabled={pending !== null}>
                  {t("sections.files.makeNote")}
                </Button>
              ) : null}
            </div>
          ) : null}
          {row.summary ? <p className="bos-body">{row.summary}</p> : null}
          <KeyValues
            rows={[
              [t("sections.files.type"), humanize(kindOf(row.mimeType) ?? "file")],
              [t("sections.files.size"), formatBytes(row.byteSize)],
              [t("sections.files.added"), formatDate(row.createdAt)],
            ]}
          />
          {editable ? (
            <form className="bos-form" onSubmit={save}>
              <Field label={t("sections.files.nameLabel")} htmlFor="file-title">
                <Input id="file-title" name="title" defaultValue={row.title} required maxLength={160} />
              </Field>
              <Field label={t("sections.files.folderLabel")} htmlFor="file-folder" hint={t("sections.files.folderHint")}>
                <Input id="file-folder" name="folder" defaultValue={row.folder} list="file-folders" maxLength={200} />
                <datalist id="file-folders">
                  {folders.map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
              </Field>
              <Field label={t("sections.files.tagsLabel")} htmlFor="file-tags" hint={t("sections.files.tagsHint")}>
                <Input id="file-tags" name="tags" defaultValue={row.tags.join(", ")} />
              </Field>
              <div className="bos-form__grid">
                <Field label={t("sections.files.vendor")} htmlFor="file-vendor">
                  <Input id="file-vendor" name="vendor" defaultValue={row.vendor ?? ""} maxLength={200} />
                </Field>
                <Field label={t("sections.files.category")} htmlFor="file-category">
                  <Input id="file-category" name="category" defaultValue={row.category ?? ""} maxLength={80} />
                </Field>
                <Field label={t("sections.files.project")} htmlFor="file-project">
                  <Select id="file-project" name="project" defaultValue={row.projectSlug ?? ""}>
                    <option value="">{t("sections.files.companyWide")}</option>
                    {projects.map((project) => (
                      <option key={project.slug} value={project.slug}>
                        {project.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t("sections.files.documentDate")} htmlFor="file-date">
                  <Input id="file-date" name="documentOn" type="date" defaultValue={row.documentOn ?? ""} />
                </Field>
              </div>
              <Button type="submit" variant="primary" disabled={pending !== null}>
                {pending === "save" ? t("sections.files.saving") : t("sections.files.save")}
              </Button>
            </form>
          ) : (
            <KeyValues
              rows={[
                [t("sections.files.folderLabel"), row.folder || t("sections.notes.topLevel")],
                [t("sections.files.tagsLabel"), row.tags.length ? row.tags.join(", ") : "—"],
                [t("sections.files.vendor"), row.vendor ?? "—"],
                [t("sections.files.project"), row.projectSlug ?? t("sections.files.companyWide")],
              ]}
            />
          )}
          {editable ? (
            confirmDelete ? (
              <div className="bos-file-view__danger flex flex-wrap items-center gap-2">
                <span className="bos-caption flex-1">{t("sections.files.deleteConfirm")}</span>
                <Button onClick={() => setConfirmDelete(false)} disabled={pending !== null}>
                  {t("common.cancel")}
                </Button>
                <Button variant="danger" onClick={remove} disabled={pending !== null}>
                  {pending === "delete" ? t("sections.files.deleting") : t("common.delete")}
                </Button>
              </div>
            ) : (
              <div className="bos-file-view__danger">
                <Button variant="ghost" onClick={() => setConfirmDelete(true)}>
                  <TrashIcon size={16} />
                  {t("sections.files.deleteFile")}
                </Button>
              </div>
            )
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <Sheet open={row !== null} onClose={onClose} title={row?.title ?? t("sections.files.fileSheetTitle")} kind={mobile ? "sheet" : "dialog"} size="wide">
      {body}
    </Sheet>
  );
}
