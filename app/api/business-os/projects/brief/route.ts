import { NextRequest, NextResponse } from "next/server";
import { jsonError, mapRpcError } from "@/lib/business-os/auth/http";
import { BRIEF_MAX_CHARS, BRIEF_SAVE_ERRORS } from "@/lib/business-os/briefs/types";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";

export const dynamic = "force-dynamic";

/** A writer saves a product's priorities brief, the text Ask and the MCP tools always read. Audited in SQL. */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request);
  if (profile instanceof NextResponse) return profile;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  if (typeof body.project !== "string" || !/^[a-z0-9-]{1,40}$/.test(body.project)) return jsonError("invalid_body", 400);
  if (typeof body.briefMd !== "string") return jsonError("invalid_body", 400);
  if (body.briefMd.length > BRIEF_MAX_CHARS) return jsonError("brief_too_long", 400);
  const read = await readFinanceRpc("project_brief_save", { actor_id: profile.userId, target_slug: body.project, body_md: body.briefMd });
  if ("error" in read) {
    const message = read.error.message ?? "";
    const code = BRIEF_SAVE_ERRORS.find((name) => message.includes(name));
    if (code) return jsonError(code, 400);
    return mapRpcError(read.error) ?? jsonError("unavailable", 500);
  }
  return NextResponse.json({ result: read.data });
}
