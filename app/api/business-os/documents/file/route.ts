import { NextRequest, NextResponse } from "next/server";
import { gateWrite, jsonError } from "@/lib/business-os/auth/http";
import { createSecretClient } from "@/lib/business-os/db/client";
import { isUuid } from "@/lib/business-os/finance/body";
import { readDocumentAccess, signDocumentAccess } from "@/lib/business-os/operations/documents";
import { DOCUMENTS_BUCKET } from "@/lib/business-os/files/bucket";
import { kindOf } from "@/lib/business-os/files/kinds";
import { operationsData } from "@/lib/business-os/operations/rpc";
import { beginOperationsRead } from "@/lib/business-os/operations/route-guard";

const EXTENSION: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};

const INLINE_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp"]);

/** A safe download name: the file's title plus the extension of its stored type. */
function fileName(raw: string | null, mime: string): string {
  const base = (raw ?? "").replace(/[\u0000-\u001f"\\/]/g, "").trim().slice(0, 150) || "document";
  const ext = EXTENSION[mime];
  return ext && !base.toLowerCase().endsWith(`.${ext}`) ? `${base}.${ext}` : base;
}

function secret(): string | null {
  const value = process.env.BUSINESS_OS_JOB_SECRET?.trim();
  return value || null;
}

export async function POST(request: NextRequest) {
  // Opening a file is a read: CSRF and rate limit only, no writer role and no confirmation.
  const blocked = gateWrite(request, "files");
  if (blocked) return blocked;
  const profile = await beginOperationsRead();
  if (profile instanceof NextResponse) return profile;
  const key = secret();
  if (!key) return jsonError("business_os_unconfigured", 503);
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  if (!isUuid(body.documentId)) return jsonError("invalid_body", 400);
  const authorized = await operationsData("authorize_document", {
    actor_id: profile.userId,
    document_id: body.documentId,
  });
  if (authorized instanceof NextResponse) return authorized;
  const row = authorized as { uploadStatus?: string; origin?: string } | null;
  if (!row || (row.origin === "central" && row.uploadStatus !== "stored")) return jsonError("upload_incomplete", 400);
  const token = signDocumentAccess(key, body.documentId, Date.now());
  const preview = body.preview === true ? "&preview=1" : "";
  const name = typeof body.name === "string" && body.name.trim() ? `&name=${encodeURIComponent(body.name.trim().slice(0, 160))}` : "";
  return NextResponse.json({ url: `/api/business-os/documents/file?token=${encodeURIComponent(token)}${preview}${name}` });
}

export async function GET(request: NextRequest) {
  const key = secret();
  if (!key) return jsonError("business_os_unconfigured", 503);
  const token = request.nextUrl.searchParams.get("token");
  if (!token) return jsonError("invalid_body", 400);
  const grant = readDocumentAccess(key, token, Date.now());
  if ("invalid" in grant) return jsonError("forbidden", 403);
  if ("expired" in grant) return jsonError("expired_link", 403);
  const profile = await beginOperationsRead();
  if (profile instanceof NextResponse) return profile;
  const authorized = await operationsData("authorize_document", {
    actor_id: profile.userId,
    document_id: grant.documentId,
  });
  if (authorized instanceof NextResponse) return authorized;
  const row = authorized as { origin?: string; objectPath?: string | null; mimeType?: string | null; uploadStatus?: string } | null;
  if (!row) return jsonError("forbidden", 403);
  if (row.origin === "source") return jsonError("source_bytes_unavailable", 409);
  if (row.uploadStatus !== "stored" || !row.objectPath) return jsonError("upload_incomplete", 400);
  const preview = request.nextUrl.searchParams.get("preview") === "1";
  const signed = await createSecretClient().storage.from(DOCUMENTS_BUCKET).createSignedUrl(row.objectPath, 60);
  if (signed.error || !signed.data?.signedUrl) return jsonError("unavailable", 404);
  // Stream the bytes with the type recorded for the document. Storage keeps whatever type the uploader sent,
  // and files sent without one come back as application/octet-stream, which browsers download instead of showing.
  const upstream = await fetch(signed.data.signedUrl, { cache: "no-store" });
  if (!upstream.ok || !upstream.body) return jsonError("unavailable", 404);
  const mime = row.mimeType ?? "application/octet-stream";
  const kind = kindOf(mime);
  // Only an explicit list of passive types opens in the tab (never SVG or HTML); everything else downloads.
  const inline = preview && (INLINE_TYPES.has(mime) || kind === "text");
  const name = fileName(request.nextUrl.searchParams.get("name"), mime);
  const headers = new Headers({
    "content-type": kind === "text" ? "text/plain; charset=utf-8" : mime,
    "content-disposition": `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
  });
  // User bytes are served from our own origin, so lock the page down. PDFs skip the sandbox: it breaks Chrome's viewer.
  if (mime !== "application/pdf") headers.set("content-security-policy", "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");
  const length = upstream.headers.get("content-length");
  if (length) headers.set("content-length", length);
  return new Response(upstream.body, { headers });
}
