import { NextRequest, NextResponse } from "next/server";
import { jsonError, mapRpcError } from "@/lib/business-os/auth/http";
import { isUuid } from "@/lib/business-os/finance/body";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";
import { SUPPORT_NOTE_MAX, SUPPORT_SAVE_ERRORS } from "@/lib/business-os/support/types";

export const dynamic = "force-dynamic";

/** A writer adds an internal note to a ticket. Body `{id, body}`. The user never sees it. Audited in SQL. */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request);
  if (profile instanceof NextResponse) return profile;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!isUuid(body.id) || !text || text.length > SUPPORT_NOTE_MAX) return jsonError("invalid_body", 400);
  const read = await readFinanceRpc("support_note_add", { actor_id: profile.userId, ticket_id: body.id, body: text });
  if ("error" in read) {
    const message = read.error.message ?? "";
    const code = SUPPORT_SAVE_ERRORS.find((name) => message.includes(name));
    if (code) return jsonError(code, 400);
    return mapRpcError(read.error) ?? jsonError("unavailable", 500);
  }
  return NextResponse.json({ result: read.data });
}
