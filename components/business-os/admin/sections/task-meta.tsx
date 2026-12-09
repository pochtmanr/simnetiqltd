"use client";

import { useBosLocale, useBosT } from "@/components/business-os/i18n-provider";
import { CheckIcon, NoteIcon, RepeatIcon, TagIcon } from "@/components/business-os/ui/icons";
import { StatusPill } from "@/components/business-os/ui/primitives";
import { daysUntil } from "@/lib/business-os/company/deadlines";
import { isClosed, type TaskRow } from "@/lib/business-os/tasks/types";
import { formatDate } from "@/lib/business-os/workspace/format";

export { isClosed };

export function useDueLabel() {
  const t = useBosT();
  const locale = useBosLocale();
  return (due: string, today: string) => {
    const days = daysUntil(due, today);
    if (days === 0) return t("sections.tasks.meta.today");
    if (days === 1) return t("sections.tasks.meta.tomorrow");
    return formatDate(due, undefined, locale);
  };
}

/** Due date, status, project and small markers for checklist, repeat, link and notes. */
export function TaskMeta({ task, today, projects, showAgent = true }: { task: TaskRow; today: string; projects: { slug: string; name: string }[]; showAgent?: boolean }) {
  const t = useBosT();
  const dueLabel = useDueLabel();
  const days = task.dueOn ? daysUntil(task.dueOn, today) : null;
  const project = projects.find((item) => item.slug === task.projectSlug)?.name;
  const ticked = task.checklist.filter((item) => item.done).length;
  return (
    <span className="bos-task-meta">
      {task.dueOn && !isClosed(task) ? (
        <StatusPill
          tone={days !== null && days < 0 ? "bad" : days !== null && days <= 1 ? "warn" : "muted"}
          label={days !== null && days < 0 ? t("sections.tasks.meta.overdueSince", { date: dueLabel(task.dueOn, today) }) : dueLabel(task.dueOn, today)}
        />
      ) : null}
      {showAgent && task.assignee === "agent" ? <StatusPill tone="info" label={t("sections.tasks.meta.forAgent")} /> : null}
      {task.status === "doing" ? <StatusPill tone="info" label={t("sections.tasks.meta.inProgress")} /> : null}
      {project ? (
        <span className="bos-task-meta__item">
          <TagIcon size={12} aria-hidden />
          {project}
        </span>
      ) : null}
      {task.checklist.length ? (
        <span className="bos-task-meta__item bos-num" title={t("sections.tasks.meta.checklist", { done: String(ticked), total: String(task.checklist.length) })} data-complete={ticked === task.checklist.length ? "" : undefined}>
          <CheckIcon size={12} aria-hidden />
          {`${ticked}/${task.checklist.length}`}
        </span>
      ) : null}
      {task.recurrence ? (
        <span className="bos-task-meta__item" title={t("sections.tasks.meta.repeats")} aria-label={t("sections.tasks.meta.repeats")} role="img">
          <RepeatIcon size={12} />
        </span>
      ) : null}
      {task.noteId || task.documentId || task.notes ? (
        <span className="bos-task-meta__item" title={task.noteId || task.documentId ? t("sections.tasks.meta.linked") : t("sections.tasks.meta.hasNotes")} aria-label={task.noteId || task.documentId ? t("sections.tasks.meta.linked") : t("sections.tasks.meta.hasNotes")} role="img">
          <NoteIcon size={12} />
        </span>
      ) : null}
    </span>
  );
}
