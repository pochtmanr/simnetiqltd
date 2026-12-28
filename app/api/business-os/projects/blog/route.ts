import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { callBlog } from "@/lib/business-os/blog/client";
import { BLOG_OPS, BLOG_PUBLIC_OPS } from "@/lib/business-os/blog/types";
import { beginOperationsSensitive, beginOperationsWrite } from "@/lib/business-os/operations/route-guard";

export const dynamic = "force-dynamic";

/**
 * The blog editor's one route. Body `{ project, op, ... }` is passed to the product's signed
 * blog endpoint, which checks every field itself and stores the post. A writer may read, save
 * drafts, upload pictures and make preview links; what changes the public site (publish,
 * unpublish, pin, delete) also needs a confirmed browser.
 */
export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.clone().json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  const { project, op, ...rest } = body ?? {};
  if (typeof project !== "string" || !/^[a-z0-9-]{1,40}$/.test(project)) return jsonError("invalid_body", 400);
  if (typeof op !== "string" || !(BLOG_OPS as readonly string[]).includes(op)) return jsonError("invalid_body", 400);

  const profile = BLOG_PUBLIC_OPS.has(op) ? await beginOperationsSensitive(request, "blog") : await beginOperationsWrite(request, "blog");
  if (profile instanceof NextResponse) return profile;

  const outcome = await callBlog(project, { op, ...rest });
  if (BLOG_PUBLIC_OPS.has(op)) {
    console.log(`[business-os/blog] ${op} ${String(rest.id ?? "")} ${String(rest.locale ?? "")} on ${project} by ${profile.userId}: ${"error" in outcome ? outcome.error : "done"}`);
  }
  if ("error" in outcome) return NextResponse.json({ error: outcome.error, ...outcome.detail }, { status: outcome.status });
  return NextResponse.json({ result: outcome.result }, { headers: { "cache-control": "no-store" } });
}
