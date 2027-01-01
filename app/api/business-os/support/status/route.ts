import { NextRequest, NextResponse } from "next/server";
import { jsonError, mapRpcError } from "@/lib/business-os/auth/http";
import { isUuid } from "@/lib/business-os/finance/body";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";
import { SUPPORT_SAVE_ERRORS, SUPPORT_SET_STATUSES } from "@/lib/business-os/support/types";

export const dynamic = "force-dynamic";

/**
 * A writer changes a ticket's state. Body `{id, action, ...}`:
 *   seen    {}         the ticket was opened: no longer unread, new becomes open
 *   status  {status}   open, answered, closed or spam; audited in SQL
 *   snooze  {hours}    put aside for that many hours (1 to 2160), or back with hours null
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
  if (!isUuid(body.id)) return jsonError("invalid_body", 400);
  let call: [string, Record<string, unknown>];
  if (body.action === "seen") {
    call = ["support_seen", { actor_id: profile.userId, ticket_id: body.id }];
  } else if (body.action === "status" && SUPPORT_SET_STATUSES.includes(body.status as never)) {
    call = ["support_status_save", { actor_id: profile.userId, ticket_id: body.id, next_status: body.status }];
  } else if (body.action === "snooze" && (body.hours === null || (typeof body.hours === "number" && Number.isInteger(body.hours) && body.hours >= 1 && body.hours <= 2160))) {
    call = ["support_snooze", { actor_id: profile.userId, ticket_id: body.id, until: body.hours === null ? null : new Date(Date.now() + body.hours * 3_600_000).toISOString() }];
  } else {
    return jsonError("invalid_body", 400);
  }
  const read = await readFinanceRpc(...call);
  if ("error" in read) {
    const message = read.error.message ?? "";
    const code = SUPPORT_SAVE_ERRORS.find((name) => message.includes(name));
    if (code) return jsonError(code, 400);
    return mapRpcError(read.error) ?? jsonError("unavailable", 500);
  }
  return NextResponse.json({ result: read.data ?? null });
}
