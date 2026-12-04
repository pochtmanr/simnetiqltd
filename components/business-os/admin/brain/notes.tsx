"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { NoteGraph, type GraphInput } from "@/components/business-os/admin/brain/graph";
import { NoteEditor } from "@/components/business-os/admin/brain/note-editor";
import { NoteList, NoteToolbar, type NewNote } from "@/components/business-os/admin/brain/note-list";
import { useFolderColors } from "@/components/business-os/admin/brain/folder-colors";
import { Crumbs, FolderTiles, FolderTree, NewFolderSheet, allFolders, folderCounts, parentOf } from "@/components/business-os/admin/sections/folder-ui";
import { NotesOverview, type NoteScope } from "@/components/business-os/admin/brain/notes-overview";
import { explainNoteError, folderColor } from "@/components/business-os/admin/brain/note-shared";
import { useBosT } from "@/components/business-os/i18n-provider";
import { VaultMenu } from "@/components/business-os/admin/brain/vault";
import { businessPost } from "@/components/business-os/business-post";
import { NoteIcon } from "@/components/business-os/ui/icons";
import { useIsMobile, useToast } from "@/components/business-os/ui/overlay";
import { Button, Card, EmptyState, Notice } from "@/components/business-os/ui/primitives";
import { uniqueTitle } from "@/lib/business-os/brain/templates";
import { normalizeFolder } from "@/lib/business-os/files/kinds";
import { noteKey, titleProblem } from "@/lib/business-os/brain/wikilinks";
import type { NoteLink, NoteMeta } from "@/lib/business-os/workspace/load";

function noteParam(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("note");
}

function rememberNote(id: string | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("note", id);
  else url.searchParams.delete("note");
  url.searchParams.delete("noteTitle");
  window.history.replaceState(window.history.state, "", url);
}

export function Notes({ rows, links: initialLinks, error, canWrite }: { rows: NoteMeta[]; links: NoteLink[]; error: string | null; canWrite: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const t = useBosT();
  const mobile = useIsMobile();
  const [notes, setNotes] = useState(rows);
  const [links, setLinks] = useState(initialLinks);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<"note" | "graph">("note");
  const [filter, setFilter] = useState("");
  const [scope, setScope] = useState<NoteScope | null>(null);
  const [folder, setFolderState] = useState("");
  const [madeFolders, setMadeFolders] = useState<string[]>([]);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [pickedColors] = useFolderColors();
  // Bumped after an import so the open editor reloads text the import may have replaced.
  const [reload, setReload] = useState(0);

  // A server refresh (after an import or rename) replaces the local copies.
  const [source, setSource] = useState({ rows, initialLinks });
  if (source.rows !== rows || source.initialLinks !== initialLinks) {
    setSource({ rows, initialLinks });
    setNotes(rows);
    setLinks(initialLinks);
  }
  const byKey = useMemo(() => new Map(notes.map((note) => [note.key, note])), [notes]);
  useEffect(() => {
    // `?noteTitle=` is how other pages link to a note they only know by title.
    const title = new URLSearchParams(window.location.search).get("noteTitle");
    // The folder lives in the URL too, like Files, so a link can open one.
    const wanted = normalizeFolder(new URLSearchParams(window.location.search).get("folder") ?? "");
    if (wanted) {
      setFolderState(wanted);
      setMadeFolders((list) => (list.includes(wanted) ? list : [...list, wanted]));
    }
    const id = noteParam() ?? (title ? byKey.get(noteKey(title))?.id : null);
    if (!id) return;
    // Read after hydration: the server render has no URL search params.
    setSelected(id);
    if (title) rememberNote(id);
    // Only on load: later changes to the notes must not reopen the linked note.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function setFolder(next: string) {
    setFolderState(next);
    setView("note");
    const url = new URL(window.location.href);
    if (next) url.searchParams.set("folder", next);
    else url.searchParams.delete("folder");
    window.history.replaceState(window.history.state, "", url);
  }

  const folders = useMemo(() => allFolders(notes, madeFolders), [notes, madeFolders]);
  const counts = useMemo(() => folderCounts(notes), [notes]);
  const children = folders.filter((item) => parentOf(item) === folder);
  const across = filter.trim() !== "" || scope !== null;

  const graphInput = useMemo<GraphInput>(() => ({ notes, links }), [notes, links]);

  const select = useCallback((id: string | null) => {
    setSelected(id);
    setView("note");
    rememberNote(id);
  }, []);

  /** Creates a note (title made unique, "Untitled" by default) and opens it. An existing note with an exact title match is opened instead when `openExisting` is set. */
  async function create(note: NewNote = {}, openExisting = false): Promise<string | null> {
    if (!canWrite) return null;
    const wanted = note.title?.trim() || "Untitled";
    const existing = byKey.get(noteKey(wanted));
    if (openExisting && existing) {
      select(existing.id);
      return existing.id;
    }
    const name = uniqueTitle(wanted, new Set(byKey.keys()));
    // A new note goes into the open folder unless a template names its own.
    const target = note.folder ?? folder;
    const response = await businessPost("/api/business-os/notes/save", {
      title: name,
      folder: target,
      body: note.body ?? "",
    });
    const result = response.payload.result as
      | {
          id?: string;
          title?: string;
          updatedAt?: string;
          tags?: string[];
          links?: string[];
        }
      | undefined;
    if (!response.ok || !result?.id) {
      toast(explainNoteError(response.payload, t), "bad");
      return null;
    }
    const id = result.id;
    const meta: NoteMeta = {
      id,
      title: result.title ?? name,
      key: noteKey(result.title ?? name),
      folder: target,
      tags: result.tags ?? [],
      documentId: null,
      updatedAt: result.updatedAt ?? new Date().toISOString(),
    };
    setNotes((list) => [meta, ...list]);
    if (result.links?.length)
      setLinks((list) => [
        ...list,
        ...(result.links ?? []).map((target) => ({
          from: id,
          toKey: noteKey(target),
        })),
      ]);
    select(id);
    return id;
  }

  /** Opens a note by title, creating it when a link points at a note that does not exist yet. */
  async function openTitle(title: string) {
    const existing = byKey.get(noteKey(title));
    if (existing) select(existing.id);
    else if (canWrite && !titleProblem(title)) await create({ title: title.trim() });
  }

  function applySaved(
    id: string,
    result: {
      title: string;
      updatedAt: string;
      tags: string[];
      links: string[];
    },
    folder: string,
  ) {
    setNotes((list) => {
      const rest = list.filter((note) => note.id !== id);
      const before = list.find((note) => note.id === id);
      return [
        {
          id,
          title: result.title,
          key: noteKey(result.title),
          folder,
          tags: result.tags,
          documentId: before?.documentId ?? null,
          updatedAt: result.updatedAt,
        },
        ...rest,
      ];
    });
    setLinks((list) => [...list.filter((link) => link.from !== id), ...result.links.map((target) => ({ from: id, toKey: noteKey(target) }))]);
  }

  async function remove(id: string) {
    const response = await businessPost("/api/business-os/notes/delete", {
      id,
    });
    if (!response.ok) {
      toast(explainNoteError(response.payload, t), "bad");
      return;
    }
    setNotes((list) => list.filter((note) => note.id !== id));
    setLinks((list) => list.filter((link) => link.from !== id));
    select(null);
    toast(t("sections.notes.deleted"));
  }

  if (error) return <Notice tone="bad">{t("sections.notes.unavailable")}</Notice>;

  const current = notes.find((note) => note.id === selected) ?? null;
  // Wide screens browse with the list across the page, then split list and note once one is open.
  const open = selected !== null || view === "graph";
  const showList = mobile ? !open : view === "note";
  const showMain = open;

  return (
    <div className="flex flex-col gap-4">
      {notes.length > 0 && showList ? <NotesOverview notes={notes} links={links} scope={scope} onScope={setScope} onOpen={select} /> : null}
      <div className="bos-files bos-notes-page" data-open={open ? "" : undefined}>
        <FolderTree
          folders={folders}
          current={folder}
          active={!across}
          rootLabel={t("sections.notes.allNotes")}
          ariaLabel={t("sections.notes.foldersAria")}
          counts={counts}
          color={(item) => folderColor(item, pickedColors)}
          onPick={(item) => {
            setFilter("");
            setScope(null);
            setFolder(item);
          }}
        />
        <div className="flex min-w-0 flex-col gap-4">
          {!mobile || showList ? (
            <NoteToolbar
              notes={notes}
              canWrite={canWrite}
              view={view}
              onView={setView}
              onCreate={(note) => void create(note, false)}
              onSelect={select}
              onNewFolder={() => setNewFolderOpen(true)}
              filter={filter}
              onFilter={setFilter}
              vault={<VaultMenu onImported={() => setReload((value) => value + 1)} />}
            />
          ) : null}
          {!across && showList ? <Crumbs folder={folder} rootLabel={t("sections.notes.allNotes")} ariaLabel={t("sections.notes.currentFolderAria")} onPick={setFolder} /> : null}
          {!across && showList && !open ? (
            <FolderTiles
              folders={children}
              title={t("sections.notes.folders")}
              color={(item) => folderColor(item, pickedColors)}
              meta={(item) => t(counts.get(item) === 1 ? "sections.notes.noteOne" : "sections.notes.noteMany", { n: counts.get(item) ?? 0 })}
              onPick={setFolder}
            />
          ) : null}
          <div className="bos-notes" data-split={showList && showMain ? "" : undefined}>
            {showList ? (
              <NoteList
                notes={notes}
                links={links}
                selected={selected}
                canWrite={canWrite}
                folder={folder}
                onSelect={select}
                onCreate={(note) => void create(note, false)}
                filter={filter}
                onFilter={setFilter}
                scope={scope}
                onScope={setScope}
              />
            ) : null}

            {showMain ? (
              <section className="flex min-w-0 flex-col gap-4">
                {view === "graph" ? (
                  <>
                    {mobile ? (
                      <Button variant="ghost" size="sm" onClick={() => setView("note")}>
                        {t("sections.notes.backToNotes")}
                      </Button>
                    ) : null}
                    <NoteGraph input={graphInput} current={selected} onOpen={(id, ghost) => (ghost ? void openTitle(ghost) : select(id))} />
                    <p className="bos-caption">{t("sections.notes.graphHint")}</p>
                  </>
                ) : current ? (
                  <NoteEditor
                    key={`${current.id}:${reload}`}
                    meta={current}
                    canWrite={canWrite}
                    allNotes={notes}
                    onCreate={(note) => void create(note)}
                    onTag={(tag) => {
                      setFilter(`#${tag}`);
                      if (mobile) select(null);
                    }}
                    backlinks={links.filter((link) => link.toKey === current.key && link.from !== current.id).flatMap((link) => notes.filter((note) => note.id === link.from))}
                    outgoing={links.filter((link) => link.from === current.id).map((link) => link.toKey)}
                    resolve={(title) => byKey.get(noteKey(title)) ?? null}
                    onOpenTitle={openTitle}
                    onOpen={select}
                    onBack={mobile ? () => select(null) : undefined}
                    onSaved={(result, folder) => {
                      applySaved(current.id, result, folder);
                      if (result.relinked > 0) {
                        toast(
                          result.relinked === 1
                            ? t("sections.notes.relinkedOne")
                            : t("sections.notes.relinkedMany", {
                                n: result.relinked,
                              }),
                        );
                        router.refresh();
                      }
                    }}
                    onDelete={() => remove(current.id)}
                  />
                ) : (
                  <Card>
                    <EmptyState icon={<NoteIcon />} title={t("sections.notes.missingTitle")}>
                      {t("sections.notes.missingBody")}
                    </EmptyState>
                  </Card>
                )}
              </section>
            ) : null}
          </div>
        </div>
      </div>
      <NewFolderSheet
        open={newFolderOpen}
        parent={folder}
        persistHint={t("sections.notes.folderPersistHint")}
        onClose={() => setNewFolderOpen(false)}
        onCreate={(path) => {
          setMadeFolders((list) => [...list, path]);
          setFolder(path);
          setNewFolderOpen(false);
        }}
      />
    </div>
  );
}
