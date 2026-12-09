"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { hasProjectLogo, ProjectLogo } from "@/components/project-logo";
import { EntrySheet } from "@/components/business-os/admin/chrome";
import { toggleCompanyPanel } from "@/components/business-os/admin/company-panel";
import { openTaskQuickAdd } from "@/components/business-os/admin/tasks/quick-add-sheet";
import { commandItems, filterCommands, type CommandGroup, type CommandItem } from "@/components/business-os/admin/command-items";
import { sectionIcon } from "@/components/business-os/admin/nav-icons";
import { useBosT } from "@/components/business-os/i18n-provider";
import { ChevronRightIcon, SearchIcon, SparkIcon } from "@/components/business-os/ui/icons";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";

/** Any button can open the palette by dispatching this event; the palette itself lives once in the shell. */
export const PALETTE_EVENT = "bos:palette";

export function openPalette() {
  window.dispatchEvent(new Event(PALETTE_EVENT));
}

const GROUPS: CommandGroup[] = ["actions", "projects", "goto"];

type Projects = { slug: string; name: string }[];
type Categories = { code: string; name: string }[] | null;
type Row = CommandItem | { id: "ask"; group: "ask"; label: string; hint: string; href: string };

export function CommandPalette({ query, projects, categories, canWrite, isOwner = false }: { query: WorkspaceQuery; projects: Projects; categories: Categories; canWrite: boolean; isOwner?: boolean }) {
  const t = useBosT();
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const [entry, setEntry] = useState<"expense" | "manual_income" | null>(null);

  const items = useMemo(() => commandItems(query, canWrite, t, isOwner), [query, canWrite, t, isOwner]);
  const rows = useMemo<Row[]>(() => {
    const found = filterCommands(items, text);
    const grouped: Row[] = GROUPS.flatMap((group) => found.filter((item) => item.group === group));
    const typed = text.trim();
    if (typed) {
      const askHref = `${workspaceHref("/admin", query, { section: "ask", metric: null, ...(query.section === "project" ? { project: null } : {}) })}&q=${encodeURIComponent(typed)}`;
      grouped.push({ id: "ask", group: "ask", label: t("chrome.palette.ask", { text: typed }), hint: t("chrome.palette.askHint"), href: askHref });
    }
    return grouped;
  }, [items, text, query, t]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      // The note editor uses ⌘K for "insert link"; leave typing areas to their own shortcut.
      const target = event.target as HTMLElement | null;
      if (event.defaultPrevented || target?.closest("textarea, [contenteditable=''], [contenteditable='true'], .cm-editor")) return;
      event.preventDefault();
      setText("");
      setActive(0);
      setOpen((value) => !value);
    }
    const onOpen = () => {
      setText("");
      setActive(0);
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(PALETTE_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(PALETTE_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
  }, [open]);

  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function run(row: Row | undefined) {
    if (!row) return;
    if ("entry" in row && row.entry) {
      setOpen(false);
      setEntry(row.entry);
      return;
    }
    if ("action" in row && row.action === "task") {
      setOpen(false);
      openTaskQuickAdd({ project: query.project });
      return;
    }
    if ("panel" in row && row.panel === "company") {
      setOpen(false);
      toggleCompanyPanel();
      return;
    }
    if (row.href) window.location.assign(row.href);
    setOpen(false);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((index) => (rows.length === 0 ? 0 : (index + step + rows.length) % rows.length));
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(rows[active]);
    }
  }

  const optionId = (index: number) => `${listId}-${index}`;
  let index = -1;
  const sections = [...GROUPS, "ask" as const]
    .map((group) => ({ group, rows: rows.filter((row) => row.group === group) }))
    .filter((section) => section.rows.length > 0);

  return (
    <>
      <dialog
        ref={dialog}
        className="bos-cmdk"
        aria-label={t("chrome.palette.title")}
        onClose={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}
      >
        {open ? (
          <div className="bos-cmdk__panel">
            <div className="bos-cmdk__search">
              <SearchIcon size={18} />
              <input
                autoFocus
                className="bos-cmdk__input"
                placeholder={t("chrome.palette.placeholder")}
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  setActive(0);
                }}
                onKeyDown={onKeyDown}
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-activedescendant={rows.length ? optionId(active) : undefined}
                aria-autocomplete="list"
              />
              <kbd className="bos-kbd">esc</kbd>
            </div>
            <ul ref={list} id={listId} className="bos-cmdk__list" role="listbox" aria-label={t("chrome.palette.title")}>
              {sections.length === 0 ? <li className="bos-cmdk__empty">{t("chrome.palette.empty")}</li> : null}
              {sections.map((section) => (
                <li key={section.group} role="presentation">
                  <p className="bos-cmdk__group" aria-hidden>
                    {t(`chrome.palette.groups.${section.group}`)}
                  </p>
                  <ul role="group" aria-label={t(`chrome.palette.groups.${section.group}`)}>
                    {section.rows.map((row) => {
                      index += 1;
                      const mine = index;
                      return (
                        <li
                          key={row.id}
                          id={optionId(mine)}
                          data-index={mine}
                          role="option"
                          aria-selected={mine === active}
                          className="bos-cmdk__item"
                          onMouseMove={() => setActive(mine)}
                          onClick={() => run(row)}
                        >
                          <span className="bos-cmdk__icon" aria-hidden>
                            {row.group === "ask" ? (
                              <SparkIcon size={16} />
                            ) : "project" in row && row.project && hasProjectLogo(row.project) ? (
                              <ProjectLogo project={row.project} alt="" size={16} />
                            ) : (
                              sectionIcon(row.section, 16)
                            )}
                          </span>
                          <span className="bos-cmdk__text">
                            <span className="bos-cmdk__label">{row.label}</span>
                            <span className="bos-cmdk__hint">{row.hint}</span>
                          </span>
                          <ChevronRightIcon size={14} className="bos-cmdk__go" />
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ul>
            <p className="bos-cmdk__foot" aria-hidden>
              <span>
                <kbd className="bos-kbd">↑</kbd>
                <kbd className="bos-kbd">↓</kbd> {t("chrome.palette.move")}
              </span>
              <span>
                <kbd className="bos-kbd">↵</kbd> {t("chrome.palette.open")}
              </span>
            </p>
          </div>
        ) : null}
      </dialog>
      <EntrySheet kind={entry} onClose={() => setEntry(null)} projects={projects} categories={categories} project={query.project} />
    </>
  );
}

const noSubscribe = () => () => {};
const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);

/** The compact search field that opens the palette: in the sidebar, and as an icon in the phone page head. */
export function PaletteTrigger({ compact = false }: { compact?: boolean }) {
  const t = useBosT();
  const mac = useSyncExternalStore(noSubscribe, isMac, () => true);
  const shortcut = mac ? "⌘K" : "Ctrl K";
  return (
    <button type="button" className="bos-cmdk-trigger" data-compact={compact ? "" : undefined} onClick={openPalette} title={`${t("chrome.palette.search")} (${shortcut})`} aria-label={t("chrome.palette.search")} aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}>
      <SearchIcon size={16} />
      <span className="bos-cmdk-trigger__text">{t("chrome.palette.search")}</span>
      <kbd className="bos-kbd bos-cmdk-trigger__kbd">{shortcut}</kbd>
    </button>
  );
}
