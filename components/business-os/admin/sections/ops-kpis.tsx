import { sectionIcon } from "@/components/business-os/admin/nav-icons";
import { KpiCard } from "@/components/business-os/admin/parts";
import { SitesUpCard } from "@/components/business-os/admin/sections/sites-card";
import { isClosed } from "@/lib/business-os/tasks/types";
import { londonDate } from "@/lib/business-os/finance/london";
import { PROJECT_STACKS } from "@/lib/business-os/projects/stack";
import type { BosTranslate } from "@/lib/business-os/t";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { formatMoney } from "@/lib/business-os/workspace/format";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";

const BASE = "/admin" as const;

const money = (amount: number | null, currency: string | null, t: BosTranslate) => (amount === null ? null : formatMoney(amount.toFixed(2), currency, t));

/** The Dashboard's live operations row: servers, cloud spend, project sites and tasks. */
export function OpsKpis({ query, data, t }: { query: WorkspaceQuery; data: WorkspaceData; t: BosTranslate }) {
  const link = (section: string) => workspaceHref(BASE, query, { section, metric: null });
  const fleet = data.serversSummary && !("error" in data.serversSummary) ? data.serversSummary : null;
  const tasks = data.tasks && !("error" in data.tasks) ? data.tasks.rows : null;
  const today = londonDate(new Date());
  const open = tasks?.filter((task) => !isClosed(task)) ?? [];
  const overdue = open.filter((task) => task.dueOn && task.dueOn < today).length;
  const sites = PROJECT_STACKS.flatMap((stack) => stack.health ?? []);

  const fleetCaption = !fleet
    ? t("sections.today.ops.serversUnavailable")
    : fleet.openIncidents > 0
      ? t("sections.today.ops.incidents", { n: fleet.openIncidents })
      : fleet.down + fleet.warning > 0
        ? t("sections.today.ops.needsLook", { n: fleet.down + fleet.warning })
        : t("sections.today.ops.allLive");
  const spend = fleet ? money(fleet.monthToDate, fleet.currency, t) : null;
  const spendCaption = !fleet || fleet.monthToDate === null
    ? t("sections.today.ops.noCosts")
    : [fleet.forecast !== null ? t("sections.today.ops.forecast", { amount: money(fleet.forecast, fleet.currency, t) ?? "" }) : null, fleet.lastMonth !== null ? t("sections.today.ops.lastMonth", { amount: money(fleet.lastMonth, fleet.currency, t) ?? "" }) : null]
        .filter(Boolean)
        .join(" · ");

  return (
    <div className="bos-kpis">
      <KpiCard
        label={t("sections.today.ops.servers")}
        icon={sectionIcon("servers", 16)}
        value={fleet ? t("sections.today.ops.liveOf", { live: fleet.live, total: fleet.total }) : null}
        caption={fleetCaption}
        tone={fleet && (fleet.down > 0 || fleet.critical > 0) ? "bad" : fleet && (fleet.warning > 0 || fleet.openIncidents > 0) ? "warn" : undefined}
        href={link("servers")}
        t={t}
      />
      <KpiCard label={t("sections.today.ops.spend")} icon={sectionIcon("servers", 16)} value={spend} caption={spendCaption} href={link("servers")} t={t} />
      <SitesUpCard urls={sites} href={link("projects")} />
      <KpiCard
        label={t("sections.today.ops.tasks")}
        icon={sectionIcon("tasks", 16)}
        value={tasks ? String(open.length) : null}
        caption={!tasks ? t("sections.today.ops.tasksUnavailable") : overdue > 0 ? t("sections.today.ops.overdue", { n: overdue }) : t("sections.today.ops.noneOverdue")}
        tone={overdue > 0 ? "warn" : undefined}
        href={link("tasks")}
        t={t}
      />
      {data.support ? (
        <KpiCard
          label={t("sections.today.ops.support")}
          icon={sectionIcon("support", 16)}
          value={String(data.support.views.needs_reply)}
          caption={data.support.unread > 0 ? t("sections.today.ops.supportUnread", { n: data.support.unread }) : t("sections.today.ops.supportNoneUnread")}
          tone={data.support.unread > 0 ? "warn" : undefined}
          href={link("support")}
          t={t}
        />
      ) : null}
    </div>
  );
}
