import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { isUuid } from "@/lib/business-os/finance/body";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";
import { loadSupportTicket, prepareInput } from "@/lib/business-os/support/load";
import { prepareAndStore } from "@/lib/business-os/support/prepare";
import { SUPPORT_INSTRUCTION_MAX } from "@/lib/business-os/support/types";

export const dynamic = "force-dynamic";

/** A writer asks for a new brief and draft. Body `{id, instruction?}`; the instruction steers the draft and cannot loosen its rules. */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request);
  if (profile instanceof NextResponse) return profile;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  const instruction = typeof body.instruction === "string" ? body.instruction.trim() : "";
  if (!isUuid(body.id) || instruction.length > SUPPORT_INSTRUCTION_MAX) return jsonError("invalid_body", 400);
  const detail = await loadSupportTicket(profile.userId, body.id);
  if ("error" in detail) return jsonError(detail.error, detail.error === "support_ticket_missing" ? 404 : 500);
  const result = await prepareAndStore(prepareInput(detail), { instruction: instruction || null });
  if ("error" in result) return jsonError(result.error, result.error === "ai_unconfigured" ? 503 : 500);
  return NextResponse.json({ result: result.suggestion });
}
