"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { businessPost, explainFinanceError } from "@/components/business-os/business-post";
import { useToast } from "@/components/business-os/ui/overlay";
import { parseTask, type TaskRow } from "@/lib/business-os/tasks/types";

const KNOWN_ERRORS = /^(task_[a-z_]+|invalid_body|forbidden)$/;
export const TASK_SAVED_EVENT = "bos-task-saved";
const UNDO_MS = 6000;

export function explainTaskError(payload: Record<string, unknown>, t: ReturnType<typeof useBosT>): string {
  const code = typeof payload.error === "string" ? payload.error : "";
  if (KNOWN_ERRORS.test(code)) {
    const text = t(`sections.tasks.errors.${code}`);
    if (!text.startsWith("sections.")) return text;
  }
  return explainFinanceError(payload);
}

/** Tell any mounted task list about a task saved somewhere else (the global quick add, a project card). */
export function announceTask(row: TaskRow) {
  window.dispatchEvent(new CustomEvent<TaskRow>(TASK_SAVED_EVENT, { detail: row }));
}

type Local = Record<string, TaskRow | null>;
export type SaveResult = { ok: true; row: TaskRow; next: TaskRow | null } | { ok: false };

/**
 * Tasks with optimistic changes on top of what the server sent.
 * A change shows at once; the server's reply (the full task) replaces it, and a failure puts back what was shown.
 * Changes to one task go out one after another, and a reply to an older change never overwrites a newer one.
 * Fresh server props (after a navigation) drop every local change.
 */
export function useTaskStore(loaded: TaskRow[]) {
  const t = useBosT();
  const toast = useToast();
  const [local, setLocal] = useState<Local>({});
  const [base, setBase] = useState(loaded);
  if (base !== loaded) {
    setBase(loaded);
    setLocal({});
  }

  const rows = useMemo(() => {
    const seen = new Set<string>();
    const merged: TaskRow[] = [];
    for (const row of loaded) {
      seen.add(row.id);
      const change = row.id in local ? local[row.id] : row;
      if (change) merged.push(change);
    }
    for (const [id, row] of Object.entries(local)) if (!seen.has(id) && row) merged.push(row);
    return merged;
  }, [loaded, local]);

  const rowsRef = useRef(rows);
  const localRef = useRef(local);
  useEffect(() => {
    rowsRef.current = rows;
    localRef.current = local;
  });

  const queue = useRef(new Map<string, Promise<unknown>>());
  const versions = useRef(new Map<string, number>());
  const deletes = useRef(new Map<string, { timer: number; send: () => void }>());

  const put = useCallback((id: string, row: TaskRow | null | undefined) => {
    setLocal((current) => {
      const next = { ...current };
      if (row === undefined) delete next[id];
      else next[id] = row;
      return next;
    });
  }, []);

  const upsert = useCallback((row: TaskRow) => put(row.id, row), [put]);

  useEffect(() => {
    const onSaved = (event: Event) => {
      const row = (event as CustomEvent<TaskRow>).detail;
      if (row?.id) upsert(row);
    };
    window.addEventListener(TASK_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(TASK_SAVED_EVENT, onSaved);
  }, [upsert]);

  /** Change a task now and save it. `body` uses the API's field names; `change` is how the row looks meanwhile. */
  const patch = useCallback(
    (id: string, change: Partial<TaskRow>, body: Record<string, unknown>): Promise<SaveResult> => {
      const current = rowsRef.current.find((row) => row.id === id);
      if (!current || current.pending) return Promise.resolve({ ok: false });
      const had = id in localRef.current;
      const previous = localRef.current[id];
      const version = (versions.current.get(id) ?? 0) + 1;
      versions.current.set(id, version);
      put(id, { ...current, ...change });

      const run = async (): Promise<SaveResult> => {
        const saved = await businessPost("/api/business-os/tasks", { id, ...body });
        const latest = versions.current.get(id) === version;
        if (!saved.ok) {
          if (latest) put(id, had ? previous : undefined);
          toast(explainTaskError(saved.payload, t), "bad");
          return { ok: false };
        }
        const result = saved.payload.result as Record<string, unknown> | undefined;
        const row = parseTask(result);
        const next = parseTask(result?.next);
        if (row && latest) put(id, row);
        if (next) put(next.id, next);
        return row ? { ok: true, row, next } : { ok: false };
      };
      const chained = (queue.current.get(id) ?? Promise.resolve()).then(run, run);
      queue.current.set(id, chained);
      return chained;
    },
    [put, t, toast],
  );

  /** Add a task now (shown as pending) and save it. */
  const create = useCallback(
    async (body: Record<string, unknown>, draft: Omit<TaskRow, "id" | "createdAt" | "updatedAt" | "completedAt">): Promise<SaveResult> => {
      const tempId = `tmp-${crypto.randomUUID()}`;
      const now = new Date().toISOString();
      put(tempId, { ...draft, id: tempId, createdAt: now, updatedAt: now, completedAt: null, pending: true });
      const saved = await businessPost("/api/business-os/tasks", body);
      put(tempId, undefined);
      if (!saved.ok) {
        toast(explainTaskError(saved.payload, t), "bad");
        return { ok: false };
      }
      const row = parseTask(saved.payload.result);
      if (!row) return { ok: false };
      put(row.id, row);
      return { ok: true, row, next: null };
    },
    [put, t, toast],
  );

  /** Hide a task now; it is deleted after the undo window, or at once when the list goes away. */
  const remove = useCallback(
    (id: string) => {
      const had = id in localRef.current;
      const previous = localRef.current[id];
      put(id, null);
      const send = () => {
        deletes.current.delete(id);
        void businessPost("/api/business-os/tasks/delete", { taskId: id }).then((done) => {
          if (done.ok) return;
          put(id, had ? previous : undefined);
          toast(explainTaskError(done.payload, t), "bad");
        });
      };
      const timer = window.setTimeout(send, UNDO_MS);
      deletes.current.set(id, { timer, send });
      toast(t("sections.tasks.toast.deleted"), "ok", {
        label: t("sections.tasks.toast.undo"),
        onClick: () => {
          const pending = deletes.current.get(id);
          if (!pending) return;
          window.clearTimeout(pending.timer);
          deletes.current.delete(id);
          put(id, had ? previous : undefined);
        },
      });
    },
    [put, t, toast],
  );

  useEffect(() => {
    const pending = deletes.current;
    // Leaving the page: the normal post first fetches a CSRF token, which a closing page never gets to send.
    // Send with keepalive and the token from the cookie instead, so the delete survives the navigation.
    const flush = () => {
      const raw = document.cookie.split("; ").find((row) => row.startsWith("bos_csrf="));
      const csrf = raw ? decodeURIComponent(raw.slice("bos_csrf=".length)) : "";
      for (const [id, { timer, send }] of [...pending.entries()]) {
        window.clearTimeout(timer);
        if (!csrf) {
          send();
          continue;
        }
        pending.delete(id);
        void fetch("/api/business-os/tasks/delete", {
          method: "POST",
          keepalive: true,
          credentials: "same-origin",
          headers: { "content-type": "application/json", "x-business-os-csrf": csrf },
          body: JSON.stringify({ taskId: id }),
        });
      }
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  return { rows, patch, create, remove, upsert };
}

export type TaskStore = ReturnType<typeof useTaskStore>;
