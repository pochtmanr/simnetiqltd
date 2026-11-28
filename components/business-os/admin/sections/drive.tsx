"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { explainUpload } from "@/components/business-os/admin/upload";
import { businessPost, resultRecord } from "@/components/business-os/business-post";
import { FolderIcon } from "@/components/business-os/ui/icons";
import { useToast } from "@/components/business-os/ui/overlay";
import { Button, Card, CardHead, EmptyState, Notice, StatusPill } from "@/components/business-os/ui/primitives";
import { formatBytes } from "@/lib/business-os/files/kinds";
import { formatDate, humanize } from "@/lib/business-os/workspace/format";

type DriveItem = {
  id: string;
  name: string;
  kind: "folder" | "file";
  mimeType: string;
  size: number | null;
  modifiedTime: string | null;
  importable: boolean;
  reason: string | null;
};
type DriveState = { configured: boolean; connected: boolean; reconnect: boolean; owner: boolean };
type ImportResult = { status: "importing" | "imported" | "duplicate" | "failed"; error?: string };

const PARALLEL_IMPORTS = 3;
const CONNECT_CONFIRM = "Change the Google Drive connection";

const DRIVE_ERRORS: Record<string, string> = {
  reconnect_required: "Google no longer accepts the saved connection. The owner needs to reconnect.",
  drive_not_connected: "Google Drive is not connected.",
  drive_file_missing: "The file is no longer in Drive.",
  drive_forbidden: "Google does not allow this file to be downloaded.",
  drive_export_too_large: "Too large for Google to export (about 10 MB). Download it from Drive and upload it here instead.",
  rate_limited: "Too many requests. Wait a minute and try again.",
  google_unconfigured: "Google Drive is not configured on the server.",
  token_key_missing: "BUSINESS_OS_TOKEN_KEY is missing or not 32 bytes, so the token cannot be read.",
};

function explainDrive(payload: Record<string, unknown>): string {
  return (typeof payload.error === "string" && DRIVE_ERRORS[payload.error]) || explainUpload(payload);
}

/** What the redirect back from Google means, keyed by the `drive` query value. */
const CALLBACK_NOTICE: Record<string, { tone: "ok" | "warn" | "bad"; text: string }> = {
  connected: { tone: "ok", text: "Google Drive is connected." },
  declined: { tone: "warn", text: "The connection was declined in Google. Nothing was changed." },
  state_mismatch: { tone: "bad", text: "The connection link expired or was opened in another browser. Start again from Connect." },
  owner_required: { tone: "bad", text: "Only the owner can connect Google Drive. Sign in as the owner and try again." },
  exchange_failed: { tone: "bad", text: "Google refused the sign-in code. Check GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and the redirect URI, then try again." },
  save_failed: { tone: "bad", text: "The connection could not be saved. Try again." },
  google_unconfigured: { tone: "bad", text: DRIVE_ERRORS.google_unconfigured },
  token_key_missing: { tone: "bad", text: "BUSINESS_OS_TOKEN_KEY is missing or not 32 bytes, so the token cannot be stored safely." },
};

function callbackNotice(code: string | null) {
  if (!code || !/^[a-z_]{1,40}$/.test(code)) return null;
  return CALLBACK_NOTICE[code] ?? { tone: "bad" as const, text: `Connecting Google Drive failed (${humanize(code).toLowerCase()}).` };
}

function resultPill(result: ImportResult) {
  if (result.status === "importing") return <StatusPill tone="info" label="Importing" />;
  if (result.status === "imported") return <StatusPill tone="ok" label="Imported" />;
  if (result.status === "duplicate") return <StatusPill tone="muted" label="Already in Files" />;
  return <StatusPill tone="bad" label="Failed" />;
}

/** Google Drive in Files: connect (owner), browse folders, and copy chosen files into the current Files folder. */
export function DrivePanel({ folder, canWrite, onImported }: { folder: string; canWrite: boolean; onImported: () => void }) {
  const toast = useToast();
  // Google refuses OAuth inside embedded webviews, so the Telegram mini-app cannot start a connection.
  const embedded = usePathname().startsWith("/tg");
  const [state, setState] = useState<DriveState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [path, setPath] = useState<{ id: string; name: string }[]>([]);
  const [items, setItems] = useState<DriveItem[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(canWrite);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [results, setResults] = useState<Record<string, ImportResult>>({});

  const load = useCallback(async (folderId: string, pageToken: string | null) => {
    setLoading(true);
    setError(null);
    const response = await businessPost("/api/business-os/documents/drive/list", { folderId, pageToken });
    setLoading(false);
    const result = resultRecord(response.payload);
    if (!response.ok || !result) {
      setError(explainDrive(response.payload));
      return;
    }
    setState({ configured: result.configured === true, connected: result.connected === true, reconnect: result.reconnect === true, owner: result.owner === true });
    const files = Array.isArray(result.files) ? (result.files as DriveItem[]) : [];
    setItems((list) => (pageToken ? [...list, ...files] : files));
    setNextPageToken(typeof result.nextPageToken === "string" ? result.nextPageToken : null);
  }, []);

  useEffect(() => {
    setNotice(new URLSearchParams(window.location.search).get("drive"));
    if (canWrite) void load("root", null);
  }, [canWrite, load]);

  function open(next: { id: string; name: string }[]) {
    setPath(next);
    setSelected(new Set());
    setResults({});
    void load(next[next.length - 1]?.id ?? "root", null);
  }

  async function connect() {
    setBusy(true);
    const started = await businessPost("/api/business-os/providers/google/connect", {}, { confirm: CONNECT_CONFIRM });
    const url = resultRecord(started.payload)?.url;
    if (!started.ok || typeof url !== "string") {
      setBusy(false);
      toast(explainDrive(started.payload), "bad");
      return;
    }
    window.location.href = url;
  }

  async function disconnect() {
    if (!window.confirm("Disconnect Google Drive? Files already imported stay; nothing new can be imported until you connect again.")) return;
    setBusy(true);
    const done = await businessPost("/api/business-os/providers/google/disconnect", {}, { confirm: CONNECT_CONFIRM });
    setBusy(false);
    if (!done.ok) {
      toast(explainDrive(done.payload), "bad");
      return;
    }
    toast("Google Drive disconnected.");
    open([]);
  }

  async function importSelected() {
    const batch = items.filter((item) => selected.has(item.id));
    if (batch.length === 0) return;
    const target = folder;
    setBusy(true);
    setResults(Object.fromEntries(batch.map((item) => [item.id, { status: "importing" as const }])));
    let next = 0;
    let stored = 0;
    let failed = 0;
    async function worker() {
      while (next < batch.length) {
        const item = batch[next++];
        let result: ImportResult;
        try {
          const response = await businessPost("/api/business-os/documents/drive/import", { fileId: item.id, folder: target });
          const body = resultRecord(response.payload);
          if (!response.ok || !body) result = { status: "failed", error: explainDrive(response.payload) };
          else result = { status: typeof body.duplicateOf === "string" ? "duplicate" : "imported" };
        } catch {
          result = { status: "failed", error: "The import failed." };
        }
        if (result.status === "imported") stored += 1;
        if (result.status === "failed") failed += 1;
        setResults((map) => ({ ...map, [item.id]: result }));
      }
    }
    await Promise.all(Array.from({ length: Math.min(PARALLEL_IMPORTS, batch.length) }, worker));
    setBusy(false);
    setSelected(new Set());
    if (stored > 0) toast(stored === 1 ? "1 file imported" : `${stored} files imported`);
    if (failed > 0) toast(`${failed} of ${batch.length} imports failed`, "bad");
    if (stored > 0) onImported();
  }

  function toggle(id: string) {
    setSelected((set) => {
      const copy = new Set(set);
      if (!copy.delete(id)) copy.add(id);
      return copy;
    });
  }

  const shown = callbackNotice(notice);
  const browsing = state?.connected === true && !state.reconnect;
  const count = selected.size;
  const pill = !state ? null : state.reconnect ? (
    <StatusPill tone="bad" label="Reconnect needed" compact />
  ) : state.connected ? (
    <StatusPill tone="ok" label="Connected" compact />
  ) : (
    <StatusPill tone="muted" label="Not connected" compact />
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {shown ? <Notice tone={shown.tone}>{shown.text}</Notice> : null}
      <Card>
        <CardHead
          title={
            <span className="flex items-center gap-2">
              Google Drive
              {pill}
            </span>
          }
          meta="Read-only access. Chosen files are copied into Simnetiq storage; nothing in Drive is changed."
          actions={
            state?.configured && state.owner ? (
              browsing ? (
                <Button size="sm" variant="ghost" onClick={disconnect} disabled={busy}>
                  Disconnect
                </Button>
              ) : embedded ? null : (
                <Button size="sm" variant="primary" onClick={connect} disabled={busy}>
                  {busy ? "Opening Google…" : state.reconnect ? "Reconnect" : "Connect Google Drive"}
                </Button>
              )
            ) : null
          }
        />
        {!canWrite ? (
          <div className="p-4 md:p-5">
            <p className="bos-caption">Importing from Google Drive needs an owner or admin membership.</p>
          </div>
        ) : error ? (
          <div className="p-4 md:p-5">
            <Notice tone="bad" action={<Button size="sm" onClick={() => open(path)}>Retry</Button>}>
              {error}
            </Notice>
          </div>
        ) : !state ? (
          <div className="p-4 md:p-5">
            <p className="bos-caption">Loading…</p>
          </div>
        ) : !state.configured ? (
          <div className="p-4 md:p-5">
            <Notice tone="warn">
              Google Drive is not configured yet. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and BUSINESS_OS_TOKEN_KEY (steps under “Google Drive” in docs/BUSINESS_OS_INTEGRATIONS.md), then connect here.
            </Notice>
          </div>
        ) : !browsing ? (
          <div className="p-4 md:p-5">
            {state.reconnect ? <Notice tone="warn">Google no longer accepts the saved connection. While the Google app is in “Testing”, access expires after 7 days.</Notice> : null}
            {!state.owner ? (
              <p className="bos-caption">The owner connects Google Drive.</p>
            ) : embedded ? (
              <p className="bos-caption">Google does not allow sign-in inside Telegram. Open Business OS in a browser to connect.</p>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-3 p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="bos-crumbs" aria-label="Current Drive folder">
                <button type="button" aria-current={path.length === 0 ? "true" : undefined} onClick={() => open([])} disabled={busy}>
                  My Drive
                </button>
                {path.map((part, index) => (
                  <span key={part.id} className="inline-flex items-center gap-1">
                    <span className="bos-caption">/</span>
                    <button type="button" aria-current={index === path.length - 1 ? "true" : undefined} onClick={() => open(path.slice(0, index + 1))} disabled={busy}>
                      {part.name}
                    </button>
                  </span>
                ))}
              </div>
              <Button variant="primary" onClick={importSelected} disabled={busy || count === 0}>
                {busy ? "Importing…" : `Import ${count} ${count === 1 ? "file" : "files"} to ${folder || "All files"}`}
              </Button>
            </div>
            {items.length === 0 && !loading ? (
              <EmptyState icon={<FolderIcon />} title="This Drive folder is empty" />
            ) : (
              <ul className="bos-queue" style={{ padding: 0 }}>
                {items.map((item) => {
                  const result = results[item.id];
                  const note = result?.error ?? (item.kind === "file" && !item.importable ? item.reason : null);
                  return (
                    <li key={item.id} className="bos-queue__item">
                      {item.kind === "folder" ? (
                        <FolderIcon size={16} />
                      ) : (
                        <input
                          type="checkbox"
                          aria-label={`Select ${item.name}`}
                          title={item.importable ? undefined : (item.reason ?? undefined)}
                          checked={selected.has(item.id)}
                          disabled={!item.importable || busy}
                          onChange={() => toggle(item.id)}
                        />
                      )}
                      <span className="bos-queue__name" title={item.name}>
                        {item.kind === "folder" ? (
                          <button type="button" className="bos-link" onClick={() => open([...path, { id: item.id, name: item.name }])} disabled={busy}>
                            {item.name}
                          </button>
                        ) : (
                          item.name
                        )}
                        {note ? <span className="bos-caption block whitespace-normal">{note}</span> : null}
                      </span>
                      {item.kind === "file" ? <span className="bos-caption bos-num">{formatBytes(item.size)}</span> : null}
                      <span className="bos-caption">{formatDate(item.modifiedTime)}</span>
                      {result ? resultPill(result) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {loading ? <p className="bos-caption">Loading…</p> : null}
            {nextPageToken && !loading ? (
              <Button className="self-start" onClick={() => void load(path[path.length - 1]?.id ?? "root", nextPageToken)} disabled={busy}>
                Show more
              </Button>
            ) : null}
          </div>
        )}
      </Card>
    </div>
  );
}
