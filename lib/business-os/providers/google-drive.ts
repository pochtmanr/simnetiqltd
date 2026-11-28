import { ACCEPTED_EXTENSIONS, MAX_FILE_BYTES, mimeFromName } from "@/lib/business-os/files/kinds";
import { SITE_URL } from "@/lib/site";

/**
 * Google Drive, read-only (scope drive.readonly), for importing chosen files
 * into Files. OAuth follows Google's web-server flow; listing, metadata,
 * download and export use Drive API v3. Plain fetch, no SDK.
 */

export const GOOGLE_DRIVE = "google_drive";
const SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/drive/v3/files";
const FOLDER_MIME = "application/vnd.google-apps.folder";

export type GoogleConfig = { clientId: string; clientSecret: string; redirectUri: string };

export function readGoogleConfig(env: Record<string, string | undefined> = process.env): GoogleConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret, redirectUri: env.GOOGLE_REDIRECT_URI?.trim() || `${SITE_URL}/api/business-os/providers/google/callback` };
}

export function consentUrl(config: GoogleConfig, state: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: SCOPE,
    // Offline access with a forced consent screen, so Google always returns a refresh token.
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "false",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export type GoogleDriveCode =
  | "reconnect_required"
  | "rate_limited"
  | "unavailable"
  | "response_invalid"
  | "drive_file_missing"
  | "drive_forbidden"
  | "drive_export_too_large"
  | "document_too_large";

export class GoogleDriveError extends Error {
  constructor(
    readonly code: GoogleDriveCode,
    readonly status?: number,
  ) {
    super(code);
  }
}

type Fetch = typeof fetch;

async function tokenRequest(config: GoogleConfig, form: Record<string, string>, fetcher: Fetch): Promise<{ accessToken: string; refreshToken: string | null }> {
  const response = await fetcher(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...form, client_id: config.clientId, client_secret: config.clientSecret }),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await response.json().catch(() => ({}))) as { access_token?: unknown; refresh_token?: unknown; error?: unknown };
  // invalid_grant: the refresh token was revoked or has expired (7 days while the consent screen is in Testing).
  if (json.error === "invalid_grant") throw new GoogleDriveError("reconnect_required", response.status);
  if (!response.ok) throw new GoogleDriveError(response.status === 429 ? "rate_limited" : "unavailable", response.status);
  if (typeof json.access_token !== "string") throw new GoogleDriveError("response_invalid");
  return { accessToken: json.access_token, refreshToken: typeof json.refresh_token === "string" ? json.refresh_token : null };
}

export async function exchangeCode(config: GoogleConfig, code: string, fetcher: Fetch = fetch) {
  const tokens = await tokenRequest(config, { grant_type: "authorization_code", code, redirect_uri: config.redirectUri }, fetcher);
  if (!tokens.refreshToken) throw new GoogleDriveError("response_invalid");
  return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
}

export async function refreshAccess(config: GoogleConfig, refreshToken: string, fetcher: Fetch = fetch): Promise<string> {
  return (await tokenRequest(config, { grant_type: "refresh_token", refresh_token: refreshToken }, fetcher)).accessToken;
}

const RATE_REASONS = new Set(["rateLimitExceeded", "userRateLimitExceeded"]);
const SCOPE_REASONS = new Set(["insufficientPermissions", "ACCESS_TOKEN_SCOPE_INSUFFICIENT"]);

async function driveGet(accessToken: string, url: string, timeoutMs: number, fetcher: Fetch): Promise<Response> {
  const response = await fetcher(url, { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(timeoutMs) });
  if (response.ok) return response;
  const body = (await response.json().catch(() => null)) as { error?: { errors?: { reason?: unknown }[] } } | null;
  const reason = body?.error?.errors?.[0]?.reason;
  const known = typeof reason === "string" ? reason : "";
  if (response.status === 401 || SCOPE_REASONS.has(known)) throw new GoogleDriveError("reconnect_required", response.status);
  if (response.status === 429 || RATE_REASONS.has(known)) throw new GoogleDriveError("rate_limited", response.status);
  if (known === "exportSizeLimitExceeded") throw new GoogleDriveError("drive_export_too_large", response.status);
  if (response.status === 404) throw new GoogleDriveError("drive_file_missing", 404);
  if (response.status === 403) throw new GoogleDriveError("drive_forbidden", 403);
  throw new GoogleDriveError("unavailable", response.status);
}

/* ---------- Files ---------- */

export type DriveFile = {
  id: string;
  name: string;
  kind: "folder" | "file";
  mimeType: string;
  size: number | null;
  modifiedTime: string | null;
  sha256: string | null;
};

const FILE_FIELDS = "id,name,mimeType,size,modifiedTime,sha256Checksum";

/** Drive ids are URL-safe tokens; "root" is the top of My Drive. */
export function isDriveId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

export function mapFile(item: unknown): DriveFile | null {
  const raw = (item ?? {}) as Record<string, unknown>;
  if (typeof raw.id !== "string" || typeof raw.name !== "string" || typeof raw.mimeType !== "string") return null;
  // Drive sends int64 fields as strings.
  const size = typeof raw.size === "string" || typeof raw.size === "number" ? Number(raw.size) : NaN;
  return {
    id: raw.id,
    name: raw.name,
    kind: raw.mimeType === FOLDER_MIME ? "folder" : "file",
    mimeType: raw.mimeType,
    size: Number.isFinite(size) ? size : null,
    modifiedTime: typeof raw.modifiedTime === "string" ? raw.modifiedTime : null,
    sha256: typeof raw.sha256Checksum === "string" ? raw.sha256Checksum : null,
  };
}

/** One page of a folder, folders first then by name. */
export async function listFolder(
  accessToken: string,
  folderId = "root",
  pageToken: string | null = null,
  fetcher: Fetch = fetch,
): Promise<{ files: DriveFile[]; nextPageToken: string | null }> {
  if (!isDriveId(folderId)) throw new GoogleDriveError("drive_file_missing");
  const params = new URLSearchParams({
    q: `'${folderId}' in parents and trashed = false`,
    fields: `nextPageToken,files(${FILE_FIELDS})`,
    orderBy: "folder,name",
    pageSize: "100",
  });
  if (pageToken) params.set("pageToken", pageToken);
  const body = (await (await driveGet(accessToken, `${API}?${params.toString()}`, 30_000, fetcher)).json()) as { files?: unknown; nextPageToken?: unknown };
  if (!Array.isArray(body.files)) throw new GoogleDriveError("response_invalid");
  return { files: body.files.flatMap((item) => mapFile(item) ?? []), nextPageToken: typeof body.nextPageToken === "string" ? body.nextPageToken : null };
}

export async function fileMeta(accessToken: string, fileId: string, fetcher: Fetch = fetch): Promise<DriveFile> {
  if (!isDriveId(fileId)) throw new GoogleDriveError("drive_file_missing");
  const file = mapFile(await (await driveGet(accessToken, `${API}/${fileId}?fields=${FILE_FIELDS}`, 30_000, fetcher)).json());
  if (!file) throw new GoogleDriveError("response_invalid");
  return file;
}

const PDF = { mime: "application/pdf", extension: "pdf" };
const EXPORTS: Record<string, { mime: string; extension: string }> = {
  "application/vnd.google-apps.document": PDF,
  "application/vnd.google-apps.presentation": PDF,
  "application/vnd.google-apps.spreadsheet": { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", extension: "xlsx" },
};

/** What a Google-native file is exported as: Docs and Slides to PDF, Sheets to Excel. Null for every other type. */
export function exportTarget(mimeType: string): { mime: string; extension: string } | null {
  return EXPORTS[mimeType] ?? null;
}

export type ImportPlan = { title: string; mime: string; exportMime: string | null } | { reason: string; code: "mime_invalid" | "document_too_large" };

/** How a Drive file would be stored in Files, or the short reason it cannot be. */
export function importPlan(file: DriveFile): ImportPlan {
  if (file.kind === "folder") return { reason: "Folders are opened, not imported", code: "mime_invalid" };
  const name = file.name.trim() || "Untitled";
  if (file.mimeType.startsWith("application/vnd.google-apps.")) {
    const target = exportTarget(file.mimeType);
    if (!target) return { reason: "This Google file type cannot be exported", code: "mime_invalid" };
    return { title: `${name.slice(0, 159 - target.extension.length)}.${target.extension}`, mime: target.mime, exportMime: target.mime };
  }
  // The stored type comes from the extension, as for uploads; a name without one falls back to Drive's own type.
  const extension = ACCEPTED_EXTENSIONS.find((ext) => mimeFromName(`x${ext}`) === file.mimeType);
  const mime = mimeFromName(name) ?? (extension ? file.mimeType : null);
  if (!mime) return { reason: "File type not supported", code: "mime_invalid" };
  if (file.size === 0) return { reason: "Empty file", code: "document_too_large" };
  if (file.size !== null && file.size > MAX_FILE_BYTES) return { reason: "Larger than 50 MB", code: "document_too_large" };
  return { title: name.slice(0, 160), mime, exportMime: null };
}

/**
 * The file's bytes: the file itself, or its export when `exportMime` is set.
 * The body is read as a stream and dropped once it passes 50 MB. Google's
 * export endpoint has its own cap of about 10 MB (drive_export_too_large).
 */
export async function download(accessToken: string, fileId: string, exportMime: string | null = null, fetcher: Fetch = fetch): Promise<Uint8Array> {
  if (!isDriveId(fileId)) throw new GoogleDriveError("drive_file_missing");
  const url = exportMime ? `${API}/${fileId}/export?mimeType=${encodeURIComponent(exportMime)}` : `${API}/${fileId}?alt=media`;
  const response = await driveGet(accessToken, url, 120_000, fetcher);
  if (!response.body) throw new GoogleDriveError("response_invalid");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_FILE_BYTES) {
      await reader.cancel();
      throw new GoogleDriveError("document_too_large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
