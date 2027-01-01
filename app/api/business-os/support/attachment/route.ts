import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { createSecretClient } from "@/lib/business-os/db/client";
import { DOCUMENTS_BUCKET } from "@/lib/business-os/files/bucket";
import { isUuid } from "@/lib/business-os/finance/body";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { beginOperationsRead } from "@/lib/business-os/operations/route-guard";
import { INLINE_ATTACHMENT } from "@/lib/business-os/support/mailbox-parse";

export const dynamic = "force-dynamic";

/** A file a user attached to a mail: `?id=<attachment uuid>`. Pictures and PDFs open in the tab, anything else downloads. */
export async function GET(request: NextRequest) {
  const profile = await beginOperationsRead();
  if (profile instanceof NextResponse) return profile;
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!isUuid(id)) return jsonError("invalid_body", 400);
  const read = await readFinanceRpc("support_attachment", { actor_id: profile.userId, attachment_id: id });
  if ("error" in read) return jsonError((read.error.message ?? "").includes("support_ticket_missing") ? "support_ticket_missing" : "unavailable", (read.error.message ?? "").includes("support_ticket_missing") ? 404 : 500);
  const file = read.data as { name: string; mime: string; path: string };
  const stored = await createSecretClient().storage.from(DOCUMENTS_BUCKET).download(file.path);
  if (stored.error || !stored.data) return jsonError("unavailable", 404);
  // The type and name came with a stranger's mail: only passive types open in the tab, and the browser may not guess another.
  const inline = INLINE_ATTACHMENT.test(file.mime);
  return new NextResponse(stored.data.stream(), {
    headers: {
      "content-type": inline ? file.mime : "application/octet-stream",
      "content-disposition": `${inline ? "inline" : "attachment"}; filename="${file.name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
