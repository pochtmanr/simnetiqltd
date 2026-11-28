import assert from "node:assert/strict";
import test from "node:test";
import {
  GoogleDriveError,
  consentUrl,
  download,
  exchangeCode,
  exportTarget,
  fileMeta,
  importPlan,
  listFolder,
  readGoogleConfig,
  refreshAccess,
  type DriveFile,
  type GoogleConfig,
} from "@/lib/business-os/providers/google-drive";

const config: GoogleConfig = { clientId: "client-1", clientSecret: "secret-1", redirectUri: "https://ops.example.com/api/business-os/providers/google/callback" };
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fails = (code: string) => (error: unknown) => error instanceof GoogleDriveError && error.code === code;
const file = (extra: Partial<DriveFile>): DriveFile => ({ id: "f1", name: "Invoice.pdf", kind: "file", mimeType: "application/pdf", size: 1200, modifiedTime: null, sha256: null, ...extra });

test("drive: config needs the client id and secret; the redirect URI defaults to the site", () => {
  assert.equal(readGoogleConfig({}), null);
  assert.equal(readGoogleConfig({ GOOGLE_CLIENT_ID: "a" }), null);
  assert.equal(readGoogleConfig({ GOOGLE_CLIENT_ID: " ", GOOGLE_CLIENT_SECRET: "b" }), null);
  assert.deepEqual(readGoogleConfig({ GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b" }), {
    clientId: "a",
    clientSecret: "b",
    redirectUri: "https://simnetiq.com/api/business-os/providers/google/callback",
  });
  assert.equal(readGoogleConfig({ GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b", GOOGLE_REDIRECT_URI: "http://localhost:3000/cb" })?.redirectUri, "http://localhost:3000/cb");
});

test("drive: consent URL asks for read-only offline access", () => {
  const url = new URL(consentUrl(config, "st4te"));
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    client_id: "client-1",
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/drive.readonly",
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "false",
    state: "st4te",
  });
});

test("drive: code exchange and refresh; invalid_grant asks for a reconnect", async () => {
  const forms: Record<string, string>[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    assert.equal(String(input), "https://oauth2.googleapis.com/token");
    forms.push(Object.fromEntries(new URLSearchParams(String(init?.body))));
    return json({ access_token: "access-1", refresh_token: forms.length === 1 ? "refresh-1" : undefined });
  }) as typeof fetch;
  assert.deepEqual(await exchangeCode(config, "code-1", fetcher), { accessToken: "access-1", refreshToken: "refresh-1" });
  assert.equal(await refreshAccess(config, "refresh-1", fetcher), "access-1");
  assert.deepEqual(forms, [
    { grant_type: "authorization_code", code: "code-1", redirect_uri: config.redirectUri, client_id: "client-1", client_secret: "secret-1" },
    { grant_type: "refresh_token", refresh_token: "refresh-1", client_id: "client-1", client_secret: "secret-1" },
  ]);
  // An exchange that returns no refresh token cannot be stored.
  await assert.rejects(() => exchangeCode(config, "code-2", fetcher), fails("response_invalid"));

  const answer = (body: unknown, status: number) => (async () => json(body, status)) as typeof fetch;
  await assert.rejects(() => refreshAccess(config, "old", answer({ error: "invalid_grant" }, 400)), fails("reconnect_required"));
  await assert.rejects(() => refreshAccess(config, "x", answer({ error: "invalid_client" }, 401)), fails("unavailable"));
  await assert.rejects(() => refreshAccess(config, "x", answer({}, 429)), fails("rate_limited"));
});

test("drive: export mapping and what can be imported", () => {
  assert.deepEqual(exportTarget("application/vnd.google-apps.document"), { mime: "application/pdf", extension: "pdf" });
  assert.deepEqual(exportTarget("application/vnd.google-apps.presentation"), { mime: "application/pdf", extension: "pdf" });
  assert.deepEqual(exportTarget("application/vnd.google-apps.spreadsheet"), { mime: XLSX, extension: "xlsx" });
  assert.equal(exportTarget("application/vnd.google-apps.form"), null);
  assert.equal(exportTarget("application/pdf"), null);

  assert.deepEqual(importPlan(file({})), { title: "Invoice.pdf", mime: "application/pdf", exportMime: null });
  // A name without an extension falls back to Drive's type when Files accepts it.
  assert.deepEqual(importPlan(file({ name: "Scan 12" })), { title: "Scan 12", mime: "application/pdf", exportMime: null });
  assert.deepEqual(importPlan(file({ name: "Budget", mimeType: "application/vnd.google-apps.spreadsheet", size: null })), { title: "Budget.xlsx", mime: XLSX, exportMime: XLSX });
  assert.equal((importPlan(file({ name: "x".repeat(200), mimeType: "application/vnd.google-apps.document" })) as { title: string }).title.length, 160);

  assert.deepEqual(importPlan(file({ name: "clip.mp4", mimeType: "video/mp4" })), { reason: "File type not supported", code: "mime_invalid" });
  assert.deepEqual(importPlan(file({ mimeType: "application/vnd.google-apps.form" })), { reason: "This Google file type cannot be exported", code: "mime_invalid" });
  assert.deepEqual(importPlan(file({ size: 50 * 1024 * 1024 + 1 })), { reason: "Larger than 50 MB", code: "document_too_large" });
  assert.deepEqual(importPlan(file({ size: 0 })), { reason: "Empty file", code: "document_too_large" });
  assert.equal("reason" in importPlan(file({ kind: "folder", mimeType: "application/vnd.google-apps.folder" })), true);
});

test("drive: a folder page maps to files and folders, and passes the page token on", async () => {
  const seen: URL[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    seen.push(new URL(String(input)));
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer access-1");
    return json({
      nextPageToken: "page-2",
      files: [
        { id: "d1", name: "Contracts", mimeType: "application/vnd.google-apps.folder", modifiedTime: "2026-11-01T09:00:00.000Z" },
        { id: "f1", name: "Invoice.pdf", mimeType: "application/pdf", size: "1200", modifiedTime: "2026-11-02T09:00:00.000Z", sha256Checksum: "a".repeat(64) },
        { name: "no id" },
      ],
    });
  }) as typeof fetch;
  const page = await listFolder("access-1", "folder-9", "page-1", fetcher);
  assert.deepEqual(page, {
    nextPageToken: "page-2",
    files: [
      { id: "d1", name: "Contracts", kind: "folder", mimeType: "application/vnd.google-apps.folder", size: null, modifiedTime: "2026-11-01T09:00:00.000Z", sha256: null },
      { id: "f1", name: "Invoice.pdf", kind: "file", mimeType: "application/pdf", size: 1200, modifiedTime: "2026-11-02T09:00:00.000Z", sha256: "a".repeat(64) },
    ],
  });
  assert.equal(seen[0].origin + seen[0].pathname, "https://www.googleapis.com/drive/v3/files");
  assert.equal(seen[0].searchParams.get("q"), "'folder-9' in parents and trashed = false");
  assert.equal(seen[0].searchParams.get("orderBy"), "folder,name");
  assert.equal(seen[0].searchParams.get("pageSize"), "100");
  assert.equal(seen[0].searchParams.get("pageToken"), "page-1");

  await listFolder("access-1", undefined, null, fetcher);
  assert.equal(seen[1].searchParams.get("q"), "'root' in parents and trashed = false");
  assert.equal(seen[1].searchParams.has("pageToken"), false);
  // An id that could break out of the query never reaches Google.
  await assert.rejects(() => listFolder("access-1", "x' or '1", null, fetcher), fails("drive_file_missing"));
  assert.equal(seen.length, 2);
});

test("drive: Google's errors map to codes the UI can explain", async () => {
  const answer = (status: number, reason?: string) => (async () => json({ error: { errors: reason ? [{ reason }] : [] } }, status)) as typeof fetch;
  await assert.rejects(() => listFolder("t", "root", null, answer(401)), fails("reconnect_required"));
  await assert.rejects(() => listFolder("t", "root", null, answer(403, "insufficientPermissions")), fails("reconnect_required"));
  await assert.rejects(() => listFolder("t", "root", null, answer(403, "userRateLimitExceeded")), fails("rate_limited"));
  await assert.rejects(() => listFolder("t", "root", null, answer(429)), fails("rate_limited"));
  await assert.rejects(() => fileMeta("t", "f1", answer(404, "notFound")), fails("drive_file_missing"));
  await assert.rejects(() => download("t", "f1", null, answer(403, "cannotDownloadAbusiveFile")), fails("drive_forbidden"));
  await assert.rejects(() => download("t", "f1", "application/pdf", answer(403, "exportSizeLimitExceeded")), fails("drive_export_too_large"));
  await assert.rejects(() => listFolder("t", "root", null, answer(500)), fails("unavailable"));
  await assert.rejects(() => listFolder("t", "root", null, (async () => json({ files: "nope" })) as typeof fetch), fails("response_invalid"));
});

test("drive: download reads the file or its export, and stops past 50 MB", async () => {
  const urls: string[] = [];
  const fetcher = (async (input: string | URL | Request) => {
    urls.push(String(input));
    return new Response(new Uint8Array([37, 80, 68, 70, 45]));
  }) as typeof fetch;
  assert.deepEqual([...(await download("t", "f1", null, fetcher))], [37, 80, 68, 70, 45]);
  await download("t", "f1", "application/pdf", fetcher);
  assert.deepEqual(urls, ["https://www.googleapis.com/drive/v3/files/f1?alt=media", "https://www.googleapis.com/drive/v3/files/f1/export?mimeType=application%2Fpdf"]);

  let sent = 0;
  const chunk = new Uint8Array(8 * 1024 * 1024);
  const endless = (async () => new Response(new ReadableStream({ pull: (controller) => { sent += 1; controller.enqueue(chunk); } }))) as typeof fetch;
  await assert.rejects(() => download("t", "big", null, endless), fails("document_too_large"));
  assert.ok(sent < 12, "the stream is cancelled soon after the cap");
});
