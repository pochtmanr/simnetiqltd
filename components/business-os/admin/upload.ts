"use client";

import { businessPost, explainFinanceError } from "@/components/business-os/business-post";
import { MAX_FILE_BYTES, mimeFromName } from "@/lib/business-os/files/kinds";
import type { BosTranslate } from "@/lib/business-os/t";

const UPLOAD_ERROR_CODES = new Set([
  "mime_invalid",
  "document_too_large",
  "checksum_invalid",
  "folder_invalid",
  "tag_invalid",
  "document_linked",
  "upload_incomplete",
  "storage_quota_exceeded",
]);

export function explainUpload(payload: Record<string, unknown>, t: BosTranslate): string {
  const code = payload.error;
  if (typeof code === "string" && UPLOAD_ERROR_CODES.has(code)) {
    return t(`sections.files.upload.errors.${code}`);
  }
  return explainFinanceError(payload);
}

async function sha256Hex(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** PUT with progress events; fetch cannot report upload progress. */
function putWithProgress(url: string, apikey: string | undefined, file: File, mime: string, onProgress: (fraction: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", mime);
    if (apikey) xhr.setRequestHeader("apikey", apikey);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.send(file);
  });
}

export type UploadStage = { status: "uploading" | "verifying"; progress: number };

/** Hash, register, send the bytes straight to storage, then verify. Returns an error message, or null when stored. */
export async function uploadDocument(
  file: File,
  target: { folder: string; tags?: string[] },
  t: BosTranslate,
  onStage: (stage: UploadStage) => void = () => {},
): Promise<string | null> {
  const mime = mimeFromName(file.name);
  if (!mime) return t("sections.files.upload.errors.mime_invalid");
  if (file.size < 1) return t("sections.files.upload.fileEmpty");
  if (file.size > MAX_FILE_BYTES) return t("sections.files.upload.errors.document_too_large");
  const sha256 = await sha256Hex(file);
  onStage({ status: "uploading", progress: 0 });
  const started = await businessPost("/api/business-os/documents/upload-url", {
    fileName: file.name,
    size: file.size,
    sha256,
    folder: target.folder,
    ...(target.tags ? { tags: target.tags } : {}),
  });
  const result = started.payload.result as { documentId?: string; uploadUrl?: string; apikey?: string } | undefined;
  if (!started.ok || !result?.documentId || !result.uploadUrl) return explainUpload(started.payload, t);
  const sent = await putWithProgress(result.uploadUrl, result.apikey, file, mime, (progress) => onStage({ status: "uploading", progress }));
  if (!sent) {
    await businessPost("/api/business-os/documents/delete", { documentId: result.documentId });
    return t("sections.files.upload.errors.upload_incomplete");
  }
  onStage({ status: "verifying", progress: 1 });
  const done = await businessPost("/api/business-os/documents/complete", { documentId: result.documentId, fileName: file.name, sha256 });
  return done.ok ? null : explainUpload(done.payload, t);
}