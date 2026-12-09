"use client";

import { useCallback, useEffect, useState } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { businessGet, businessPost } from "@/components/business-os/business-post";
import { Sheet, useIsMobile, useToast } from "@/components/business-os/ui/overlay";
import { QuickAdd } from "@/components/business-os/admin/tasks/quick-add";
import { announceTask, explainTaskError, type SaveResult } from "@/components/business-os/admin/tasks/use-task-store";
import { parseTask, type TaskMember } from "@/lib/business-os/tasks/types";

const OPEN_EVENT = "bos:task-quick-add";

/** Open the quick-add sheet from anywhere (⌘K, the phone "+"). */
export function openTaskQuickAdd(prefill: { project?: string | null } = {}) {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: prefill }));
}

/** London's civil date, matching the server's `londonDate`. */
function londonToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** One quick-add sheet for the whole admin, mounted once in the shell. */
export function QuickAddSheet({ projects, me }: { projects: { slug: string; name: string }[]; me: string }) {
  const t = useBosT();
  const toast = useToast();
  const mobile = useIsMobile();
  const [open, setOpen] = useState<{ project: string | null } | null>(null);
  const [members, setMembers] = useState<TaskMember[] | null>(null);

  useEffect(() => {
    const onOpen = (event: Event) => setOpen({ project: (event as CustomEvent<{ project?: string | null }>).detail?.project ?? null });
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  // The team is only needed for @names; fetch it the first time the sheet opens.
  useEffect(() => {
    if (!open || members) return;
    void businessGet("/api/business-os/team")
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { members?: { userId?: unknown; email?: unknown; role?: unknown }[] } | null) => {
        const list = (payload?.members ?? []).flatMap((m) => (typeof m.userId === "string" && typeof m.email === "string" ? [{ userId: m.userId, email: m.email, role: String(m.role ?? "") }] : []));
        setMembers(list);
      })
      .catch(() => setMembers([]));
  }, [open, members]);

  const create = useCallback(
    async (body: Record<string, unknown>): Promise<SaveResult> => {
      const saved = await businessPost("/api/business-os/tasks", body);
      if (!saved.ok) {
        toast(explainTaskError(saved.payload, t), "bad");
        return { ok: false };
      }
      const row = parseTask(saved.payload.result);
      if (!row) return { ok: false };
      announceTask(row);
      return { ok: true, row, next: null };
    },
    [t, toast],
  );

  return (
    <Sheet open={open !== null} onClose={() => setOpen(null)} title={t("sections.tasks.quick.label")} kind={mobile ? "sheet" : "dialog"}>
      {open ? (
        <QuickAdd
          today={londonToday()}
          projects={projects}
          members={members ?? []}
          me={me}
          defaultProject={open.project}
          create={create}
          autoFocus
          onCreated={({ row }) => {
            setOpen(null);
            toast(t("sections.tasks.toast.added"), "ok", {
              label: t("sections.tasks.toast.open"),
              onClick: () => window.location.assign(`/admin?section=tasks&task=${row.id}`),
            });
          }}
        />
      ) : null}
    </Sheet>
  );
}
