import { NextRequest, NextResponse } from "next/server";
import { jsonError, mapRpcError } from "@/lib/business-os/auth/http";
import { prepareNote, type PreparedNote } from "@/lib/business-os/brain/prepare";
import { userDb } from "@/lib/business-os/brain/read";
import { noteKey } from "@/lib/business-os/brain/wikilinks";
import { allGuides, GUIDE_FOLDER, planGuideSync } from "@/lib/business-os/company/guides";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";

/**
 * Copy the checklist guides into Notes. `import_notes` overwrites by title, so
 * the existing notes are read first and only new or untouched ones are sent;
 * a guide note the owner has edited is left alone and reported.
 */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request, "files");
  if (profile instanceof NextResponse) return profile;
  const guides = await allGuides();
  const db = await userDb();
  if (!db) return jsonError("unauthenticated", 401);
  const current = await db
    .from("notes")
    .select("link_key, body_md")
    .in("link_key", guides.map((guide) => noteKey(guide.noteTitle)));
  if (current.error) return jsonError("unavailable", 500);
  const existing = new Map((current.data ?? []).map((row) => [row.link_key as string, row.body_md as string]));

  const { write, ...result } = planGuideSync(guides, existing);
  const notes: PreparedNote[] = [];
  for (const note of write) {
    const prepared = prepareNote({ title: note.title, folder: GUIDE_FOLDER, body: note.body });
    if ("error" in prepared) return jsonError(prepared.error, 500);
    notes.push(prepared);
  }
  if (notes.length > 0) {
    const imported = await readFinanceRpc("import_notes", { actor_id: profile.userId, notes });
    if ("error" in imported) return mapRpcError(imported.error) ?? jsonError("unavailable", 500);
  }
  return NextResponse.json({ result });
}
