"use client";

import { useBosT } from "@/components/business-os/i18n-provider";
import { TaskItem, type TaskContext } from "@/components/business-os/admin/tasks/task-row";
import { groupTasks } from "@/lib/business-os/tasks/group";
import type { TaskRow } from "@/lib/business-os/tasks/types";

/** Overdue, Today, Next 7 days, Later, No date; Done folded away at the bottom. */
export function TaskList({ rows, context }: { rows: TaskRow[]; context: TaskContext }) {
  const t = useBosT();
  const groups = groupTasks(rows, context.today);
  return (
    <div className="bos-task-groups">
      {groups.map((group) => {
        const head = (
          <>
            <span>{t(`sections.tasks.groups.${group.key}`)}</span>
            <span className="bos-task-group__count bos-num">{group.rows.length}</span>
          </>
        );
        const list = (
          <ul className="bos-task-list">
            {group.rows.map((task) => (
              <TaskItem key={task.id} task={task} context={context} />
            ))}
          </ul>
        );
        if (group.key === "done") {
          return (
            <details key={group.key} className="bos-task-group" data-group={group.key}>
              <summary className="bos-task-group__head">{head}</summary>
              {list}
            </details>
          );
        }
        return (
          <section key={group.key} className="bos-task-group" data-group={group.key}>
            <h3 className="bos-task-group__head">{head}</h3>
            {list}
          </section>
        );
      })}
    </div>
  );
}
