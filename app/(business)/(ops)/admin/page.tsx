import { redirect } from "next/navigation";
import { PrivateShell } from "@/components/business-os/private-shell";
import { BusinessWorkspace } from "@/components/business-os/workspace";
import { adminLoginHref } from "@/lib/business-os/auth/return-path";
import { loadIdentity } from "@/lib/business-os/auth/session";
import { BusinessOsUnconfiguredError, readBusinessOsConfig } from "@/lib/business-os/env";
import { parseWorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { loadWorkspace } from "@/lib/business-os/workspace/load";
import { loadBriefs } from "@/lib/business-os/briefs/load";
import { loadBank } from "@/lib/business-os/bank/load";
import { loadCompanyChecklist } from "@/lib/business-os/company/load";
import { loadAgentActivity, loadTasks } from "@/lib/business-os/tasks/load";
import { loadCalendar } from "@/lib/business-os/calendar/load";
import { parseCalendarParams } from "@/lib/business-os/calendar/params";
import { loadSyncMonitor } from "@/lib/business-os/sync/load";
import { loadServers, loadServersAlert, loadServersSummary } from "@/lib/business-os/servers/load";
import { loadAsk } from "@/lib/business-os/ask/load";
import { loadSupportCounts } from "@/lib/business-os/support/load";
import { loadRc } from "@/lib/business-os/rc/load";
import { londonDate } from "@/lib/business-os/finance/london";
import { windowDates } from "@/lib/business-os/workspace/format";

/** Sections that show RevenueCat figures. */
const RC_SECTIONS = new Set(["home", "subscriptions", "sales", "traffic"]);

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  try {
    const identity = await loadIdentity();
    if (identity.kind === "denied") redirect("/api/business-os/auth/clear-revoked");
    if (identity.kind !== "ready") redirect(adminLoginHref(params));
    const query = parseWorkspaceQuery(params, "admin");
    const overviewProject = query.section === "project" && !query.tab && identity.profile.projects.some(({ slug }) => slug === query.project) ? query.project : null;
    const showTasks = query.section === "home" || query.section === "tasks" || overviewProject;
    const [workspace, bank, calendar, checklist, agentActivity, servers, serversAlert, sync, ask, serversSummary, rc, support, tasks, briefs] = await Promise.all([
      loadWorkspace(identity.profile, query, { trend: query.section === "overview", upcoming: query.section === "home", documents: query.section === "documents", notes: query.section === "notes" }),
      query.section === "bank" ? loadBank(query) : Promise.resolve(undefined),
      query.section === "timeline" ? loadCalendar(query, parseCalendarParams(params)) : Promise.resolve(undefined),
      // Every tab: the Company panel opens from the page head anywhere.
      loadCompanyChecklist({ recent: query.section === "records" }),
      query.section === "agent" ? loadAgentActivity() : Promise.resolve(undefined),
      query.section === "servers" ? loadServers() : Promise.resolve(undefined),
      loadServersAlert(),
      query.section === "integrations" ? loadSyncMonitor() : Promise.resolve(undefined),
      query.section === "ask" ? loadAsk(identity.profile) : Promise.resolve(undefined),
      query.section === "home" ? loadServersSummary() : Promise.resolve(undefined),
      RC_SECTIONS.has(query.section) ? loadRc(windowDates(query), londonDate(new Date())) : Promise.resolve(undefined),
      // Every tab: the side menu shows how many tickets nobody has opened.
      loadSupportCounts(identity.profile.userId),
      showTasks ? loadTasks(identity.profile.userId, { members: query.section !== "home" }) : Promise.resolve(undefined),
      overviewProject ? loadBriefs(identity.profile.userId, overviewProject, 0) : undefined,
    ]);
    const revolut = Array.isArray(params.revolut) ? params.revolut[0] : params.revolut;
    const withBank = bank ? { ...workspace, bank, bankNotice: revolut && /^[a-z_]{1,40}$/.test(revolut) ? revolut : null } : workspace;
    const withCalendar = calendar ? { ...withBank, calendar } : withBank;
    const data = { ...withCalendar, ...(checklist ? { checklist } : {}), ...(tasks ? { tasks } : {}), ...(agentActivity ? { agentActivity } : {}), ...(servers ? { servers } : {}), ...(sync ? { sync } : {}), ...(ask ? { ask } : {}), ...(serversSummary ? { serversSummary } : {}), ...(rc ? { rc } : {}), serversAlert, support, briefs };
    const config = readBusinessOsConfig();
    return (
      <BusinessWorkspace
        surface="admin"
        base="/admin"
        query={query}
        data={data}
        profile={identity.profile}
        brokerEnabled={config?.brokerEnabled ?? false}
        telegramConfigured={Boolean(config?.telegramBotToken && config.telegramBotId)}
      />
    );
  } catch (error) {
    if (error instanceof BusinessOsUnconfiguredError) return <PrivateShell surface="admin" />;
    throw error;
  }
}
