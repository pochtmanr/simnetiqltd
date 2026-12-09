"use client";

import { useRef, useState, type CSSProperties, type HTMLAttributes, type PointerEvent as ReactPointerEvent } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { CheckIcon, CircleIcon, ClockIcon, MoreIcon, TrashIcon, XCircleIcon } from "@/components/business-os/ui/icons";
import { Popover, Sheet, useSheetClose } from "@/components/business-os/ui/overlay";
import { cx } from "@/components/business-os/ui/primitives";
import { TaskMeta } from "@/components/business-os/admin/sections/task-meta";
import { Avatar, assigneeValue } from "@/components/business-os/admin/tasks/avatar";
import type { TaskActions } from "@/components/business-os/admin/tasks/task-actions";
import { isClosed, type TaskMember, type TaskRow } from "@/lib/business-os/tasks/types";

export type TaskContext = {
  today: string;
  projects: { slug: string; name: string }[];
  members: TaskMember[];
  me: string;
  canWrite: boolean;
  actions: TaskActions;
  open: (task: TaskRow) => void;
};

const REVEAL = 152; // two 76px buttons behind the row
const COMPLETE_AT = 72;
const LONG_PRESS_MS = 480;

/** Open, status changes and delete: the same list in the desktop "⋯" popover and the phone long-press sheet. */
function TaskMenu({ task, context, onDone }: { task: TaskRow; context: TaskContext; onDone?: () => void }) {
  const t = useBosT();
  const closeSheet = useSheetClose();
  const close = () => {
    closeSheet();
    onDone?.();
  };
  const item = (label: string, icon: React.ReactNode, run: () => void, danger = false) => (
    <button
      type="button"
      role="menuitem"
      className="bos-menu-item"
      data-danger={danger ? "" : undefined}
      onClick={() => {
        close();
        run();
      }}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
  const { actions } = context;
  return (
    <div role="menu" className="bos-task-menu">
      {item(t("sections.tasks.menu.open"), <MoreIcon size={16} />, () => context.open(task))}
      {context.canWrite ? (
        <>
          {task.status === "open" ? item(t("sections.tasks.menu.start"), <ClockIcon size={16} />, () => void actions.setStatus(task, "doing")) : null}
          {task.status === "doing" ? item(t("sections.tasks.menu.stop"), <CircleIcon size={16} />, () => void actions.setStatus(task, "open")) : null}
          {isClosed(task)
            ? item(t("sections.tasks.menu.reopen"), <CircleIcon size={16} />, () => void actions.setStatus(task, "open"))
            : item(t("sections.tasks.menu.done"), <CheckIcon size={16} />, () => void actions.setStatus(task, "done"))}
          {!isClosed(task) ? item(t("sections.tasks.menu.cancel"), <XCircleIcon size={16} />, () => void actions.setStatus(task, "cancelled")) : null}
          {item(t("sections.tasks.menu.delete"), <TrashIcon size={16} />, () => actions.remove(task), true)}
        </>
      ) : null}
    </div>
  );
}

export function TaskCheck({ task, context }: { task: TaskRow; context: TaskContext }) {
  const t = useBosT();
  const done = task.status === "done";
  if (!context.canWrite) return <span className="bos-task__check" data-priority={task.priority} data-static="" aria-hidden />;
  return (
    <button
      type="button"
      className="bos-task__check"
      data-priority={task.priority}
      data-status={task.status}
      aria-pressed={done}
      aria-label={done ? t("sections.tasks.reopen", { title: task.title }) : t("sections.tasks.markDone", { title: task.title })}
      disabled={task.pending}
      onClick={() => void context.actions.toggleDone(task)}
    >
      <span className="bos-task__ring" aria-hidden>
        <CheckIcon size={14} strokeWidth={2.6} />
      </span>
    </button>
  );
}

/**
 * One task. Phones: swipe right to complete, swipe left for Start and Delete, long-press for the menu.
 * Desktop: a "⋯" menu on hover, right-click for the same menu. Tapping the text opens the task.
 */
export function TaskItem({ task, context, variant = "row", itemProps }: { task: TaskRow; context: TaskContext; variant?: "row" | "card"; itemProps?: HTMLAttributes<HTMLLIElement> & Record<`data-${string}`, string | undefined> }) {
  const t = useBosT();
  const [offset, setOffset] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [menu, setMenu] = useState(false);
  const [swiping, setSwiping] = useState(false);
  const gesture = useRef<{ x: number; y: number; base: number; axis: "x" | "y" | null; timer: number; pressed: boolean } | null>(null);
  const swallowClick = useRef(false);
  const swipeable = context.canWrite && !task.pending;

  const reset = () => {
    setOffset(0);
    setRevealed(false);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    // A moved touch or a long-press fires no click, so a flag left from the last gesture must not eat this tap.
    swallowClick.current = false;
    if (event.pointerType !== "touch" || !swipeable) return;
    const state = { x: event.clientX, y: event.clientY, base: revealed ? -REVEAL : 0, axis: null as "x" | "y" | null, timer: 0, pressed: false };
    state.timer = window.setTimeout(() => {
      if (state.axis) return;
      state.pressed = true;
      navigator.vibrate?.(8);
      setMenu(true);
    }, LONG_PRESS_MS);
    gesture.current = state;
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = gesture.current;
    if (!state || state.pressed) return;
    const dx = event.clientX - state.x;
    const dy = event.clientY - state.y;
    if (!state.axis) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        state.axis = "x";
        setSwiping(true);
        window.clearTimeout(state.timer);
        event.currentTarget.setPointerCapture(event.pointerId);
      } else if (Math.abs(dy) > 10) {
        state.axis = "y";
        window.clearTimeout(state.timer);
      }
    }
    if (state.axis === "x") setOffset(Math.max(-REVEAL - 24, Math.min(COMPLETE_AT + 40, state.base + dx)));
  };

  const onPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = gesture.current;
    gesture.current = null;
    if (!state) return;
    window.clearTimeout(state.timer);
    if (state.pressed) {
      swallowClick.current = true;
      return;
    }
    if (state.axis !== "x") return;
    setSwiping(false);
    swallowClick.current = true;
    if (event.type === "pointercancel") return reset();
    if (offset >= COMPLETE_AT) {
      reset();
      void context.actions.toggleDone(task);
    } else if (offset <= -REVEAL / 2) {
      setOffset(-REVEAL);
      setRevealed(true);
    } else reset();
  };

  const openTask = () => {
    if (swallowClick.current) {
      swallowClick.current = false;
      return;
    }
    if (revealed) return reset();
    context.open(task);
  };

  const who = assigneeValue(task);
  const statusLabel = task.status === "doing" ? t("sections.tasks.swipe.stop") : t("sections.tasks.swipe.doing");

  return (
    <li
      {...itemProps}
      className={cx("bos-task", variant === "card" && "bos-task--card")}
      data-closed={isClosed(task) ? "" : undefined}
      data-pending={task.pending ? "" : undefined}
      data-swipe={offset > 0 ? "done" : offset < 0 ? "actions" : undefined}
    >
      {swipeable ? (
        <div className="bos-task__under" aria-hidden={!revealed}>
          <span className="bos-task__under-done" style={{ opacity: Math.min(1, Math.max(0, offset) / COMPLETE_AT) }}>
            <CheckIcon size={18} strokeWidth={2.4} />
            {task.status === "done" ? t("sections.tasks.menu.reopen") : t("sections.tasks.swipe.done")}
          </span>
          <span className="bos-task__under-actions">
            <button
              type="button"
              className="bos-task__swipe-btn"
              data-tone="info"
              tabIndex={revealed ? 0 : -1}
              onClick={() => {
                reset();
                void context.actions.setStatus(task, task.status === "doing" ? "open" : "doing");
              }}
            >
              <ClockIcon size={18} />
              {statusLabel}
            </button>
            <button
              type="button"
              className="bos-task__swipe-btn"
              data-tone="bad"
              tabIndex={revealed ? 0 : -1}
              onClick={() => {
                reset();
                context.actions.remove(task);
              }}
            >
              <TrashIcon size={18} />
              {t("sections.tasks.swipe.delete")}
            </button>
          </span>
        </div>
      ) : null}
      <div
        className="bos-task__face"
        data-dragging={swiping ? "" : undefined}
        style={offset ? ({ transform: `translateX(${offset}px)` } as CSSProperties) : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onContextMenu={(event) => {
          if (!context.canWrite) return;
          event.preventDefault();
          setMenu(true);
        }}
      >
        <TaskCheck task={task} context={context} />
        <button type="button" className="bos-task__main" onClick={openTask} disabled={task.pending}>
          <span className="bos-task__title">{task.title}</span>
          <TaskMeta task={task} today={context.today} projects={context.projects} showAgent={false} />
        </button>
        {who && who !== context.me ? (
          <span className="bos-task__who">
            <Avatar value={who} members={context.members} me={context.me} />
          </span>
        ) : null}
        <span className="bos-task__more">
          <Popover label={<MoreIcon size={18} />} title={task.title} align="end" variant="ghost" size="sm" iconOnly ariaLabel={t("sections.tasks.menu.more", { title: task.title })}>
            <TaskMenu task={task} context={context} />
          </Popover>
        </span>
      </div>
      <Sheet open={menu} onClose={() => setMenu(false)} title={task.title}>
        <TaskMenu task={task} context={context} onDone={() => setMenu(false)} />
      </Sheet>
    </li>
  );
}
