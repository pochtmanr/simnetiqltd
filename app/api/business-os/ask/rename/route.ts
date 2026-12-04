import { NextRequest, NextResponse } from "next/server";
import { gateWrite, jsonError } from "@/lib/business-os/auth/http";
import { askError } from "@/lib/business-os/ask/http";
import { renameThread } from "@/lib/business-os/ask/store";
import { isUuid } from "@/lib/business-os/finance/body";
import { beginOperationsRead } from "@/lib/business-os/operations/route-guard";

export async function POST(request: NextRequest) {
  const blocked = gateWrite(request, "operations");
  if (blocked) return blocked;
  const profile = await beginOperationsRead();
  if (profile instanceof NextResponse) return profile;
  const body = (await request.json().catch(() => null)) as { id?: unknown; title?: unknown } | null;
  if (!body || !isUuid(body.id) || typeof body.title !== "string") return jsonError("invalid_body", 400);
  const result = await renameThread(profile.userId, body.id, body.title);
  if ("error" in result) return askError(result.error);
  return NextResponse.json({ result: { ok: true } });
}
