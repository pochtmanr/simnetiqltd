/**
 * One picture per product for AI agents: where it lives, and what Business OS
 * knows about its traffic, app revenue and accounts, with what is missing named.
 * Pure: takes loaded data.
 */
import { accountsOverview } from "@/lib/business-os/accounts/summary";
import { ACCOUNT_ENDPOINTS, type AccountSource } from "@/lib/business-os/accounts/types";
import type { ProjectBrief } from "@/lib/business-os/briefs/types";
import { PROJECT_STACKS } from "@/lib/business-os/projects/stack";
import { rcApps, rcOverview } from "@/lib/business-os/rc/report";
import type { RcData } from "@/lib/business-os/rc/view";
import { webOverview } from "@/lib/business-os/web/summary";
import type { WebSiteRow } from "@/lib/business-os/web/types";
import type { SnapshotRow } from "@/lib/business-os/workspace/load";
import { payingByProject, usageOverview } from "@/lib/business-os/usage/types";
import type { UsageSource } from "@/lib/business-os/usage/types";
import { requestsSummary, type ProductRequests } from "@/lib/business-os/requests/types";
import type { SupportCounts } from "@/lib/business-os/support/types";

const NOTE =
  "One entry per product. priorities is the owner's brief of what matters now and the plan, with the most pressing open tasks: start from it when advising what to do next. traffic is Google Analytics and Search Console (web_overview, web_breakdown give more), apps is RevenueCat (apps_* tools), accounts is the product's own user database (accounts_overview, accounts_list); usage is how it is used from the same database: AI tutor messages and AI cost, practice, saves, top topics (30 days against the 30 before). requests is what readers ask for: open content gaps by type (broken links, coming-soon topics, missing translations, missed pages) with the top few by demand, and unread inbox messages. support is the product's support tickets: how many wait for a reply and how many of those nobody has opened. A null section has no data; not_connected says what to set up. Company books (sales, profit) are not here.";

export type ProductsInput = {
  web: { sites: WebSiteRow[]; rows: SnapshotRow[] } | null;
  rc: RcData | null;
  accounts: AccountSource[] | null;
  briefs: ProjectBrief[] | null;
  /** Absent where the caller does not read usage. */
  usage?: UsageSource[] | null;
  /** Absent where the caller does not read requests. */
  requests?: ProductRequests[] | null;
  /** Absent where the caller does not read support tickets. */
  support?: SupportCounts | null;
  today: string;
};

export function productsOverview(input: ProductsInput, project?: string | null) {
  const traffic = input.web ? webOverview(input.web.sites, input.web.rows).sites : [];
  const rcSlugs = input.rc ? rcApps(input.rc, null) : null;
  return {
    note: NOTE,
    products: PROJECT_STACKS.filter((stack) => !project || stack.slug === project).map((stack) => {
      const sites = traffic.filter((site) => site.project === stack.slug);
      const hasApp = Boolean(input.rc && rcSlugs && "slugs" in rcSlugs && rcSlugs.slugs.includes(stack.slug));
      const accounts = input.accounts ? (accountsOverview(input.accounts, stack.slug).projects[0] ?? null) : null;
      const notConnected = [
        ...(sites.some((site) => site.ga4) ? [] : ["Google Analytics: no GA4 property id set for this product's site (Sources)"]),
        ...(sites.some((site) => site.gsc) ? [] : ["Search Console: no site set for this product (Sources)"]),
        ...(hasApp ? [] : ["RevenueCat: no project configured for this product"]),
        ...(accounts ? [] : [stack.slug in ACCOUNT_ENDPOINTS ? "Accounts: endpoint known but never synced (token missing or first sync pending)" : "Accounts: this product does not report its accounts to Business OS"]),
      ];
      const brief = input.briefs?.find((item) => item.project === stack.slug);
      const usage = input.usage ? (usageOverview(input.usage, input.today, payingByProject(input.accounts), stack.slug).projects[0] ?? null) : null;
      return {
        project: stack.slug,
        name: stack.name,
        tagline: stack.tagline ?? null,
        priorities: brief ? { brief: brief.briefMd || null, updated_at: brief.updatedAt, open_tasks: brief.openTasks } : null,
        websites: stack.health ?? [],
        stack: stack.groups.map((group) => ({ group: group.title, items: group.links.map((link) => ({ label: link.label, url: link.href ?? null, note: link.note ?? null })) })),
        traffic: sites.length ? sites : null,
        apps: hasApp && input.rc ? (rcOverview(input.rc, [stack.slug], input.today).apps[0] ?? null) : null,
        accounts,
        usage,
        requests: input.requests?.find((item) => item.project === stack.slug) ? requestsSummary(input.requests.filter((item) => item.project === stack.slug))[0] : null,
        support: input.support?.byProject[stack.slug] ? { waiting_for_reply: input.support.byProject[stack.slug].open, unread: input.support.byProject[stack.slug].unread } : null,
        not_connected: notConnected,
      };
    }),
  };
}
