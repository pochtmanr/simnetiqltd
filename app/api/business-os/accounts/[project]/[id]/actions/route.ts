import { NextRequest, NextResponse } from "next/server";
import { auditReason, parseAccountAction, runAccountAction } from "@/lib/business-os/accounts/actions";
import { fetchAccountDetail } from "@/lib/business-os/accounts/detail";
import { jsonError } from "@/lib/business-os/auth/http";
import { isUuid } from "@/lib/business-os/finance/body";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { beginOperationsOwner } from "@/lib/business-os/operations/route-guard";

export const dynamic = "force-dynamic";

/**
 * Owner action on one product account (grant a plan, reset the free quota, delete it).
 * Owner, Telegram confirmation, CSRF and rate limit first; then the signed call to the
 * product; then an audit row in identity_events (subject: the account id, no email).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ project: string; id: string }> }) {
  const profile = await beginOperationsOwner(request);
  if (profile instanceof NextResponse) return profile;
  const { project, id } = await params;
  if (!isUuid(id)) return jsonError("invalid_body", 400);
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  const input = body && typeof body === "object" ? parseAccountAction(body) : null;
  if (!input) return jsonError("invalid_body", 400);

  // Deleting needs the account's email typed back; check it against the product, not the browser.
  if (input.action === "delete_account") {
    const detail = await fetchAccountDetail(project, id);
    if ("error" in detail) return jsonError(detail.error, detail.status);
    if (!detail.account.email || detail.account.email.toLowerCase() !== input.confirmEmail.toLowerCase()) {
      return jsonError("confirm_mismatch", 400);
    }
  }

  const outcome = await runAccountAction(project, id, input, `business-os:${profile.userId}`);
  if ("error" in outcome && outcome.error === "unconfigured") return jsonError("unconfigured", 503);
  const audit = await readFinanceRpc("account_action_record", {
    actor_id: profile.userId,
    target_project: project,
    account_id: id,
    action_name: input.action,
    outcome: auditReason(input, "error" in outcome ? `failed: ${outcome.error}` : "done"),
  });
  if ("error" in audit) console.error("[business-os/accounts/actions] audit failed:", audit.error.message);
  if ("error" in outcome) return jsonError(outcome.error, outcome.status);
  return NextResponse.json({ result: outcome.result, audited: !("error" in audit) }, { headers: { "cache-control": "no-store" } });
}
