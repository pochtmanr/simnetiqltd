import { NextRequest, NextResponse } from "next/server";
import { jsonError, mapRpcError } from "@/lib/business-os/auth/http";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { beginOperationsOwner } from "@/lib/business-os/operations/route-guard";
import { WEB_SITE_SAVE_ERRORS, type WebSiteSavePayload } from "@/lib/business-os/web/types";

export const dynamic = "force-dynamic";

const optionalText = (value: unknown) => value === null || (typeof value === "string" && value.length <= 300);

/** Owner sets a site's GA4 property id, Search Console site or turns its pull off. Formats are checked in SQL. */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsOwner(request);
  if (profile instanceof NextResponse) return profile;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  if (typeof body.slug !== "string" || !/^[a-z0-9-]{1,40}$/.test(body.slug)) return jsonError("invalid_body", 400);
  const payload: WebSiteSavePayload = {};
  if ("ga4PropertyId" in body) {
    if (!optionalText(body.ga4PropertyId)) return jsonError("invalid_body", 400);
    payload.ga4_property_id = typeof body.ga4PropertyId === "string" ? body.ga4PropertyId.trim() : null;
  }
  if ("gscSiteUrl" in body) {
    if (!optionalText(body.gscSiteUrl)) return jsonError("invalid_body", 400);
    payload.gsc_site_url = typeof body.gscSiteUrl === "string" ? body.gscSiteUrl.trim() : null;
  }
  if ("enabled" in body) {
    if (typeof body.enabled !== "boolean") return jsonError("invalid_body", 400);
    payload.enabled = body.enabled;
  }
  const read = await readFinanceRpc("web_site_save", { actor_id: profile.userId, target_slug: body.slug, payload });
  if ("error" in read) {
    const message = read.error.message ?? "";
    const code = WEB_SITE_SAVE_ERRORS.find((name) => message.includes(name));
    if (code) return jsonError(code, 400);
    return mapRpcError(read.error) ?? jsonError("unavailable", 500);
  }
  return NextResponse.json({ result: read.data });
}
