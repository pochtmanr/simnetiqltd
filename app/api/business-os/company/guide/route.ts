import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { readLocalizedGuide } from "@/lib/business-os/company/guides";
import { getBosLocale } from "@/lib/business-os/dictionaries";
import { beginOperationsRead } from "@/lib/business-os/operations/route-guard";

/** The written guide for one checklist document, in the reader's language when translated. */
export async function GET(request: NextRequest) {
  const profile = await beginOperationsRead();
  if (profile instanceof NextResponse) return profile;
  const guide = await readLocalizedGuide(request.nextUrl.searchParams.get("tag") ?? "", await getBosLocale());
  if (!guide) return jsonError("guide_missing", 404);
  return NextResponse.json({ result: guide });
}
