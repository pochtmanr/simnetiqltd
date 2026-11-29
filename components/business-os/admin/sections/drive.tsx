"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { explainUpload } from "@/components/business-os/admin/upload";
import { useBosT } from "@/components/business-os/i18n-provider";
import type { BosTranslate } from "@/lib/business-os/t";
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

const DRIVE_ERROR_KEYS: Record<string, string> = {
  reconnect_required: "reconnectRequired",
  drive_not_connected: "notConnected",
  drive_file_missing: "fileMissing",
  drive_forbidden: "forbidden",
  drive_export_too_large: "exportTooLarge",
  rate_limited: "rateLimited",
  google_unconfigured: "unconfigured",
  token_key_missing: "tokenKeyMissingRead",
};

function explainDrive(payload: Record<string, unknown>, t: BosTranslate): string {
  const code = payload.error;
  if (typeof code === "string") {
    const key = DRIVE_ERROR_KEYS[code];
    if (key) return t(`sections.files.drive.${key}`);
  }
  return explainUpload(payload, t);
}

const CALLBACK_KEYS: Record<string, { tone: "ok" | "warn" | "bad"; key: string }> = {
  connected: { tone: "ok", key: "callbackConnected" },
  declined: { tone: "warn", key: "callbackDeclined" },
  state_mismatch: { tone: "bad", key: "callbackStateMismatch" },
  owner_required: { tone: "bad", key: "callbackOwnerRequired" },
  exchange_failed: { tone: "bad", key: "callbackExchangeFailed" },
  save_failed: { tone: "bad", key: "callbackSaveFailed" },
  google_unconfigured: { tone: "bad", key: "unconfigured" },
  token_key_missing: { tone: "bad", key: "tokenKeyMissingStore" },
};

function callbackNotice(code: string | null, t: BosTranslate) {
  if (!code || !/^[a-z_]{1,40}$/.test(code)) return null;
  const known = CALLBACK_KEYS[code];
  if (known) return { tone: known.tone, text: t(`sections.files.drive.${known.key}`) };
  return { tone: "bad" as const, text: t("sections.files.drive.callbackFailedGeneric", { detail: humanize(code).toLowerCase() }) };
}

function resultPill(result: ImportResult, t: BosTranslate) {
  if (result.status === "importing") return <StatusPill tone="info" label={t("sections.files.drive.importing")} />;
  if (result.status === "imported") return <StatusPill tone="ok" label={t("sections.files.drive.imported")} />;
  if (result.status === "duplicate") return <StatusPill tone="muted" label={t("sections.files.drive.duplicate")} />;
  return <StatusPill tone="bad" label={t("sections.files.drive.failed")} />;
}

/** Google Drive in Files: connect (owner), browse folders, and copy chosen files into the current Files folder. */
export function DrivePanel({ folder, canWrite, onImported }: { folder: string; canWrite: boolean; onImported: () => void }) {
  const toast = useToast();
  const t = useBosT();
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
      setError(explainDrive(response.payload, t));
      return;
    }
    setState({ configured: result.configured === true, connected: result.connected === true, reconnect: result.reconnect === true, owner: result.owner === true });
    const files = Array.isArray(result.files) ? (result.files as DriveItem[]) : [];
    setItems((list) => (pageToken ? [...list, ...files] : files));
    setNextPageToken(typeof result.nextPageToken === "string" ? result.nextPageToken : null);
  }, [t]);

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
    const started = await businessPost("/api/business-os/providers/google/connect", {}, { confirm: t("sections.files.drive.confirmConnect") });
    const url = resultRecord(started.payload)?.url;
    if (!started.ok || typeof url !== "string") {
      setBusy(false);
      toast(explainDrive(started.payload, t), "bad");
      return;
    }
    window.location.href = url;
  }

  async function disconnect() {
    if (!window.confirm(t("sections.files.drive.disconnectConfirm"))) return;
    setBusy(true);
    const done = await businessPost("/api/business-os/providers/google/disconnect", {}, { confirm: t("sections.files.drive.confirmConnect") });
    setBusy(false);
    if (!done.ok) {
      toast(explainDrive(done.payload, t), "bad");
      return;
    }
    toast(t("sections.files.drive.disconnected"));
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
          if (!response.ok || !body) result = { status: "failed", error: explainDrive(response.payload, t) };
          else result = { status: typeof body.duplicateOf === "string" ? "duplicate" : "imported" };
        } catch {
          result = { status: "failed", error: t("sections.files.drive.importFailed") };
        }
        if (result.status === "imported") stored += 1;
        if (result.status === "failed") failed += 1;
        setResults((map) => ({ ...map, [item.id]: result }));
      }
    }
    await Promise.all(Array.from({ length: Math.min(PARALLEL_IMPORTS, batch.length) }, worker));
    setBusy(false);
    setSelected(new Set());
    if (stored > 0) toast(stored === 1 ? t("sections.files.drive.importedOne") : t("sections.files.drive.importedMany", { n: stored }));
    if (failed > 0) toast(t("sections.files.drive.importFailedMany", { failed, total: batch.length }), "bad");
    if (stored > 0) onImported();
  }

  function toggle(id: string) {
    setSelected((set) => {
      const copy = new Set(set);
      if (!copy.delete(id)) copy.add(id);
      return copy;
    });
  }

  const shown = callbackNotice(notice, t);
  const browsing = state?.connected === true && !state.reconnect;
  const count = selected.size;
  const pill = !state ? null : state.reconnect ? (
    <StatusPill tone="bad" label={t("sections.files.drive.reconnect")} compact />
  ) : state.connected ? (
    <StatusPill tone="ok" label={t("sections.files.drive.connected")} compact />
  ) : (
    <StatusPill tone="muted" label={t("sections.files.drive.notConnectedPill")} compact />
  );

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {shown ? <Notice tone={shown.tone}>{shown.text}</Notice> : null}
      <Card>
        <CardHead
          title={
            <span className="flex items-center gap-2">
              {t("sections.files.drive.title")}
              {pill}
            </span>
          }
          meta={t("sections.files.drive.meta")}
          actions={
            state?.configured && state.owner ? (
              browsing ? (
                <Button size="sm" variant="ghost" onClick={disconnect} disabled={busy}>
                  {t("sections.files.drive.disconnect")}
                </Button>
              ) : embedded ? null : (
                <Button size="sm" variant="primary" onClick={connect} disabled={busy}>
                  {busy ? t("sections.files.drive.opening") : state.reconnect ? t("sections.files.drive.reconnectBtn") : t("sections.files.drive.connect")}
                </Button>
              )
            ) : null
          }
        />
        {!canWrite ? (
          <div className="p-4 md:p-5">
            <p className="bos-caption">{t("sections.files.drive.needsRole")}</p>
          </div>
        ) : error ? (
          <div className="p-4 md:p-5">
            <Notice tone="bad" action={<Button size="sm" onClick={() => open(path)}>{t("common.retry")}</Button>}>
              {error}
            </Notice>
          </div>
        ) : !state ? (
          <div className="p-4 md:p-5">
            <p className="bos-caption">{t("common.loading")}</p>
          </div>
        ) : !state.configured ? (
          <div className="p-4 md:p-5">
            <Notice tone="warn">
              {t("sections.files.drive.unconfiguredNotice")}
            </Notice>
          </div>
        ) : !browsing ? (
          <div className="p-4 md:p-5">
            {state.reconnect ? <Notice tone="warn">{t("sections.files.drive.reconnectWarn")}</Notice> : null}
            {!state.owner ? (
              <p className="bos-caption">{t("sections.files.drive.ownerConnects")}</p>
            ) : embedded ? (
              <p className="bos-caption">{t("sections.files.drive.telegramHint")}</p>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-3 p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="bos-crumbs" aria-label={t("sections.files.drive.driveFolderAria")}>
                <button type="button" aria-current={path.length === 0 ? "true" : undefined} onClick={() => open([])} disabled={busy}>
                  {t("sections.files.drive.myDrive")}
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
                {busy
                  ? t("sections.files.drive.importingBtn")
                  : t("sections.files.drive.importTo", {
                      count,
                      files: count === 1 ? t("sections.files.drive.fileWordOne") : t("sections.files.drive.fileWordMany"),
                      dest: folder || t("sections.files.allFiles"),
                    })}
              </Button>
            </div>
            {items.length === 0 && !loading ? (
              <EmptyState icon={<FolderIcon />} title={t("sections.files.drive.driveEmpty")} />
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
                          aria-label={t("sections.files.drive.selectFile", { name: item.name })}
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
                      {result ? resultPill(result, t) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {loading ? <p className="bos-caption">Loading…</p> : null}
            {nextPageToken && !loading ? (
              <Button className="self-start" onClick={() => void load(path[path.length - 1]?.id ?? "root", nextPageToken)} disabled={busy}>
                {t("sections.files.drive.showMore")}
              </Button>
            ) : null}
          </div>
        )}
      </Card>
    </div>
  );
}
