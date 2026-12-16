import { NextRequest, NextResponse } from "next/server";
import { jsonError, mapRpcError } from "@/lib/business-os/auth/http";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";
import { REQUEST_NOTE_MAX, REQUEST_SAVE_ERRORS, REQUEST_STATUSES } from "@/lib/business-os/requests/types";

export const dynamic = "force-dynamic";

/**
 * A writer triages a product's requests. Audited in SQL. Body `{project, action, ...}`:
 *   save  {key, status, note}  status and note of one gap
 *   task  {key, title}         a task on the product, linked to the gap
 *   read  {}                   marks the inbox read up to now
 */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request);
  if (profile instanceof NextResponse) return profile;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  const project = body.project;
  if (typeof project !== "string" || !/^[a-z0-9-]{1,40}$/.test(project)) return jsonError("invalid_body", 400);
  const key = typeof body.key === "string" && body.key.length <= 340 ? body.key : null;

  let call: [string, Record<string, unknown>];
  if (body.action === "save") {
    const note = typeof body.note === "string" ? body.note : "";
    if (!key || !REQUEST_STATUSES.includes(body.status as never) || note.length > REQUEST_NOTE_MAX) return jsonError("invalid_body", 400);
    call = ["product_request_save", { actor_id: profile.userId, target_slug: project, key, next_status: body.status, body: note }];
  } else if (body.action === "task") {
    if (!key || typeof body.title !== "string") return jsonError("invalid_body", 400);
    call = ["product_request_task", { actor_id: profile.userId, target_slug: project, key, task_title: body.title.trim().slice(0, 200) }];
  } else if (body.action === "read") {
    call = ["product_inbox_read", { actor_id: profile.userId, target_slug: project }];
  } else {
    return jsonError("invalid_body", 400);
  }

  const read = await readFinanceRpc(...call);
  if ("error" in read) {
    const message = read.error.message ?? "";
    const code = REQUEST_SAVE_ERRORS.find((name) => message.includes(name));
    if (code) return jsonError(code, 400);
    return mapRpcError(read.error) ?? jsonError("unavailable", 500);
  }
  return NextResponse.json({ result: read.data });
}
