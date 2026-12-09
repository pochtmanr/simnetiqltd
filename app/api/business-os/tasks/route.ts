import { NextRequest, NextResponse } from "next/server";
import { jsonError, mapRpcError } from "@/lib/business-os/auth/http";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";
import { parseTaskBody, taskErrorCode } from "@/lib/business-os/tasks/body";

/** Create a task, or change the one named by `id`. Only the keys sent are changed. */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request);
  if (profile instanceof NextResponse) return profile;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  const parsed = parseTaskBody(body);
  if ("error" in parsed) return jsonError(parsed.error, 400);
  const saved = await readFinanceRpc("save_task", { actor_id: profile.userId, payload: parsed.payload });
  if ("error" in saved) {
    // task_* codes are the caller's mistake; say which one so the form can explain it.
    const code = taskErrorCode(saved.error.message);
    if (code && code !== "task_missing") return jsonError(code, 400);
    return mapRpcError(saved.error) ?? NextResponse.json({ error: "unavailable" }, { status: 500 });
  }
  return NextResponse.json({ result: saved.data });
}
