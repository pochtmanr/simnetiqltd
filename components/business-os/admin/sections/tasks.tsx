"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useBosT } from "@/components/business-os/i18n-provider";
import { businessPost, explainFinanceError } from "@/components/business-os/business-post";
import { CheckCircleIcon, TrashIcon } from "@/components/business-os/ui/icons";
import { useToast } from "@/components/business-os/ui/overlay";
import { isClosed, TaskMeta } from "@/components/business-os/admin/sections/task-meta";
import { Button, Card, CardHead, EmptyState, Input, Notice, Select } from "@/components/business-os/ui/primitives";
import type { TaskList, TaskRow } from "@/lib/business-os/tasks/load";

function explain(payload: Record<string, unknown>, t: ReturnType<typeof useBosT>): string {
  const code = typeof payload.error === "string" ? payload.error : "";
  if (code === "invalid_body" || code === "forbidden") return t(`sections.tasks.errors.${code}`);
  return explainFinanceError(payload);
}

/** Next steps for the owner and for the agent. The agent reads and updates the same list over MCP. */
export function Tasks({ tasks, projects, today, canWrite }: { tasks: TaskList | undefined; projects: { slug: string; name: string }[]; today: string; canWrite: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const t = useBosT();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (!tasks || "error" in tasks) return <Notice tone="bad">{t("sections.tasks.loadError")}</Notice>;
  const open = tasks.rows.filter((task) => !isClosed(task));
  const closed = tasks.rows.filter(isClosed).slice(0, 30);

  async function send(path: string, body: Record<string, unknown>, done: string): Promise<boolean> {
    setBusy(true);
    setProblem(null);
    const saved = await businessPost(path, body);
    setBusy(false);
    if (!saved.ok) {
      setProblem(explain(saved.payload, t));
      return false;
    }
    toast(done);
    router.refresh();
    return true;
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const ok = await send(
      "/api/business-os/tasks",
      { title: String(data.get("title") ?? ""), dueOn: String(data.get("dueOn") ?? ""), assignee: String(data.get("assignee") ?? "owner"), project: String(data.get("project") ?? "") },
      t("sections.tasks.toast.added"),
    );
    if (ok) form.reset();
  }

  const row = (task: TaskRow) => (
    <li key={task.id} className="bos-task" data-closed={isClosed(task) ? "" : undefined}>
      {canWrite ? (
        <button
          type="button"
          className="bos-task__check"
          aria-pressed={task.status === "done"}
          aria-label={task.status === "done" ? t("sections.tasks.reopen", { title: task.title }) : t("sections.tasks.markDone", { title: task.title })}
          disabled={busy}
          onClick={() =>
            void send(
              "/api/business-os/tasks",
              { id: task.id, status: task.status === "done" ? "open" : "done" },
              task.status === "done" ? t("sections.tasks.toast.reopened") : t("sections.tasks.toast.done"),
            )
          }
        >
          <CheckCircleIcon size={20} />
        </button>
      ) : null}
      <span className="bos-row__main">
        <span className="bos-task__title">{task.title}</span>
        {task.notes ? <span className="bos-caption whitespace-pre-line">{task.notes}</span> : null}
        <TaskMeta task={task} today={today} projects={projects} />
      </span>
      {canWrite ? (
        <Button variant="ghost" size="sm" iconOnly aria-label={t("sections.tasks.delete", { title: task.title })} disabled={busy} onClick={() => void send("/api/business-os/tasks/delete", { taskId: task.id }, t("sections.tasks.toast.deleted"))}>
          <TrashIcon size={16} />
        </Button>
      ) : null}
    </li>
  );

  return (
    <div className="bos-tasks">
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      {canWrite ? (
        <Card pad>
          <form className="bos-task-add" onSubmit={add}>
            <Input name="title" required maxLength={200} placeholder={t("sections.tasks.placeholder")} aria-label={t("sections.tasks.taskLabel")} />
            <Input name="dueOn" type="date" aria-label={t("sections.tasks.dueLabel")} />
            <Select name="assignee" aria-label={t("sections.tasks.assigneeLabel")} defaultValue="owner">
              <option value="owner">{t("sections.tasks.forMe")}</option>
              <option value="agent">{t("sections.tasks.forAgent")}</option>
            </Select>
            <Select name="project" aria-label={t("sections.tasks.projectLabel")} defaultValue="">
              <option value="">{t("sections.tasks.wholeCompany")}</option>
              {projects.map((project) => (
                <option key={project.slug} value={project.slug}>
                  {project.name}
                </option>
              ))}
            </Select>
            <Button type="submit" variant="primary" disabled={busy}>
              {t("sections.tasks.add")}
            </Button>
          </form>
        </Card>
      ) : null}

      <Card className="bos-tasks__list">
        <CardHead title={t("sections.tasks.todoTitle")} meta={t("sections.tasks.openMeta", { n: open.length })} />
        {open.length === 0 ? (
          <EmptyState icon={<CheckCircleIcon />} title={t("sections.tasks.emptyTitle")}>
            {t("sections.tasks.emptyBody")}
          </EmptyState>
        ) : (
          <ul className="bos-rows">{open.map(row)}</ul>
        )}
      </Card>

      {closed.length > 0 ? (
        <Card className="bos-tasks__list">
          <details>
            <summary className="bos-card__head cursor-pointer">
              <h3 className="bos-h3">{t("sections.tasks.doneTitle", { n: closed.length })}</h3>
            </summary>
            <ul className="bos-rows">{closed.map(row)}</ul>
          </details>
        </Card>
      ) : null}
    </div>
  );
}
