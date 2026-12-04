"use client";

import { useMemo } from "react";
import { KpiCard } from "@/components/business-os/admin/parts";
import { useBosT } from "@/components/business-os/i18n-provider";
import { ClockIcon, NoteIcon, SourcesIcon, TriangleIcon } from "@/components/business-os/ui/icons";
import type { NoteLink, NoteMeta } from "@/lib/business-os/workspace/load";
import { relativeTime } from "@/lib/business-os/workspace/format";

/** Lists the note list can narrow to from the overview cards. */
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

/** Counts across the notebook, with cards that narrow the list and the last few notes edited. */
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
  const keys = useMemo(() => new Set(notes.map((note) => note.key)), [notes]);
  const recent = useMemo(() => [...notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5), [notes]);
  const folders = new Set(notes.map((note) => note.folder)).size;
  const unresolved = new Set(links.filter((link) => !keys.has(link.toKey)).map((link) => link.toKey)).size;
  const toggle = (next: NoteScope) => onScope(scope === next ? null : next);

  return (
    <div className="bos-overview">
      <div className="bos-kpis bos-overview__kpis">
        {/* Totals repeat the count under the list, so phones keep only the cards that filter. */}
        <div className="bos-kpi-secondary">
          <KpiCard label={t("sections.notes.overview.notes")} icon={<NoteIcon />} value={String(notes.length)} caption={t("sections.notes.overview.folders", { n: folders })} t={t} />
        </div>
        <KpiCard
          label={t("sections.notes.overview.recent")}
          icon={<ClockIcon />}
          value={String(scopes.recent.size)}
          caption={recent[0] ? t("sections.notes.overview.lastEdit", { when: relativeTime(recent[0].updatedAt, undefined, t) }) : undefined}
          onClick={() => toggle("recent")}
          pressed={scope === "recent"}
          t={t}
        />
        <div className="bos-kpi-secondary">
          <KpiCard
            label={t("sections.notes.overview.links")}
            icon={<SourcesIcon />}
            value={String(links.length)}
            delta={unresolved ? { text: t("sections.notes.overview.unresolved", { n: unresolved }), tone: "muted" } : null}
            caption={t("sections.notes.overview.linksCaption")}
            t={t}
          />
        </div>
        <KpiCard
          label={t("sections.notes.overview.unlinked")}
          icon={<TriangleIcon />}
          value={String(scopes.unlinked.size)}
          caption={t("sections.notes.overview.unlinkedCaption")}
          onClick={() => toggle("unlinked")}
          pressed={scope === "unlinked"}
          t={t}
        />
      </div>
      {recent.length > 1 ? (
        <div className="bos-overview__recent" role="group" aria-label={t("sections.notes.overview.recentlyEdited")}>
          <span className="bos-label">{t("sections.notes.overview.recentlyEdited")}</span>
          {recent.map((note) => (
            <button key={note.id} type="button" className="bos-chip" onClick={() => onOpen(note.id)} title={note.folder ? `${note.folder}/${note.title}` : note.title}>
              <span className="truncate">{note.title}</span>
              <span className="bos-chip__count">{relativeTime(note.updatedAt, undefined, t)}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
