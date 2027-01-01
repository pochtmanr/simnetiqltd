import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { readAnthropicKey } from "@/lib/business-os/env";
import { isUuid } from "@/lib/business-os/finance/body";
import { beginOperationsRead } from "@/lib/business-os/operations/route-guard";
import { loadKb, savedReplies } from "@/lib/business-os/support/kb";
import { loadSupportTicket } from "@/lib/business-os/support/load";

export const dynamic = "force-dynamic";

/** One ticket for the thread and customer panes: `?id=<uuid>`, optionally scoped by project. Comes with the saved replies of its product and whether drafts can be made. */
export async function GET(request: NextRequest) {
  const profile = await beginOperationsRead();
  if (profile instanceof NextResponse) return profile;
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const project = request.nextUrl.searchParams.get("project");
  if (!isUuid(id) || (project !== null && !/^[a-z0-9-]{1,40}$/.test(project))) return jsonError("invalid_body", 400);
  const detail = await loadSupportTicket(profile.userId, id);
  if ("error" in detail) return jsonError(detail.error, detail.error === "support_ticket_missing" ? 404 : 500);
  if (project !== null && project !== detail.ticket.project) return jsonError("support_ticket_missing", 404);
  // The thread still opens when the notes cannot be read; it just has no saved replies.
  const notes = await loadKb(detail.ticket.project).catch(() => []);
  return NextResponse.json(
    { result: { ...detail, savedReplies: savedReplies(notes, detail.ticket.project), kbNotes: notes.length, aiConfigured: readAnthropicKey() !== null } },
    { headers: { "cache-control": "no-store" } },
  );
}
