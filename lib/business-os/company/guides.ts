import "server-only";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { noteKey } from "@/lib/business-os/brain/wikilinks";
import { CHECKLIST, type ChecklistItem } from "@/lib/business-os/company/checklist";
import type { BosLocale } from "@/lib/business-os/i18n";

/** One markdown guide per checklist tag: what the document is, the law behind it, how to get it. */
export const GUIDES_DIR = path.join(process.cwd(), "content", "legal-guides");
export const GUIDE_FOLDER = "Legal/Company checklist";

export type Guide = { tag: string; title: string; noteTitle: string; markdown: string };

export function guideNoteTitle(item: Pick<ChecklistItem, "title">): string {
  return `Guide - ${item.title}`;
}

/** Null for a tag that is not on the checklist (so no path is ever built from it) or whose guide is not written yet. */
export async function readGuide(tag: string, dir: string = GUIDES_DIR): Promise<Guide | null> {
  const item = CHECKLIST.find((entry) => entry.tag === tag);
  if (!item) return null;
  try {
    const markdown = await readFile(path.join(dir, `${item.tag}.md`), "utf8");
    return { tag: item.tag, title: item.title, noteTitle: guideNoteTitle(item), markdown };
  } catch {
    return null;
  }
}

/** Translated guides, one file per tag with the same name. A tag with no translation falls back to the English guide. */
export const GUIDE_TRANSLATION_DIRS: Partial<Record<BosLocale, string>> = {
  ru: path.join(process.cwd(), "content", "legal-guides-ru"),
};

export async function readLocalizedGuide(tag: string, locale: BosLocale, dirs = GUIDE_TRANSLATION_DIRS): Promise<Guide | null> {
  const dir = dirs[locale];
  return (dir ? await readGuide(tag, dir) : null) ?? readGuide(tag);
}

export async function allGuides(dir: string = GUIDES_DIR): Promise<Guide[]> {
  const guides = await Promise.all(CHECKLIST.map((item) => readGuide(item.tag, dir)));
  return guides.filter((guide) => guide !== null);
}

/* ---------- Notes sync ---------- */

/**
 * The last line of a synced note: an HTML comment, which the markdown preview
 * never renders. It carries the checklist tag and the hash of everything above
 * it as synced, so a later sync can tell an untouched copy from an edited one.
 */
const MARKER = /\n*<!-- company-guide tag=(\S+) sha256=([0-9a-f]{64}) -->\s*$/;

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** The note body for a guide: the guide itself, the tags that group the guides in Notes, then the marker. */
export function guideNoteBody(guide: Pick<Guide, "tag" | "markdown">): string {
  const content = `${guide.markdown.trim()}\n\n#legal #company-checklist`;
  return `${content}\n\n<!-- company-guide tag=${guide.tag} sha256=${sha256(content)} -->\n`;
}

/** True when the body is exactly what a sync of this guide once wrote. */
function untouched(body: string, tag: string): boolean {
  const marker = MARKER.exec(body);
  return marker !== null && marker[1] === tag && sha256(body.slice(0, marker.index)) === marker[2];
}

export type GuideSyncPlan = { write: { title: string; body: string }[]; created: number; updated: number; unchanged: number; skipped: string[] };

/**
 * Decides what a sync writes. `existing` maps `noteKey(title)` to the note's
 * current body. A note the owner edited, or one that was never a synced guide,
 * is skipped and reported rather than overwritten.
 */
export function planGuideSync(guides: Guide[], existing: Map<string, string>): GuideSyncPlan {
  const plan: GuideSyncPlan = { write: [], created: 0, updated: 0, unchanged: 0, skipped: [] };
  for (const guide of guides) {
    const body = guideNoteBody(guide);
    const current = existing.get(noteKey(guide.noteTitle));
    if (current === undefined) {
      plan.write.push({ title: guide.noteTitle, body });
      plan.created += 1;
    } else if (current === body) {
      plan.unchanged += 1;
    } else if (untouched(current, guide.tag)) {
      plan.write.push({ title: guide.noteTitle, body });
      plan.updated += 1;
    } else {
      plan.skipped.push(guide.noteTitle);
    }
  }
  return plan;
}
