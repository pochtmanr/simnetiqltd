import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { createSecretClient } from "@/lib/business-os/db/client";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { DOCUMENTS_BUCKET } from "@/lib/business-os/files/bucket";
import { extractText, normalizeFolder } from "@/lib/business-os/files/kinds";
import { wouldExceedQuota } from "@/lib/business-os/files/quota";
import { readStorageUsage } from "@/lib/business-os/files/usage";
import { verifyStoredUpload } from "@/lib/business-os/files/verify";
import { sha256Hex } from "@/lib/business-os/operations/documents";
import { operationsData } from "@/lib/business-os/operations/rpc";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";
import { GOOGLE_DRIVE, download, fileMeta, importPlan, isDriveId, type DriveFile } from "@/lib/business-os/providers/google-drive";
import { driveAccess, driveErrorResponse, googleReady } from "@/lib/business-os/providers/google-drive-connect";

/**
 * Copies one Drive file into Files. The bytes come through this server: they are
 * size-capped, hashed and type-checked before a document is registered, and a
 * file already in Files (same Drive id or same bytes) is reported, not stored twice.
 */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request, "files");
  if (profile instanceof NextResponse) return profile;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  const fileId = body.fileId;
  if (!isDriveId(fileId)) return jsonError("invalid_body", 400);
  const folder = normalizeFolder(typeof body.folder === "string" ? body.folder : "");
  if (folder === null) return jsonError("folder_invalid", 400);

  const ready = googleReady();
  if ("missing" in ready) return jsonError(ready.missing, 503);
  const access = await driveAccess(profile.userId, ready);
  if (access instanceof NextResponse) return access;
  if ("connected" in access) return jsonError("drive_not_connected", 409);
  if ("reconnect" in access) return jsonError("reconnect_required", 409);

  let meta: DriveFile;
  try {
    meta = await fileMeta(access.accessToken, fileId);
  } catch (error) {
    return driveErrorResponse(error);
  }
  const plan = importPlan(meta);
  if ("reason" in plan) return jsonError(plan.code, 400);

  const overQuota = async (size: number) => {
    const usage = await readStorageUsage(profile.userId);
    if ("error" in usage) return jsonError("unavailable", 500);
    return wouldExceedQuota(usage.usedBytes, size) ? jsonError("storage_quota_exceeded", 413) : null;
  };
  const duplicate = async (checksum: string | null, ref: string | null) => {
    const found = await operationsData("find_document_duplicate", { actor_id: profile.userId, checksum, import_source: ref ? GOOGLE_DRIVE : null, import_ref: ref });
    if (found instanceof NextResponse) return found;
    return typeof found === "string" ? NextResponse.json({ result: { duplicateOf: found } }) : null;
  };

  // An exported file has no size or checksum until it is made, so it is checked again after the download.
  const known = plan.exportMime ? null : meta;
  const early = (known?.size ? await overQuota(known.size) : null) ?? (await duplicate(known?.sha256 ?? null, fileId));
  if (early) return early;

  let bytes: Uint8Array;
  try {
    bytes = await download(access.accessToken, fileId, plan.exportMime);
  } catch (error) {
    return driveErrorResponse(error);
  }
  // Drive's own checksum, when it has one, also proves the download arrived whole.
  const verified = verifyStoredUpload({ mime: plan.mime, declaredSha256: known?.sha256 ?? sha256Hex(bytes), bytes });
  if ("fault" in verified) return jsonError(verified.fault, 400);
  const late = (bytes.byteLength === known?.size ? null : await overQuota(bytes.byteLength)) ?? (await duplicate(verified.checksum, null));
  if (late) return late;

  const created = await operationsData("register_upload", {
    actor_id: profile.userId,
    payload: { title: plan.title, folder, tags: [], mime_type: plan.mime, byte_size: bytes.byteLength },
  });
  if (created instanceof NextResponse) return created;
  const registered = created as { id?: string; objectPath?: string } | null;
  if (!registered?.id || !registered.objectPath) return jsonError("unavailable", 500);
  const documentId = registered.id;
  const objectPath = registered.objectPath;

  const storage = createSecretClient().storage.from(DOCUMENTS_BUCKET);
  const discard = async (response: NextResponse) => {
    await storage.remove([objectPath]);
    await readFinanceRpc("delete_document", { actor_id: profile.userId, document_id: documentId });
    return response;
  };
  const stored = await storage.upload(objectPath, bytes, { contentType: plan.mime });
  if (stored.error) return discard(jsonError("upload_incomplete", 502));
  const completed = await operationsData("complete_upload", {
    actor_id: profile.userId,
    document_id: documentId,
    checksum: verified.checksum,
    mime_type: plan.mime,
    byte_size: bytes.byteLength,
  });
  if (completed instanceof NextResponse) return discard(completed);
  const marked = await operationsData("mark_document_import", { actor_id: profile.userId, document_id: documentId, import_source: GOOGLE_DRIVE, import_ref: fileId });
  if (marked instanceof NextResponse) return discard(marked);

  const text = extractText(plan.mime, bytes);
  let indexed = false;
  if (text !== null) {
    const saved = await readFinanceRpc("store_document_text", { actor_id: profile.userId, document_id: documentId, extracted_text: text, summary: null });
    indexed = !("error" in saved);
  }
  return NextResponse.json({ result: { id: documentId, indexed } });
}
