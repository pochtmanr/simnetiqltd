"use client";

import { useBosLocale, useBosT } from "@/components/business-os/i18n-provider";
import { StatusPill } from "@/components/business-os/ui/primitives";
import { deadlineDetail, deadlineTitle, dueLabel } from "@/lib/business-os/company/deadline-labels";
import { daysUntil, type Deadline } from "@/lib/business-os/company/deadlines";
import { formatDate } from "@/lib/business-os/workspace/format";

export function DeadlineRow({ item, today }: { item: Deadline; today: string }) {
  const t = useBosT();
  const locale = useBosLocale();
  const days = daysUntil(item.due, today);
  const label = dueLabel(days, t);
  return (
    <li className="bos-row">
      <span className="bos-row__main">
        <span className="bos-row__title">{deadlineTitle(item, t)}</span>
        <span className="bos-caption">{deadlineDetail(item, t, locale)}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <span className="text-sm font-medium">{formatDate(item.due, undefined, locale)}</span>
        {label ? <StatusPill tone={days < 0 ? "bad" : days <= 14 ? "warn" : "muted"} label={label} /> : null}
      </span>
    </li>
  );
}