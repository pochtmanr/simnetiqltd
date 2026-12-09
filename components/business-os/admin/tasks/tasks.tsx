"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { useBosT } from "@/components/business-os/i18n-provider";
import { CheckCircleIcon, ChevronDownIcon, TagIcon } from "@/components/business-os/ui/icons";
import { Popover, useSheetClose } from "@/components/business-os/ui/overlay";
import { EmptyState, Notice } from "@/components/business-os/ui/primitives";
import { QuickAdd } from "@/components/business-os/admin/tasks/quick-add";
import { TaskBoard } from "@/components/business-os/admin/tasks/task-board";
import { TaskList } from "@/components/business-os/admin/tasks/task-list";
import type { TaskContext } from "@/components/business-os/admin/tasks/task-row";
import { TaskSheet } from "@/components/business-os/admin/tasks/task-sheet";
import { useTaskActions } from "@/components/business-os/admin/tasks/task-actions";
import { useTaskStore } from "@/components/business-os/admin/tasks/use-task-store";
import { filterTasks, type TaskWho } from "@/lib/business-os/tasks/group";
import { parseTaskParams, withTaskParams, type TaskParams } from "@/lib/business-os/tasks/params";
import { isClosed, type TaskList as TaskListData, type TaskMember, type TaskRow } from "@/lib/business-os/tasks/types";

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/** Keep the view, filter, project and open task in the address bar without a server round trip. */
function writeUrl(params: TaskParams, project: string | null) {
  const url = new URL(window.location.href);
  if (project) url.searchParams.set("project", project);
  else url.searchParams.delete("project");
  window.history.replaceState(window.history.state, "", withTaskParams(`${url.pathname}${url.search}`, params));
}

export function Tasks({
  tasks,
  projects,
  today,
  canWrite,
  me,
  project: initialProject,
}: {
  tasks: TaskListData | undefined;
  projects: { slug: string; name: string }[];
  today: string;
  canWrite: boolean;
  me: string;
  project: string | null;
}) {
  const t = useBosT();
  if (!tasks || "error" in tasks) return <Notice tone="bad">{t("sections.tasks.loadError")}</Notice>;
  return <TasksBody loaded={tasks.rows} members={tasks.members} projects={projects} today={today} canWrite={canWrite} me={me} initialProject={initialProject} />;
}

function TasksBody({
  loaded,
  members,
  projects,
  today,
  canWrite,
  me,
  initialProject,
}: {
  loaded: TaskRow[];
  members: TaskMember[];
  projects: { slug: string; name: string }[];
  today: string;
  canWrite: boolean;
  me: string;
  initialProject: string | null;
}) {
  const t = useBosT();
  const store = useTaskStore(loaded);
  const actions = useTaskActions(store, today);
  const search = useSearchParams();
  const params = useMemo(() => parseTaskParams(search), [search]);
  const wanted = search.get("project") ?? initialProject;
  const project = wanted && projects.some((p) => p.slug === wanted) ? wanted : null;
  const quickAdd = useRef<HTMLDivElement>(null);

  const update = useCallback((patch: Partial<TaskParams>, nextProject: string | null = project) => writeUrl({ ...params, ...patch }, nextProject), [params, project]);

  const open = useCallback((task: TaskRow) => update({ task: task.id }), [update]);
  const context: TaskContext = useMemo(() => ({ today, projects, members, me, canWrite, actions, open }), [today, projects, members, me, canWrite, actions, open]);

  const visible = useMemo(() => filterTasks(store.rows, { who: params.who, me, project }), [store.rows, params.who, me, project]);
  const counts = useMemo(() => {
    const openRows = store.rows.filter((task) => !isClosed(task) && (!project || task.projectSlug === project));
    return {
      all: openRows.length,
      mine: filterTasks(openRows, { who: "mine", me, project: null }).length,
      agent: filterTasks(openRows, { who: "agent", me, project: null }).length,
    };
  }, [store.rows, me, project]);
  const openTask = params.task ? (store.rows.find((task) => task.id === params.task) ?? null) : null;

  // "N" or "Q" jumps to quick add, like most task apps.
  useEffect(() => {
    if (!canWrite) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      if (document.querySelector("dialog[open]")) return;
      if (event.key.toLowerCase() !== "n" && event.key.toLowerCase() !== "q") return;
      event.preventDefault();
      quickAdd.current?.querySelector("input")?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canWrite]);

  const projectName = projects.find((p) => p.slug === project)?.name;
  const whoChips: [TaskWho, string, number][] = [
    ["all", t("sections.tasks.filters.all"), counts.all],
    ["mine", t("sections.tasks.filters.mine"), counts.mine],
    ["agent", t("sections.tasks.filters.agent"), counts.agent],
  ];
  const nothingOpen = visible.every(isClosed);

  return (
    <div className="bos-taskboard">
      <div className="bos-taskboard__top">
        {canWrite ? (
          <div ref={quickAdd}>
            <QuickAdd today={today} projects={projects} members={members} me={me} create={store.create} defaultProject={project} defaultAssignee={params.who === "agent" ? "agent" : null} />
          </div>
        ) : null}
        <div className="bos-taskboard__bar">
          <div className="bos-taskboard__filters" role="group" aria-label={t("sections.tasks.filters.label")}>
            {whoChips.map(([who, label, count]) => (
              <button key={who} type="button" className="bos-chip bos-filter-chip" aria-pressed={params.who === who} onClick={() => update({ who })}>
                {label}
                <span className="bos-filter-chip__count bos-num">{count}</span>
              </button>
            ))}
            {projects.length ? (
              <Popover
                label={
                  <>
                    <TagIcon size={14} />
                    <span className="truncate">{projectName ?? t("sections.tasks.filters.project")}</span>
                    <ChevronDownIcon size={14} />
                  </>
                }
                title={t("sections.tasks.filters.project")}
                variant="ghost"
                size="sm"
                buttonClassName={project ? "bos-chip bos-filter-chip bos-filter-chip--on" : "bos-chip bos-filter-chip"}
              >
                <ProjectMenu
                  projects={projects}
                  current={project}
                  onPick={(slug) => update({}, slug)}
                />
              </Popover>
            ) : null}
          </div>
          <div className="bos-seg" role="tablist" aria-label={t("sections.tasks.views.label")}>
            {(["list", "board"] as const).map((view) => (
              <button key={view} type="button" role="tab" className="bos-seg__item" aria-selected={params.view === view} onClick={() => update({ view })}>
                {t(`sections.tasks.views.${view}`)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {store.rows.length === 0 ? (
        <EmptyState icon={<CheckCircleIcon />} title={t("sections.tasks.empty.title")}>
          {canWrite ? t("sections.tasks.empty.body") : t("sections.tasks.empty.readOnly")}
        </EmptyState>
      ) : params.view === "board" ? (
        <TaskBoard rows={visible} context={context} />
      ) : (
        <>
          {nothingOpen ? (
            <EmptyState icon={<CheckCircleIcon />} title={params.who === "all" && !project ? t("sections.tasks.empty.title") : t("sections.tasks.empty.filtered")}>
              {params.who === "all" && !project ? t("sections.tasks.empty.body") : t("sections.tasks.empty.filteredBody")}
            </EmptyState>
          ) : null}
          <TaskList rows={visible} context={context} />
        </>
      )}

      <TaskSheet task={openTask} context={context} patch={store.patch} onClose={() => update({ task: null })} />
    </div>
  );
}

function ProjectMenu({ projects, current, onPick }: { projects: { slug: string; name: string }[]; current: string | null; onPick: (slug: string | null) => void }) {
  const t = useBosT();
  const close = useSheetClose();
  const item = (slug: string | null, label: string) => (
    <button
      key={slug ?? ""}
      type="button"
      role="menuitemradio"
      className="bos-menu-item"
      aria-checked={current === slug}
      onClick={() => {
        onPick(slug);
        close();
      }}
    >
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
  return (
    <div role="menu" className="bos-task-menu">
      {item(null, t("sections.tasks.filters.allProjects"))}
      {projects.map((project) => item(project.slug, project.name))}
    </div>
  );
}
