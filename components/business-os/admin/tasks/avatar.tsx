"use client";

import type { CSSProperties } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { SparkIcon } from "@/components/business-os/ui/icons";
import { Select } from "@/components/business-os/ui/primitives";
import { memberHue, memberInitials, memberName, type TaskMember, type TaskRow } from "@/lib/business-os/tasks/types";

/** "agent", a member's user id, or "" for nobody: the value an assignee picker works with. */
export function assigneeValue(task: Pick<TaskRow, "assignee" | "assigneeUserId">): string {
  return task.assignee === "agent" ? "agent" : (task.assigneeUserId ?? "");
}

/** The request fields that set an assignee picked as "agent", a user id, or "". */
export function assigneeBody(value: string): Record<string, unknown> {
  return value === "agent" ? { assignee: "agent" } : { assigneeUserId: value || null };
}

export function assigneeChange(value: string): Pick<TaskRow, "assignee" | "assigneeUserId"> {
  return value === "agent" ? { assignee: "agent", assigneeUserId: null } : { assignee: "owner", assigneeUserId: value || null };
}

export function assigneeLabel(value: string, members: TaskMember[], me: string, t: ReturnType<typeof useBosT>): string {
  if (value === "agent") return t("sections.tasks.assignee.agent");
  if (!value) return t("sections.tasks.assignee.nobody");
  const member = members.find((item) => item.userId === value);
  const name = member ? memberName(member.email) : "?";
  return value === me ? t("sections.tasks.assignee.you", { name }) : name;
}

export function Avatar({ value, members, me, size = 24 }: { value: string; members: TaskMember[]; me: string; size?: number }) {
  const t = useBosT();
  if (!value) return null;
  const label = assigneeLabel(value, members, me, t);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.42) } as CSSProperties;
  if (value === "agent") {
    return (
      <span className="bos-avatar" data-agent="" style={style} title={label} aria-label={label} role="img">
        <SparkIcon size={Math.round(size * 0.6)} />
      </span>
    );
  }
  const member = members.find((item) => item.userId === value);
  return (
    <span className="bos-avatar" style={{ ...style, "--avatar-tone": `var(--bos-series-${memberHue(value)})` } as CSSProperties} title={label} aria-label={label} role="img">
      {member ? memberInitials(member.email) : "?"}
    </span>
  );
}

/** Agent first, then the team in role order; "Unassigned" last. */
export function AssigneeSelect({ value, members, me, onChange, id, disabled }: { value: string; members: TaskMember[]; me: string; onChange: (value: string) => void; id?: string; disabled?: boolean }) {
  const t = useBosT();
  const known = value === "" || value === "agent" || members.some((member) => member.userId === value);
  return (
    <Select id={id} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} aria-label={t("sections.tasks.assignee.label")}>
      <option value="agent">{t("sections.tasks.assignee.agent")}</option>
      {members.map((member) => (
        <option key={member.userId} value={member.userId}>
          {assigneeLabel(member.userId, members, me, t)}
        </option>
      ))}
      {known ? null : <option value={value}>?</option>}
      <option value="">{t("sections.tasks.assignee.nobody")}</option>
    </Select>
  );
}
