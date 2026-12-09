import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { userDb } from "@/lib/business-os/brain/read";
import { beginOperationsRead } from "@/lib/business-os/operations/route-guard";

/** Notes and files whose title matches, for linking one to a task. Row-level security keeps it to the member's organisation. */
export async function GET(request: NextRequest) {
  const profile = await beginOperationsRead();
  if (profile instanceof NextResponse) return profile;
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (q.length > 100) return jsonError("query_invalid", 400);
  const db = await userDb();
  if (!db) return jsonError("unauthenticated", 401);
  const pattern = `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
  const [notes, documents] = await Promise.all([
    db.from("notes").select("id, title, folder").ilike("title", pattern).order("updated_at", { ascending: false }).limit(8),
    db.from("documents").select("id, title, folder").ilike("title", pattern).neq("upload_status", "orphaned").order("created_at", { ascending: false }).limit(8),
  ]);
  if (notes.error || documents.error) return jsonError("unavailable", 500);
  return NextResponse.json({ result: { notes: notes.data ?? [], documents: documents.data ?? [] } });
}
