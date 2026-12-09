"use client";

import { useMemo } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { useToast } from "@/components/business-os/ui/overlay";
import { useDueLabel } from "@/components/business-os/admin/sections/task-meta";
import type { TaskStore } from "@/components/business-os/admin/tasks/use-task-store";
import type { TaskRow, TaskStatus } from "@/lib/business-os/tasks/types";

export type TaskActions = ReturnType<typeof useTaskActions>;

/** The one-tap changes a row, a card or a menu makes, with their toasts. */
export function useTaskActions(store: Pick<TaskStore, "patch" | "remove">, today: string) {
  const { patch, remove } = store;
  const t = useBosT();
  const toast = useToast();
  const dueLabel = useDueLabel();
  return useMemo(() => {
    const setStatus = async (task: TaskRow, status: TaskStatus, quiet = false) => {
      if (task.status === status) return;
      const completedAt = status === "done" ? new Date().toISOString() : null;
      const result = await patch(task.id, { status, completedAt }, { status });
      if (!result.ok || quiet) return;
      if (result.next?.dueOn) {
        toast(t("sections.tasks.toast.nextScheduled", { date: dueLabel(result.next.dueOn, today) }));
      } else if (status === "done") {
        toast(t("sections.tasks.toast.done"), "ok", { label: t("sections.tasks.toast.undo"), onClick: () => void setStatus(result.row, task.status, true) });
      } else if (task.status === "done" || task.status === "cancelled") {
        toast(t("sections.tasks.toast.reopened"));
      }
    };
    return {
      setStatus,
      toggleDone: (task: TaskRow) => setStatus(task, task.status === "done" ? "open" : "done"),
      remove: (task: TaskRow) => remove(task.id),
    };
  }, [patch, remove, t, toast, dueLabel, today]);
}
