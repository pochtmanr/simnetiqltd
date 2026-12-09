"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { CalendarIcon, CloseIcon, InfoIcon, PlusIcon, TagIcon } from "@/components/business-os/ui/icons";
import { Popover } from "@/components/business-os/ui/overlay";
import { Button } from "@/components/business-os/ui/primitives";
import { useDueLabel } from "@/components/business-os/admin/sections/task-meta";
import { Avatar, assigneeBody, assigneeChange, assigneeLabel } from "@/components/business-os/admin/tasks/avatar";
import type { SaveResult, TaskStore } from "@/components/business-os/admin/tasks/use-task-store";
import { parseQuickAdd, type QuickAddToken } from "@/lib/business-os/tasks/quick-add";
import type { TaskMember, TaskRow } from "@/lib/business-os/tasks/types";

export type QuickAddProps = {
  today: string;
  projects: { slug: string; name: string }[];
  members: TaskMember[];
  me: string;
  /** Used when the text names no project: the project page or the active filter. */
  defaultProject?: string | null;
  /** Used when the text names nobody: "agent" on the Agent filter. */
  defaultAssignee?: string | null;
  create: TaskStore["create"];
  onCreated?: (result: Extract<SaveResult, { ok: true }>) => void;
  autoFocus?: boolean;
  compact?: boolean;
};

/** Build the request body and the optimistic row for a new task from the quick-add text. */
export function quickAddTask(text: string, props: Pick<QuickAddProps, "today" | "projects" | "members" | "me" | "defaultProject" | "defaultAssignee">) {
  const parsed = parseQuickAdd(text, props);
  const project = parsed.projectSlug ?? props.defaultProject ?? null;
  const who = parsed.assignee ?? props.defaultAssignee ?? props.me;
  const body: Record<string, unknown> = {
    title: parsed.title,
    ...(parsed.dueOn ? { dueOn: parsed.dueOn } : {}),
    ...(project ? { project } : {}),
    ...(parsed.priority ? { priority: parsed.priority } : {}),
    ...assigneeBody(who),
  };
  const draft: Omit<TaskRow, "id" | "createdAt" | "updatedAt" | "completedAt"> = {
    title: parsed.title,
    notes: null,
    dueOn: parsed.dueOn,
    status: "open",
    ...assigneeChange(who),
    priority: parsed.priority ?? "none",
    checklist: [],
    recurrence: null,
    projectSlug: project,
    noteId: null,
    noteTitle: null,
    documentId: null,
    documentTitle: null,
  };
  return { parsed, body, draft };
}

export function QuickAdd(props: QuickAddProps) {
  const { today, projects, members, me, create, onCreated, autoFocus, compact } = props;
  const t = useBosT();
  const dueLabel = useDueLabel();
  const [text, setText] = useState("");
  const parsed = useMemo(() => (text.trim() ? parseQuickAdd(text, { today, projects, members, me }) : null), [text, today, projects, members, me]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim()) return;
    const sent = text;
    const { body, draft } = quickAddTask(sent, props);
    setText("");
    const result = await create(body, draft);
    if (result.ok) onCreated?.(result);
    else setText((current) => current || sent);
  }

  const label = (token: QuickAddToken) => {
    if (token.kind === "date") return dueLabel(token.value, today);
    if (token.kind === "project") return projects.find((p) => p.slug === token.value)?.name ?? token.value;
    if (token.kind === "assignee") return assigneeLabel(token.value, members, me, t);
    return t(`sections.tasks.priority.${token.value}`);
  };
  const icon = (token: QuickAddToken) => {
    if (token.kind === "date") return <CalendarIcon size={12} />;
    if (token.kind === "project") return <TagIcon size={12} />;
    if (token.kind === "assignee") return <Avatar value={token.value} members={members} me={me} size={16} />;
    return <span className="bos-prio-dot" data-priority={token.value} />;
  };
  const removeToken = (token: QuickAddToken) => setText((text.slice(0, token.start) + text.slice(token.end)).replace(/\s{2,}/g, " "));

  return (
    <form className="bos-quick-add" data-compact={compact ? "" : undefined} onSubmit={submit}>
      <div className="bos-quick-add__bar">
        <PlusIcon size={18} className="bos-quick-add__plus" aria-hidden />
        <input
          className="bos-quick-add__input"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && text) {
              event.preventDefault();
              event.stopPropagation();
              setText("");
            }
          }}
          maxLength={400}
          placeholder={compact ? t("sections.tasks.quick.placeholderShort") : t("sections.tasks.quick.placeholder")}
          aria-label={t("sections.tasks.quick.label")}
          enterKeyHint="done"
          autoComplete="off"
          autoFocus={autoFocus}
        />
        {compact ? null : (
          <Popover label={<InfoIcon size={16} />} title={t("sections.tasks.quick.help")} align="end" variant="ghost" size="sm" iconOnly ariaLabel={t("sections.tasks.quick.help")}>
            <ul className="bos-quick-add__help">
              <li>{t("sections.tasks.quick.helpDate")}</li>
              <li>{t("sections.tasks.quick.helpProject")}</li>
              <li>{t("sections.tasks.quick.helpWho")}</li>
              <li>{t("sections.tasks.quick.helpPriority")}</li>
            </ul>
          </Popover>
        )}
        <Button type="submit" variant="primary" size="sm" iconOnly aria-label={t("sections.tasks.quick.add")} disabled={!text.trim()}>
          <PlusIcon size={16} />
        </Button>
      </div>
      {parsed?.tokens.length ? (
        <div className="bos-quick-add__tokens">
          {parsed.tokens.map((token) => (
            <span key={`${token.kind}-${token.start}`} className="bos-quick-add__token" data-kind={token.kind}>
              {icon(token)}
              {label(token)}
              <button type="button" className="bos-quick-add__token-x" aria-label={t("sections.tasks.quick.remove", { label: label(token) })} onClick={() => removeToken(token)}>
                <CloseIcon size={12} />
              </button>
            </span>
          ))}
        </div>
      ) : null}
    </form>
  );
}
