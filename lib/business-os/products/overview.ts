/**
 * One picture per product for AI agents: where it lives, and what Business OS
 * knows about its traffic, app revenue and accounts, with what is missing named.
 * Pure: takes loaded data.
 */
import { accountsOverview } from "@/lib/business-os/accounts/summary";
import { ACCOUNT_ENDPOINTS, type AccountSource } from "@/lib/business-os/accounts/types";
import { PROJECT_STACKS } from "@/lib/business-os/projects/stack";
import { rcApps, rcOverview } from "@/lib/business-os/rc/report";
import type { RcData } from "@/lib/business-os/rc/view";
import { webOverview } from "@/lib/business-os/web/summary";
import type { WebSiteRow } from "@/lib/business-os/web/types";
import type { SnapshotRow } from "@/lib/business-os/workspace/load";

const NOTE =
  "One entry per product. traffic is Google Analytics and Search Console (web_overview, web_breakdown give more), apps is RevenueCat (apps_* tools), accounts is the product's own user database (accounts_overview, accounts_list). A null section has no data; not_connected says what to set up. Company books (sales, profit) are not here.";

export type ProductsInput = {
  web: { sites: WebSiteRow[]; rows: SnapshotRow[] } | null;
  rc: RcData | null;
  accounts: AccountSource[] | null;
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
      return {
        project: stack.slug,
        name: stack.name,
        tagline: stack.tagline ?? null,
        websites: stack.health ?? [],
        stack: stack.groups.map((group) => ({ group: group.title, items: group.links.map((link) => ({ label: link.label, url: link.href ?? null, note: link.note ?? null })) })),
        traffic: sites.length ? sites : null,
        apps: hasApp && input.rc ? (rcOverview(input.rc, [stack.slug], input.today).apps[0] ?? null) : null,
        accounts,
        not_connected: notConnected,
      };
    }),
  };
}
