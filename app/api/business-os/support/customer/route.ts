import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { isUuid } from "@/lib/business-os/finance/body";
import { beginOperationsRead } from "@/lib/business-os/operations/route-guard";
import { loadSupportCustomer } from "@/lib/business-os/support/channel";
import { loadSupportTicket } from "@/lib/business-os/support/load";

export const dynamic = "force-dynamic";

/** What the ticket's product knows about its sender: `?id=<ticket uuid>`. `result` is null when the product has nothing to say. */
export async function GET(request: NextRequest) {
  const profile = await beginOperationsRead();
  if (profile instanceof NextResponse) return profile;
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!isUuid(id)) return jsonError("invalid_body", 400);
  const detail = await loadSupportTicket(profile.userId, id);
  if ("error" in detail) return jsonError(detail.error, detail.error === "support_ticket_missing" ? 404 : 500);
  const customer = await loadSupportCustomer(detail.ticket.project, detail.ticket.externalId);
  return NextResponse.json({ result: customer }, { headers: { "cache-control": "no-store" } });
}
