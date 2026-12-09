"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { useToast } from "@/components/business-os/ui/overlay";
import { TaskItem, type TaskContext } from "@/components/business-os/admin/tasks/task-row";
import { BOARD_COLUMNS, boardColumns, type BoardColumn } from "@/lib/business-os/tasks/group";
import type { TaskRow } from "@/lib/business-os/tasks/types";

type Drag = { id: string; startX: number; startY: number; dx: number; dy: number; active: boolean; over: BoardColumn | null };

function columnAt(x: number, y: number): BoardColumn | null {
  const element = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-column]");
  const column = element?.dataset.column;
  return BOARD_COLUMNS.includes(column as BoardColumn) ? (column as BoardColumn) : null;
}

/**
 * To do / In progress / Done. Desktop: drag a card to another column (mouse or pen; Escape cancels).
 * Phones: one column at a time, picked above; cards keep the row's swipe and long-press.
 */
export function TaskBoard({ rows, context }: { rows: TaskRow[]; context: TaskContext }) {
  const t = useBosT();
  const toast = useToast();
  const columns = boardColumns(rows);
  const [shown, setShown] = useState<BoardColumn>("open");
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  });

  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const update = (next: Drag | null) => {
      dragRef.current = next;
      setDrag(next);
    };
    const onMove = (event: PointerEvent) => {
      const current = dragRef.current;
      if (!current) return;
      const dx = event.clientX - current.startX;
      const dy = event.clientY - current.startY;
      const active = current.active || Math.hypot(dx, dy) > 6;
      update({ ...current, dx, dy, active, over: active ? columnAt(event.clientX, event.clientY) : null });
    };
    const onUp = () => {
      const current = dragRef.current;
      update(null);
      if (!current?.active) return;
      // The release is not a click on the card.
      window.addEventListener("click", (event) => event.stopPropagation(), { capture: true, once: true });
      const task = rowsRef.current.find((row) => row.id === current.id);
      if (task && current.over && current.over !== task.status) {
        void context.actions.setStatus(task, current.over, true);
        toast(t("sections.tasks.toast.moved", { column: t(`sections.tasks.status.${current.over}`) }));
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") update(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("keydown", onKey);
    };
  }, [dragging, context.actions, t, toast]);

  const startDrag = (task: TaskRow) => (event: ReactPointerEvent<HTMLLIElement>) => {
    if (!context.canWrite || task.pending || event.pointerType === "touch" || event.button !== 0) return;
    if ((event.target as HTMLElement).closest(".bos-task__check, .bos-task__more")) return;
    const next = { id: task.id, startX: event.clientX, startY: event.clientY, dx: 0, dy: 0, active: false, over: null };
    dragRef.current = next;
    setDrag(next);
  };

  return (
    <div className="bos-board" data-dragging={drag?.active ? "" : undefined}>
      <div className="bos-seg bos-board__tabs" data-fill role="tablist" aria-label={t("sections.tasks.views.board")}>
        {BOARD_COLUMNS.map((column) => (
          <button key={column} type="button" role="tab" className="bos-seg__item" aria-selected={shown === column} onClick={() => setShown(column)}>
            {t(`sections.tasks.status.${column}`)}
            <span className="bos-task-group__count bos-num">{columns[column].length}</span>
          </button>
        ))}
      </div>
      <div className="bos-board__columns">
        {BOARD_COLUMNS.map((column) => (
          <section key={column} className="bos-board__column" data-column={column} data-shown={shown === column ? "" : undefined} data-over={drag?.over === column ? "" : undefined}>
            <h3 className="bos-task-group__head">
              <span>{t(`sections.tasks.status.${column}`)}</span>
              <span className="bos-task-group__count bos-num">{columns[column].length}</span>
            </h3>
            {columns[column].length === 0 ? <p className="bos-board__empty">{t("sections.tasks.board.empty")}</p> : null}
            <ul className="bos-task-list">
              {(column === "done" ? columns[column].slice(0, 30) : columns[column]).map((task) => {
                const dragged = drag?.active && drag.id === task.id;
                return (
                  <TaskItem
                    key={task.id}
                    task={task}
                    context={context}
                    variant="card"
                    itemProps={{
                      "data-dragged": dragged ? "" : undefined,
                      style: dragged ? ({ transform: `translate(${drag.dx}px, ${drag.dy}px) rotate(1.5deg)` } as CSSProperties) : undefined,
                      onPointerDown: startDrag(task),
                    }}
                  />
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
