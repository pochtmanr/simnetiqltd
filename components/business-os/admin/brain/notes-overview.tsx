"use client";

import { useMemo } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { ClockIcon, TriangleIcon } from "@/components/business-os/ui/icons";
import type { NoteLink, NoteMeta } from "@/lib/business-os/workspace/load";
import { relativeTime } from "@/lib/business-os/workspace/format";

/** Lists the note list can narrow to from the toolbar chips. */
export type NoteScope = "recent" | "unlinked";

const WEEK_MS = 7 * 86_400_000;

/** Notes edited in the last 7 days, and notes with no link in or out. */
export function noteScopes(notes: NoteMeta[], links: NoteLink[], now = Date.now()): Record<NoteScope, Set<string>> {
  const linked = new Set<string>();
  const byKey = new Map(notes.map((note) => [note.key, note.id]));
  for (const link of links) {
    const target = byKey.get(link.toKey);
    if (target && target !== link.from) {
      linked.add(link.from);
      linked.add(target);
    }
  }
  return {
    recent: new Set(notes.filter((note) => now - new Date(note.updatedAt).getTime() < WEEK_MS).map((note) => note.id)),
    unlinked: new Set(notes.filter((note) => !linked.has(note.id)).map((note) => note.id)),
  };
}

/** One toolbar over the note list: two chips that narrow it, then the last few notes edited. No stat cards: the space goes to the notes. */
export function NotesOverview({
  notes,
  links,
  scope,
  onScope,
  onOpen,
}: {
  notes: NoteMeta[];
  links: NoteLink[];
  scope: NoteScope | null;
  onScope: (scope: NoteScope | null) => void;
  onOpen: (id: string) => void;
}) {
  const t = useBosT();
  const scopes = useMemo(() => noteScopes(notes, links), [notes, links]);
  const recent = useMemo(() => [...notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5), [notes]);
  const toggle = (next: NoteScope) => onScope(scope === next ? null : next);

  return (
    <div className="bos-overview__recent" role="toolbar" aria-label={t("sections.notes.overview.toolbar")}>
      <button type="button" className="bos-chip" aria-pressed={scope === "recent"} onClick={() => toggle("recent")}>
        <ClockIcon size={14} />
        {t("sections.notes.overview.filterRecent")}
        <span className="bos-chip__count">{scopes.recent.size}</span>
      </button>
      <button type="button" className="bos-chip" aria-pressed={scope === "unlinked"} onClick={() => toggle("unlinked")} title={t("sections.notes.overview.unlinkedHint")}>
        <TriangleIcon size={14} />
        {t("sections.notes.overview.filterUnlinked")}
        <span className="bos-chip__count">{scopes.unlinked.size}</span>
      </button>
      {recent.length > 1 ? (
        <>
          <span className="bos-overview__sep" aria-hidden />
          <span className="bos-label">{t("sections.notes.overview.recentlyEdited")}</span>
          {recent.map((note) => (
            <button key={note.id} type="button" className="bos-chip" onClick={() => onOpen(note.id)} title={note.folder ? `${note.folder}/${note.title}` : note.title}>
              <span className="truncate">{note.title}</span>
              <span className="bos-chip__count">{relativeTime(note.updatedAt, undefined, t)}</span>
            </button>
          ))}
        </>
      ) : null}
    </div>
  );
}
