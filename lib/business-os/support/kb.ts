import "server-only";
import { createSecretClient } from "@/lib/business-os/db/client";

/**
 * The support knowledge base is ordinary notes: everything in a product's
 * support folder and below it. Drafts may state only what these notes say.
 * Ready answers the owner pastes by hand sit in the "Saved replies" subfolder.
 */

/** Notes folder that holds a product's knowledge base. */
export const SUPPORT_KB_FOLDERS: Record<string, string> = { physics: "Support/Physics" };
const SAVED_REPLIES = "Saved replies";
/** Most characters of note text given to the model in one request. */
export const KB_CHAR_CAP = 60_000;

export type KbNote = { title: string; folder: string; body: string; updatedAt: string };

export const savedRepliesFolder = (project: string): string | null => (SUPPORT_KB_FOLDERS[project] ? `${SUPPORT_KB_FOLDERS[project]}/${SAVED_REPLIES}` : null);

const inFolder = (note: KbNote, folder: string) => note.folder === folder || note.folder.startsWith(`${folder}/`);

/**
 * The notes given to the model: those in `folder` and below with any text, newest first, whole
 * notes only, until `cap` characters are used. A note that does not fit is left out and named
 * in `omitted`, so the draft can say the knowledge base was cut.
 */
export function selectKb(notes: KbNote[], folder: string, cap = KB_CHAR_CAP): { notes: KbNote[]; omitted: string[] } {
  const sorted = notes.filter((note) => inFolder(note, folder) && note.body.trim()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const chosen: KbNote[] = [];
  const omitted: string[] = [];
  let used = 0;
  for (const note of sorted) {
    const size = note.title.length + note.body.length;
    if (used + size > cap) {
      omitted.push(note.title);
      continue;
    }
    used += size;
    chosen.push(note);
  }
  return { notes: chosen, omitted };
}

/** Ready answers for the composer, by title. */
export function savedReplies(notes: KbNote[], project: string): { title: string; body: string }[] {
  const folder = savedRepliesFolder(project);
  if (!folder) return [];
  return notes
    .filter((note) => inFolder(note, folder) && note.body.trim())
    .map((note) => ({ title: note.title, body: note.body.trim() }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** Every note in the product's support folder, newest first. Empty for a product without one, and before any note is written. */
export async function loadKb(project: string): Promise<KbNote[]> {
  const folder = SUPPORT_KB_FOLDERS[project];
  if (!folder) return [];
  const result = await createSecretClient().schema("business_os").rpc("support_kb", { folder_path: folder });
  if (result.error) throw new Error("kb_unavailable");
  return (Array.isArray(result.data) ? result.data : []).flatMap((value): KbNote[] => {
    const row = value as Record<string, unknown>;
    return typeof row.title === "string" && typeof row.body === "string" ? [{ title: row.title, folder: String(row.folder ?? ""), body: row.body, updatedAt: String(row.updatedAt ?? "") }] : [];
  });
}
