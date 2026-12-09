"use client";

import { useEffect, useRef, useState } from "react";
import { useBosLocale, useBosT } from "@/components/business-os/i18n-provider";
import { businessGet, businessPost } from "@/components/business-os/business-post";
import { CloseIcon, DocumentIcon, NoteIcon, PlusIcon, SearchIcon, TrashIcon } from "@/components/business-os/ui/icons";
import { DateField } from "@/components/business-os/ui/date-picker";
import { Markdown } from "@/components/business-os/ui/markdown";
import { Sheet, useToast } from "@/components/business-os/ui/overlay";
import { Button, Field, Input, Select, Textarea } from "@/components/business-os/ui/primitives";
import { AssigneeSelect, assigneeBody, assigneeChange, assigneeValue } from "@/components/business-os/admin/tasks/avatar";
import type { TaskContext } from "@/components/business-os/admin/tasks/task-row";
import type { TaskStore } from "@/components/business-os/admin/tasks/use-task-store";
import { TASK_FREQS, TASK_PRIORITIES, TASK_STATUSES, type ChecklistItem, type TaskFreq, type TaskRow } from "@/lib/business-os/tasks/types";
import { formatDate } from "@/lib/business-os/workspace/format";

type Patch = TaskStore["patch"];

const newItemId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 8);

/** Edit a task. Every field saves on its own; there is no Save button. A bottom sheet on phones, a side panel on desktop. */
export function TaskSheet({ task, context, patch, onClose }: { task: TaskRow | null; context: TaskContext; patch: Patch; onClose: () => void }) {
  const t = useBosT();
  return (
    <Sheet open={task !== null} onClose={onClose} title={t("sections.tasks.sheetTitle")}>
      {task ? <TaskEditor key={task.id} task={task} context={context} patch={patch} onClose={onClose} /> : null}
    </Sheet>
  );
}

function TaskEditor({ task, context, patch, onClose }: { task: TaskRow; context: TaskContext; patch: Patch; onClose: () => void }) {
  const t = useBosT();
  const locale = useBosLocale();
  const readOnly = !context.canWrite;
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes ?? "");
  const [notesMode, setNotesMode] = useState<"write" | "preview">(task.notes ? "preview" : "write");
  const save = (change: Partial<TaskRow>, body: Record<string, unknown>) => void patch(task.id, change, body);

  const saveTitle = () => {
    const next = title.trim();
    if (!next) return setTitle(task.title);
    if (next !== task.title) save({ title: next }, { title: next });
  };
  const saveNotes = () => {
    const next = notes.trim() ? notes : "";
    if (next !== (task.notes ?? "")) save({ notes: next || null }, { notes: next || null });
  };

  return (
    <div className="bos-task-editor">
      <textarea
        className="bos-task-editor__title"
        value={title}
        rows={1}
        maxLength={200}
        readOnly={readOnly}
        aria-label={t("sections.tasks.fields.title")}
        onChange={(event) => setTitle(event.target.value.replace(/\n/g, " "))}
        onBlur={saveTitle}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
      />

      <div className="bos-seg" data-fill role="radiogroup" aria-label={t("sections.tasks.status.label")}>
        {TASK_STATUSES.map((status) => (
          <button
            key={status}
            type="button"
            role="radio"
            className="bos-seg__item"
            aria-checked={task.status === status}
            disabled={readOnly}
            onClick={() => save({ status, completedAt: status === "done" ? new Date().toISOString() : null }, { status })}
          >
            {t(`sections.tasks.status.${status}`)}
          </button>
        ))}
      </div>

      <div className="bos-task-editor__grid">
        <Field label={t("sections.tasks.fields.due")}>
          {readOnly ? (
            <p className="bos-input flex items-center">{task.dueOn ? formatDate(task.dueOn, undefined, locale) : "—"}</p>
          ) : (
          <DateField
            name="dueOn"
            defaultValue={task.dueOn}
            onChange={(value) => save({ dueOn: value || null, ...(value ? {} : { recurrence: null }) }, value ? { dueOn: value } : { dueOn: null, recurrence: null })}
          />
          )}
        </Field>
        <Field label={t("sections.tasks.assignee.label")}>
          <AssigneeSelect disabled={readOnly} value={assigneeValue(task)} members={context.members} me={context.me} onChange={(value) => save(assigneeChange(value), assigneeBody(value))} />
        </Field>
        <Field label={t("sections.tasks.fields.project")}>
          <Select value={task.projectSlug ?? ""} disabled={readOnly} onChange={(event) => save({ projectSlug: event.target.value || null }, { project: event.target.value || null })}>
            <option value="">{t("sections.tasks.fields.wholeCompany")}</option>
            {context.projects.map((project) => (
              <option key={project.slug} value={project.slug}>
                {project.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("sections.tasks.priority.label")} className="bos-task-editor__wide">
          <div className="bos-seg" data-fill role="radiogroup" aria-label={t("sections.tasks.priority.label")}>
            {TASK_PRIORITIES.map((priority) => (
              <button
                key={priority}
                type="button"
                role="radio"
                className="bos-seg__item bos-prio-option"
                aria-checked={task.priority === priority}
                disabled={readOnly}
                title={t(`sections.tasks.priority.${priority}`)}
                onClick={() => save({ priority }, { priority })}
              >
                <span className="bos-prio-dot" data-priority={priority} aria-hidden />
                <span className="bos-prio-option__label">{t(`sections.tasks.priority.${priority}`)}</span>
              </button>
            ))}
          </div>
        </Field>
      </div>

      <RepeatField task={task} readOnly={readOnly} save={save} />

      <ChecklistEditor task={task} readOnly={readOnly} save={save} />

      <section className="bos-task-editor__block">
        <div className="bos-task-editor__block-head">
          <h3 className="bos-task-editor__label">{t("sections.tasks.fields.notes")}</h3>
          {notes ? (
            <div className="bos-seg" role="tablist">
              {(["write", "preview"] as const).map((mode) => (
                <button key={mode} type="button" role="tab" className="bos-seg__item" aria-selected={notesMode === mode} onClick={() => setNotesMode(mode)}>
                  {t(`sections.tasks.fields.${mode}`)}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        {notesMode === "preview" && notes ? (
          <div className="bos-task-editor__notes" onDoubleClick={() => !readOnly && setNotesMode("write")}>
            <Markdown size="sm">{notes}</Markdown>
          </div>
        ) : (
          <Textarea
            value={notes}
            rows={4}
            maxLength={5000}
            readOnly={readOnly}
            placeholder={t("sections.tasks.fields.notesPlaceholder")}
            aria-label={t("sections.tasks.fields.notes")}
            onChange={(event) => setNotes(event.target.value)}
            onBlur={saveNotes}
          />
        )}
      </section>

      <LinkField task={task} readOnly={readOnly} save={save} />

      <footer className="bos-task-editor__foot">
        <span className="bos-caption">
          {task.createdAt ? t("sections.tasks.fields.created", { date: formatDate(task.createdAt.slice(0, 10), undefined, locale) }) : null}
          {task.completedAt ? ` · ${t("sections.tasks.fields.completed", { date: formatDate(task.completedAt.slice(0, 10), undefined, locale) })}` : null}
        </span>
        {readOnly ? null : (
          <Button
            variant="ghost"
            size="sm"
            className="bos-task-editor__delete"
            onClick={() => {
              onClose();
              context.actions.remove(task);
            }}
          >
            <TrashIcon size={16} />
            {t("sections.tasks.menu.delete")}
          </Button>
        )}
      </footer>
    </div>
  );
}

function RepeatField({ task, readOnly, save }: { task: TaskRow; readOnly: boolean; save: (change: Partial<TaskRow>, body: Record<string, unknown>) => void }) {
  const t = useBosT();
  const rule = task.recurrence;
  const [interval, setEvery] = useState(String(rule?.interval ?? 1));
  const setRule = (freq: TaskFreq | "", every: number) => {
    const recurrence = freq ? { freq, interval: every } : null;
    save({ recurrence }, { recurrence });
  };
  return (
    <section className="bos-task-editor__block">
      <h3 className="bos-task-editor__label">{t("sections.tasks.fields.repeat")}</h3>
      <div className="bos-task-editor__repeat">
        <Select value={rule?.freq ?? ""} disabled={readOnly || !task.dueOn} aria-label={t("sections.tasks.fields.repeat")} onChange={(event) => setRule(event.target.value as TaskFreq | "", Number(interval) || 1)}>
          <option value="">{t("sections.tasks.fields.repeatOff")}</option>
          {TASK_FREQS.map((freq) => (
            <option key={freq} value={freq}>
              {t(`sections.tasks.fields.freq.${freq}`)}
            </option>
          ))}
        </Select>
        {rule ? (
          <label className="bos-task-editor__every">
            <span>{t("sections.tasks.fields.every")}</span>
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={99}
              value={interval}
              readOnly={readOnly}
              className="!w-[4.5rem]"
              onChange={(event) => setEvery(event.target.value)}
              onBlur={() => {
                const every = Math.min(99, Math.max(1, Math.round(Number(interval) || 1)));
                setEvery(String(every));
                if (every !== rule.interval) setRule(rule.freq, every);
              }}
            />
            <span>{t(`sections.tasks.fields.units.${rule.freq}`)}</span>
          </label>
        ) : null}
      </div>
      {!task.dueOn ? <p className="bos-caption">{t("sections.tasks.fields.repeatNeedsDate")}</p> : null}
    </section>
  );
}

function ChecklistEditor({ task, readOnly, save }: { task: TaskRow; readOnly: boolean; save: (change: Partial<TaskRow>, body: Record<string, unknown>) => void }) {
  const t = useBosT();
  const [draft, setDraft] = useState("");
  const items = task.checklist;
  const commit = (checklist: ChecklistItem[]) => save({ checklist }, { checklist });
  const done = items.filter((item) => item.done).length;
  return (
    <section className="bos-task-editor__block">
      <div className="bos-task-editor__block-head">
        <h3 className="bos-task-editor__label">{t("sections.tasks.fields.checklist")}</h3>
        {items.length ? <span className="bos-caption bos-num">{done}/{items.length}</span> : null}
      </div>
      {items.length ? (
        <ul className="bos-checklist">
          {items.map((item) => (
            <li key={item.id} className="bos-checklist__item" data-done={item.done ? "" : undefined}>
              <button
                type="button"
                className="bos-checklist__tick"
                aria-pressed={item.done}
                aria-label={t("sections.tasks.fields.checklistToggle", { text: item.text })}
                disabled={readOnly}
                onClick={() => commit(items.map((other) => (other.id === item.id ? { ...other, done: !other.done } : other)))}
              >
                <span aria-hidden />
              </button>
              <input
                className="bos-checklist__text"
                defaultValue={item.text}
                maxLength={200}
                readOnly={readOnly}
                aria-label={t("sections.tasks.fields.checklist")}
                onBlur={(event) => {
                  const text = event.target.value.trim();
                  if (!text) return commit(items.filter((other) => other.id !== item.id));
                  if (text !== item.text) commit(items.map((other) => (other.id === item.id ? { ...other, text } : other)));
                }}
                onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
              />
              {readOnly ? null : (
                <Button variant="ghost" size="sm" iconOnly aria-label={t("sections.tasks.fields.checklistRemove", { text: item.text })} onClick={() => commit(items.filter((other) => other.id !== item.id))}>
                  <CloseIcon size={14} />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {readOnly || items.length >= 50 ? null : (
        <form
          className="bos-checklist__add"
          onSubmit={(event) => {
            event.preventDefault();
            const text = draft.trim();
            if (!text) return;
            setDraft("");
            commit([...items, { id: newItemId(), text, done: false }]);
          }}
        >
          <PlusIcon size={16} aria-hidden />
          <input className="bos-checklist__text" value={draft} maxLength={200} placeholder={t("sections.tasks.fields.checklistAdd")} aria-label={t("sections.tasks.fields.checklistAdd")} onChange={(event) => setDraft(event.target.value)} enterKeyHint="done" />
        </form>
      )}
    </section>
  );
}

type LinkHit = { id: string; title: string; folder: string | null };

function LinkField({ task, readOnly, save }: { task: TaskRow; readOnly: boolean; save: (change: Partial<TaskRow>, body: Record<string, unknown>) => void }) {
  const t = useBosT();
  const toast = useToast();
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ notes: LinkHit[]; documents: LinkHit[] } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await businessGet(`/api/business-os/tasks/links?q=${encodeURIComponent(q.trim())}`, { signal: controller.signal });
        const payload = (await response.json().catch(() => ({}))) as { result?: { notes: LinkHit[]; documents: LinkHit[] } };
        if (response.ok && payload.result) setHits(payload.result);
      } catch {
        /* aborted or offline: keep the last results */
      }
    }, 200);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [q, searching]);

  async function openFile(documentId: string) {
    const popup = window.open("", "_blank");
    const response = await businessPost("/api/business-os/documents/file", { documentId, preview: true });
    const url = typeof response.payload.url === "string" ? response.payload.url : null;
    if (!url) {
      popup?.close();
      toast(t("sections.tasks.errors.generic"), "bad");
      return;
    }
    if (popup) popup.location.href = url;
    else window.location.assign(url);
  }

  const linked = Boolean(task.noteId || task.documentId);
  if (readOnly && !linked) return null;
  return (
    <section className="bos-task-editor__block">
      <h3 className="bos-task-editor__label">{t("sections.tasks.fields.links")}</h3>
      {linked ? (
        <div className="bos-task-editor__links">
          {task.noteId ? (
            <span className="bos-chip">
              <NoteIcon size={14} />
              <a className="bos-link truncate" href={`/admin?section=notes&note=${task.noteId}`}>
                {task.noteTitle ?? t("sections.tasks.fields.linkNote")}
              </a>
              {readOnly ? null : (
                <button type="button" className="bos-quick-add__token-x" aria-label={t("sections.tasks.fields.unlink", { title: task.noteTitle ?? "" })} onClick={() => save({ noteId: null, noteTitle: null }, { noteId: null })}>
                  <CloseIcon size={12} />
                </button>
              )}
            </span>
          ) : null}
          {task.documentId ? (
            <span className="bos-chip">
              <DocumentIcon size={14} />
              <button type="button" className="bos-link truncate" onClick={() => void openFile(task.documentId!)}>
                {task.documentTitle ?? t("sections.tasks.fields.linkFile")}
              </button>
              {readOnly ? null : (
                <button type="button" className="bos-quick-add__token-x" aria-label={t("sections.tasks.fields.unlink", { title: task.documentTitle ?? "" })} onClick={() => save({ documentId: null, documentTitle: null }, { documentId: null })}>
                  <CloseIcon size={12} />
                </button>
              )}
            </span>
          ) : null}
        </div>
      ) : null}
      {readOnly ? null : searching ? (
        <div className="bos-task-editor__search">
          <div className="bos-quick-add__bar" data-small="">
            <SearchIcon size={16} className="bos-quick-add__plus" aria-hidden />
            <input ref={input} className="bos-quick-add__input" value={q} autoFocus placeholder={t("sections.tasks.fields.linkSearch")} aria-label={t("sections.tasks.fields.linkSearch")} onChange={(event) => setQ(event.target.value)} />
            <Button variant="ghost" size="sm" iconOnly aria-label={t("common.close")} onClick={() => setSearching(false)}>
              <CloseIcon size={14} />
            </Button>
          </div>
          {hits ? (
            hits.notes.length + hits.documents.length === 0 ? (
              <p className="bos-caption">{t("sections.tasks.fields.linkNone")}</p>
            ) : (
              <ul className="bos-task-editor__hits">
                {hits.notes.map((hit) => (
                  <li key={hit.id}>
                    <button type="button" className="bos-menu-item" onClick={() => {
                        setSearching(false);
                        save({ noteId: hit.id, noteTitle: hit.title }, { noteId: hit.id });
                      }}>
                      <NoteIcon size={16} />
                      <span className="min-w-0 flex-1 truncate">{hit.title}</span>
                      <span className="bos-caption">{t("sections.tasks.fields.linkNote")}</span>
                    </button>
                  </li>
                ))}
                {hits.documents.map((hit) => (
                  <li key={hit.id}>
                    <button type="button" className="bos-menu-item" onClick={() => {
                        setSearching(false);
                        save({ documentId: hit.id, documentTitle: hit.title }, { documentId: hit.id });
                      }}>
                      <DocumentIcon size={16} />
                      <span className="min-w-0 flex-1 truncate">{hit.title}</span>
                      <span className="bos-caption">{t("sections.tasks.fields.linkFile")}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : null}
        </div>
      ) : (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setSearching(true)}>
          <PlusIcon size={16} />
          {t("sections.tasks.fields.linkAdd")}
        </Button>
      )}
    </section>
  );
}
