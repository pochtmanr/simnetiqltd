"use client";

import { useMemo } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { Card, CardHead, EmptyState } from "@/components/business-os/ui/primitives";
import { CheckCircleIcon } from "@/components/business-os/ui/icons";
import { QuickAdd } from "@/components/business-os/admin/tasks/quick-add";
import { useTaskActions } from "@/components/business-os/admin/tasks/task-actions";
import { TaskItem, type TaskContext } from "@/components/business-os/admin/tasks/task-row";
import { useTaskStore } from "@/components/business-os/admin/tasks/use-task-store";
import { groupTasks } from "@/lib/business-os/tasks/group";
import { isClosed, type TaskList, type TaskRow } from "@/lib/business-os/tasks/types";

const SHOWN = 6;

/** A project's open tasks on its page, most pressing first, with a quick add that files into the project. */
export function ProjectTasksCard({ tasks, project, projects, today, me, canWrite }: { tasks: TaskList | undefined; project: string; projects: { slug: string; name: string }[]; today: string; me: string; canWrite: boolean }) {
  const loaded = useMemo(() => (tasks && "rows" in tasks ? tasks.rows.filter((task) => task.projectSlug === project) : []), [tasks, project]);
  const members = useMemo(() => (tasks && "members" in tasks ? tasks.members : []), [tasks]);
  const t = useBosT();
  const store = useTaskStore(loaded);
  const actions = useTaskActions(store, today);
  const allHref = `/admin?section=tasks&project=${encodeURIComponent(project)}`;
  const context: TaskContext = useMemo(
    () => ({ today, projects, members, me, canWrite, actions, open: (task: TaskRow) => window.location.assign(`${allHref}&task=${task.id}`) }),
    [today, projects, members, me, canWrite, actions, allHref],
  );
  if (!tasks || "error" in tasks) return null;
  // Same order as the Tasks tab: overdue, today, the week, later, undated.
  const open = groupTasks(store.rows.filter((task) => !isClosed(task) && task.projectSlug === project), today).flatMap((group) => group.rows);
  return (
    <Card className="bos-project-tasks">
      <CardHead
        title={t("sections.tasks.projectCard.title")}
        meta={t("sections.tasks.openMeta", { n: String(open.length) })}
        actions={
          <a className="bos-caption bos-link" href={allHref}>
            {t("sections.tasks.projectCard.all")}
          </a>
        }
      />
      {open.length ? (
        <ul className="bos-task-list">
          {open.slice(0, SHOWN).map((task) => (
            <TaskItem key={task.id} task={task} context={context} />
          ))}
        </ul>
      ) : (
        <EmptyState icon={<CheckCircleIcon />} title={t("sections.tasks.projectCard.empty")} />
      )}
      {canWrite ? <QuickAdd compact today={today} projects={projects} members={members} me={me} defaultProject={project} create={store.create} /> : null}
    </Card>
  );
}
