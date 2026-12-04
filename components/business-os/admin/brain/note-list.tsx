"use client";

import { useEffect, useId, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { businessGet } from "@/components/business-os/business-post";
import { useBosLocale, useBosT } from "@/components/business-os/i18n-provider";
import type { BosTranslate } from "@/lib/business-os/t";
import { AudienceIcon, CalendarIcon, ChartIcon, CheckCircleIcon, ChevronDownIcon, ChevronRightIcon, CloseIcon, FilterIcon, FolderIcon, NoteIcon, PlusIcon, ProjectIcon, SearchIcon, SortIcon, UserIcon } from "@/components/business-os/ui/icons";
import { useFolderColors } from "@/components/business-os/admin/brain/folder-colors";
import { noteScopes, type NoteScope } from "@/components/business-os/admin/brain/notes-overview";
import { buildFolderTree, folderAncestors, folderColor, type FolderColors, type FolderNode } from "@/components/business-os/admin/brain/note-shared";
import { Popover, useSheetClose } from "@/components/business-os/ui/overlay";
import { Button, Card, EmptyState } from "@/components/business-os/ui/primitives";
import { DAILY_FOLDER, NOTE_TEMPLATES, dailyBody, dayStamp } from "@/lib/business-os/brain/templates";
import { noteKey } from "@/lib/business-os/brain/wikilinks";
import { relativeTime } from "@/lib/business-os/workspace/format";
import type { NoteLink, NoteMeta } from "@/lib/business-os/workspace/load";

export type NewNote = { title?: string; body?: string; folder?: string };

type Sort = "recent" | "title";
type Hit = { id: string; snippet: string | null };

/* Sort order, remembered per browser. */
const SORT_KEY = "bos-notes-sort";
const sortListeners = new Set<() => void>();
function readSort(): Sort {
  try {
    return window.localStorage.getItem(SORT_KEY) === "title" ? "title" : "recent";
  } catch {
    return "recent";
  }
}
function writeSort(sort: Sort) {
  try {
    window.localStorage.setItem(SORT_KEY, sort);
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
  sortListeners.forEach((listener) => listener());
}
function subscribeSort(listener: () => void) {
  sortListeners.add(listener);
  return () => sortListeners.delete(listener);
}

const TOP_TAGS = 8;

/** Server snippets mark hits as `<<word>>`; render those as <mark>. */
function Snippet({ text }: { text: string }) {
  const parts = text.split(/<<(.*?)>>/g);
  return <>{parts.map((part, index) => (index % 2 === 1 ? <mark key={index}>{part}</mark> : part))}</>;
}

function noteCountLabel(count: number, t: BosTranslate) {
  return count === 1 ? t("sections.notes.noteOne") : t("sections.notes.noteMany", { n: count });
}

function linkCountLabel(count: number, t: BosTranslate) {
  return count === 1 ? t("sections.notes.linkOne") : t("sections.notes.linkMany", { n: count });
}

const TEMPLATE_ICONS: Record<string, ReactNode> = {
  meeting: <AudienceIcon size={16} />,
  decision: <CheckCircleIcon size={16} />,
  contact: <UserIcon size={16} />,
  project: <ProjectIcon size={16} />,
  weekly: <ChartIcon size={16} />,
};

function StartItem({ icon, label, hint, onSelect }: { icon: ReactNode; label: string; hint: string; onSelect: () => void }) {
  return (
    <button type="button" role="menuitem" className="bos-menu-item bos-notes-start-item" onClick={onSelect}>
      <span className="bos-notes-start-item__icon">{icon}</span>
      <span className="bos-notes-start-item__text">
        <span className="bos-notes-start-item__label">{label}</span>
        <span className="bos-notes-start-item__hint">{hint}</span>
      </span>
    </button>
  );
}

/** Contents of the "Start a note" popover; closes it after a choice. */
function NewNoteOptions({ daily, onBlank, onDaily, onTemplate, t, locale }: { daily: boolean; onBlank: () => void; onDaily: () => void; onTemplate: (id: string) => void; t: BosTranslate; locale: string }) {
  const close = useSheetClose();
  const pick = (action: () => void) => () => {
    close();
    action();
  };
  const today = new Date().toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
  return (
    <div className="bos-notes-menu" role="menu" aria-label={t("brain.templates.startMenuAria")}>
      <StartItem icon={<PlusIcon size={16} />} label={t("brain.templates.blankLabel")} hint={t("brain.templates.blankHint")} onSelect={pick(onBlank)} />
      <StartItem
        icon={<CalendarIcon size={16} />}
        label={daily ? t("brain.templates.dailyOpenLabel") : t("brain.templates.dailyNewLabel")}
        hint={t("brain.templates.dailyHint", { date: today })}
        onSelect={pick(onDaily)}
      />
      <div className="bos-menu-sep" />
      <p className="bos-menu-label">{t("brain.templates.templatesHeading")}</p>
      {NOTE_TEMPLATES.map((template) => (
        <StartItem
          key={template.id}
          icon={TEMPLATE_ICONS[template.id] ?? <NoteIcon size={16} />}
          label={t(`brain.templates.${template.id}.label`)}
          hint={t(`brain.templates.${template.id}.description`)}
          onSelect={pick(() => onTemplate(template.id))}
        />
      ))}
    </div>
  );
}

function SortOptions({ sort, t }: { sort: Sort; t: BosTranslate }) {
  const close = useSheetClose();
  const options: [Sort, string][] = [
    ["recent", t("sections.notes.sortRecent")],
    ["title", t("sections.notes.sortTitleAz")],
  ];
  return (
    <div role="menu" aria-label={t("sections.notes.sortTitle")}>
      {options.map(([value, label]) => (
        <button
          key={value}
          type="button"
          role="menuitemradio"
          aria-checked={sort === value}
          className="bos-menu-item"
          onClick={() => {
            writeSort(value);
            close();
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

type RowProps = { selected: string | null; onSelect: (id: string) => void; hits: Hit[] | null; backlinks: Map<string, Set<string>>; pickedColors: FolderColors; t: BosTranslate };

function NoteRow({ note, showFolder, selected, onSelect, hits, backlinks, pickedColors, t }: RowProps & { note: NoteMeta; showFolder: boolean; t: BosTranslate }) {
  const snippet = hits?.find((item) => item.id === note.id)?.snippet;
  const from = backlinks.get(note.key);
  const linked = from ? from.size - (from.has(note.id) ? 1 : 0) : 0;
  const linkedLabel = linked > 0 ? t("sections.notes.linkedFrom", { label: noteCountLabel(linked, t) }) : "";
  return (
    <li>
      <button type="button" className="bos-note-item" aria-current={note.id === selected ? "true" : undefined} onClick={() => onSelect(note.id)}>
        <span className="bos-notes-row__head">
          <span className="bos-note-item__title">{note.title}</span>
          {linked > 0 ? (
            <span className="bos-notes-row__links" title={linkedLabel} aria-label={linkedLabel}>
              ← {linked}
            </span>
          ) : null}
        </span>
        <span className="bos-notes-row__meta">
          {showFolder && note.folder ? <span className="bos-folder-dot" style={{ background: folderColor(note.folder, pickedColors) }} aria-hidden="true" /> : null}
          <span className="bos-caption truncate">
            {showFolder && note.folder ? `${note.folder} · ` : ""}
            {relativeTime(note.updatedAt)}
          </span>
        </span>
        {snippet ? (
          <span className="bos-caption bos-snippet bos-notes-row__snippet">
            <Snippet text={snippet} />
          </span>
        ) : null}
        {note.tags.length > 0 ? (
          <span className="bos-notes-row__tags">
            {note.tags.slice(0, 3).map((tag) => (
              <span key={tag} className="bos-notes-row__tag">
                #{tag}
              </span>
            ))}
            {note.tags.length > 3 ? <span className="bos-caption">+{note.tags.length - 3}</span> : null}
          </span>
        ) : null}
      </button>
    </li>
  );
}

/** One folder level of the list: closed folders first, then the notes in it. */
function FolderTree({ node, open, onToggle, ...row }: RowProps & { node: FolderNode<NoteMeta>; open: Set<string>; onToggle: (path: string) => void }) {
  return (
    <>
      {node.folders.map((child) => {
        const expanded = open.has(child.path);
        return (
          <li key={child.path}>
            <button type="button" className="bos-notes-folder" aria-expanded={expanded} onClick={() => onToggle(child.path)}>
              {expanded ? <ChevronDownIcon size={14} /> : <ChevronRightIcon size={14} />}
              <FolderIcon size={16} style={{ color: folderColor(child.path, row.pickedColors) }} />
              <span className="bos-notes-folder__name">{child.name}</span>
              <span className="bos-notes-chip__count">{child.count}</span>
            </button>
            {expanded ? (
              <ul className="bos-notes-folder__items">
                <FolderTree node={child} open={open} onToggle={onToggle} {...row} />
              </ul>
            ) : null}
          </li>
        );
      })}
      {node.notes.map((note) => (
        <NoteRow key={note.id} note={note} showFolder={false} {...row} />
      ))}
    </>
  );
}

/** Left panel: search, filters, view switch, vault menu and the list of notes. */
export function NoteList({
  notes,
  links,
  selected,
  canWrite,
  view,
  onView,
  onSelect,
  onCreate,
  filter,
  onFilter,
  scope,
  onScope,
  vault,
}: {
  notes: NoteMeta[];
  links: NoteLink[];
  selected: string | null;
  canWrite: boolean;
  view: "note" | "graph";
  onView: (view: "note" | "graph") => void;
  onSelect: (id: string) => void;
  onCreate: (note?: NewNote) => void;
  /** Search text; lifted so the editor can filter by a tag. */
  filter: string;
  onFilter: (filter: string) => void;
  /** A list picked from the overview cards: notes edited this week, or notes with no links. */
  scope: NoteScope | null;
  onScope: (scope: NoteScope | null) => void;
  /** The vault import/export menu, rendered in the toolbar for writers. */
  vault: ReactNode;
}) {
  const t = useBosT();
  const locale = useBosLocale();
  const [pickedColors] = useFolderColors();
  const searchId = useId();
  const sort = useSyncExternalStore(subscribeSort, readSort, () => "recent" as Sort);
  const [folder, setFolder] = useState<string | null>(null);
  const [allTags, setAllTags] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [textHits, setTextHits] = useState<{ q: string; hits: Hit[] } | null>(null);
  // Folders start closed; the folder of the open note is opened so it stays in view.
  const folderOf = (id: string | null) => notes.find((note) => note.id === id)?.folder ?? "";
  const [openFolders, setOpenFolders] = useState(() => new Set(folderAncestors(folderOf(selected))));
  const [shownFor, setShownFor] = useState(selected);
  if (selected !== shownFor) {
    setShownFor(selected);
    const missing = folderAncestors(folderOf(selected)).filter((path) => !openFolders.has(path));
    if (missing.length > 0) setOpenFolders(new Set([...openFolders, ...missing]));
  }
  function toggleFolder(path: string) {
    setOpenFolders((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  const query = filter.trim().toLowerCase();
  const tagFilter = /^#\S+$/.test(query) ? query.slice(1) : null;
  const textQuery = tagFilter === null && query.length >= 3 ? query : "";
  // Hits from an older query are ignored rather than cleared.
  const hits = textHits && textHits.q === textQuery ? textHits.hits : null;

  useEffect(() => {
    if (!textQuery) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const response = await businessGet(`/api/business-os/notes/search?q=${encodeURIComponent(textQuery)}`, { signal: controller.signal }).catch(() => null);
      if (!response?.ok) return;
      const payload = (await response.json().catch(() => ({}))) as { result?: Hit[] };
      if (Array.isArray(payload.result)) setTextHits({ q: textQuery, hits: payload.result });
    }, 250);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [textQuery]);

  // "/" jumps to search unless the person is already typing somewhere.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      event.preventDefault();
      document.getElementById(searchId)?.focus();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [searchId]);

  const folders = useMemo(() => {
    const counts = new Map<string, number>();
    for (const note of notes) counts.set(note.folder, (counts.get(note.folder) ?? 0) + 1);
    return [...counts].sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)));
  }, [notes]);

  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const note of notes) for (const tag of new Set(note.tags.map((item) => item.toLowerCase()))) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return [...counts].sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
  }, [notes]);

  const backlinks = useMemo(() => {
    const from = new Map<string, Set<string>>();
    for (const link of links) {
      const set = from.get(link.toKey) ?? new Set<string>();
      set.add(link.from);
      from.set(link.toKey, set);
    }
    return from;
  }, [links]);

  const scoped = useMemo(() => (scope ? noteScopes(notes, links)[scope] : null), [scope, notes, links]);

  const visible = useMemo(() => {
    let list = folder === null ? notes : notes.filter((note) => note.folder === folder);
    if (scoped) list = list.filter((note) => scoped.has(note.id));
    if (tagFilter !== null) {
      list = list.filter((note) => note.tags.some((tag) => tag.toLowerCase() === tagFilter));
    } else if (query) {
      const ids = new Set((hits ?? []).map((hit) => hit.id));
      list = list.filter((note) => ids.has(note.id) || note.key.includes(query) || note.tags.some((tag) => tag.toLowerCase().includes(query)));
    }
    if (sort === "title") list = [...list].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" }));
    return list;
  }, [notes, folder, scoped, tagFilter, query, hits, sort]);

  const filtered = folder !== null || query !== "" || scope !== null;
  const tree = useMemo(() => buildFolderTree(visible), [visible]);
  const rowProps: RowProps = { selected, onSelect, hits, backlinks, pickedColors, t };
  const folderName = (name: string) => name || t("sections.notes.topLevel");

  function clear() {
    setFolder(null);
    onFilter("");
    onScope(null);
  }

  const dailyExists = notes.some((note) => note.key === noteKey(dayStamp(new Date())));

  function openDaily() {
    const day = dayStamp(new Date());
    const existing = notes.find((note) => note.key === noteKey(day));
    if (existing) onSelect(existing.id);
    else onCreate({ title: day, folder: DAILY_FOLDER, body: dailyBody(day) });
  }

  function createFromTemplate(id: string) {
    const template = NOTE_TEMPLATES.find((item) => item.id === id);
    if (!template) return;
    const day = dayStamp(new Date());
    onCreate({ title: template.title(day), folder: template.folder, body: template.body(day) });
  }

  const activeLabel = [
    scope !== null ? t(`sections.notes.overview.scope.${scope}`) : null,
    folder !== null ? t("sections.notes.filterInFolder", { name: folderName(folder) }) : null,
    tagFilter !== null ? t("sections.notes.filterTagged", { tag: tagFilter }) : query ? t("sections.notes.filterMatching", { q: filter.trim() }) : null,
  ]
    .filter(Boolean)
    .join(", ");

  const shownTags = allTags ? tags : tags.slice(0, TOP_TAGS);

  return (
    <aside className="bos-notes__list" aria-label={t("sections.notes.listAria")}>
      <div className="bos-notes-bar">
        <div className="bos-notes-search">
          <SearchIcon size={16} />
          <input
            id={searchId}
            className="bos-notes-search__input"
            type="search"
            aria-label={t("sections.notes.searchLabel")}
            aria-keyshortcuts="/"
            placeholder={t("sections.notes.searchPlaceholder")}
            autoComplete="off"
            spellCheck={false}
            value={filter}
            onChange={(event) => onFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && filter) {
                event.preventDefault();
                onFilter("");
              }
            }}
          />
          {filter ? (
            <button type="button" className="bos-notes-search__clear" aria-label={t("sections.notes.clearSearch")} onClick={() => {
              onFilter("");
              document.getElementById(searchId)?.focus();
            }}>
              <CloseIcon size={14} />
            </button>
          ) : (
            <kbd className="bos-notes-search__key" aria-hidden="true" title={t("sections.notes.searchShortcutTitle")}>
              /
            </kbd>
          )}
        </div>
        {canWrite ? (
          <div className="bos-notes-new">
            <button type="button" className="bos-notes-new__main" title={t("sections.notes.newBlankTitle")} onClick={() => onCreate()}>
              <PlusIcon size={16} />
              {t("sections.notes.newNote")}
            </button>
            <Popover label={<ChevronDownIcon size={14} />} title={t("sections.notes.startNoteTitle")} ariaLabel={t("sections.notes.startNoteAria")} variant="primary" iconOnly align="end" buttonClassName="bos-notes-new__more">
              <NewNoteOptions daily={dailyExists} onBlank={() => onCreate()} onDaily={openDaily} onTemplate={createFromTemplate} t={t} locale={locale} />
            </Popover>
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="bos-seg" role="tablist" aria-label={t("sections.notes.viewAria")}>
          <button type="button" role="tab" className="bos-seg__item" aria-selected={view === "note"} onClick={() => onView("note")}>
            {t("sections.notes.tabNotes")}
          </button>
          <button type="button" role="tab" className="bos-seg__item" aria-selected={view === "graph"} onClick={() => onView("graph")}>
            {t("sections.notes.tabGraph")}
          </button>
        </div>
        <span className="flex-1" />
        {notes.length > 1 ? (
          <Popover
            label={
              <>
                <SortIcon size={14} />
                {sort === "title" ? t("sections.notes.sortChipAz") : t("sections.notes.sortChipRecent")}
              </>
            }
            title={t("sections.notes.sortTitle")}
            ariaLabel={sort === "title" ? t("sections.notes.sortAriaTitle") : t("sections.notes.sortAriaRecent")}
            variant="ghost"
            size="sm"
            align="end"
          >
            <SortOptions sort={sort} t={t} />
          </Popover>
        ) : null}
        {canWrite ? vault : null}
      </div>

      {notes.length > 0 && (folders.length > 1 || tags.length > 0) ? (
        <details className="bos-notes-filters" open={filtersOpen} onToggle={(event) => setFiltersOpen(event.currentTarget.open)}>
          <summary className="bos-notes-filters__head">
            <FilterIcon size={14} />
            <span>{t("sections.notes.filters")}</span>
            {folder !== null || tagFilter !== null ? <span className="bos-notes-filters__on">{[folder, tagFilter].filter((value) => value !== null).length}</span> : null}
            <span className="bos-caption bos-notes-filters__sum">
              {[folders.length > 1 ? `${t("sections.notes.folders")} ${folders.length}` : null, tags.length > 0 ? `${t("sections.notes.tags")} ${tags.length}` : null].filter(Boolean).join(" · ")}
            </span>
            <ChevronDownIcon size={14} className="bos-acc__chev" />
          </summary>
          <div className="bos-notes-filters__body">
            {folders.length > 1 ? (
              <div className="bos-notes-filters__group">
                <p className="bos-notes-filters__label">{t("sections.notes.folders")}</p>
                <div className="bos-chips">
                  {folders.map(([name, count]) => (
                    <button key={name || "_top"} type="button" className="bos-chip bos-notes-chip" aria-pressed={folder === name} onClick={() => setFolder(folder === name ? null : name)}>
                      <span className="bos-folder-dot" style={{ background: folderColor(name, pickedColors) }} aria-hidden="true" />
                      {folderName(name)} <span className="bos-notes-chip__count">{count}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {tags.length > 0 ? (
              <div className="bos-notes-filters__group">
                <p className="bos-notes-filters__label">{t("sections.notes.tags")}</p>
                <div className="bos-chips">
                  {shownTags.map(([tag, count]) => (
                    <button key={tag} type="button" className="bos-chip bos-notes-chip" aria-pressed={tagFilter === tag} onClick={() => onFilter(tagFilter === tag ? "" : `#${tag}`)}>
                      #{tag} <span className="bos-notes-chip__count">{count}</span>
                    </button>
                  ))}
                  {tags.length > TOP_TAGS ? (
                    <button type="button" className="bos-notes-more" aria-expanded={allTags} onClick={() => setAllTags((value) => !value)}>
                      {allTags ? t("sections.notes.showFewer") : t("sections.notes.showAllTags", { n: tags.length })}
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </details>
      ) : null}

      {filtered ? (
        <div className="bos-notes-active">
          <span className="bos-caption min-w-0 flex-1 truncate">{t("sections.notes.showingActive", { label: activeLabel })}</span>
          <Button variant="ghost" size="sm" onClick={clear}>
            {t("sections.notes.clear")}
          </Button>
        </div>
      ) : null}

      {notes.length === 0 && canWrite ? (
        <div className="bos-notes-start">
          <button type="button" className="bos-notes-start__card" onClick={() => onCreate()}>
            <PlusIcon size={18} />
            <span>
              <strong>{t("sections.notes.firstNoteTitle")}</strong>
              <span className="bos-caption">{t("sections.notes.firstNoteBody")}</span>
            </span>
          </button>
          <button type="button" className="bos-notes-start__card" onClick={openDaily}>
            <CalendarIcon size={18} />
            <span>
              <strong>{t("sections.notes.dailyStartTitle")}</strong>
              <span className="bos-caption">{t("sections.notes.dailyStartBody")}</span>
            </span>
          </button>
          <div className="bos-notes-start__card" data-static="">
            <NoteIcon size={18} />
            <span>
              <strong>{t("sections.notes.obsidianTitle")}</strong>
              <span className="bos-caption">{t("sections.notes.obsidianBody")}</span>
            </span>
          </div>
        </div>
      ) : (
        <Card className="bos-notes__items">
          {notes.length === 0 ? (
            <EmptyState icon={<NoteIcon />} title={t("sections.notes.emptyTitle")}>
              {t("sections.notes.emptyBody")}
            </EmptyState>
          ) : visible.length === 0 ? (
            <EmptyState
              icon={<SearchIcon />}
              title={t("sections.notes.noMatchTitle")}
              action={
                <Button size="sm" onClick={clear}>
                  {t("sections.notes.clearFilters")}
                </Button>
              }
            >
              {t("sections.notes.nothingMatches", { label: activeLabel })}
            </EmptyState>
          ) : (
            <ul className="flex flex-col p-1">
              {filtered
                ? visible.map((note) => <NoteRow key={note.id} note={note} showFolder {...rowProps} />)
                : <FolderTree node={tree} open={openFolders} onToggle={toggleFolder} {...rowProps} />}
            </ul>
          )}
        </Card>
      )}
      <p className="bos-caption">
        {`${noteCountLabel(notes.length, t)} · ${linkCountLabel(links.length, t)}${filtered ? t("sections.notes.showingCount", { n: visible.length }) : ""}`}
      </p>
    </aside>
  );
}
