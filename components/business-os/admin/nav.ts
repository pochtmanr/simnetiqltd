/** Admin information architecture. Section ids are the URL `section` values and stay stable. */

import { PROJECT_STACKS, stackText } from "@/lib/business-os/projects/stack";
import type { BosTranslate } from "@/lib/business-os/t";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";

export type NavItem = {
  section: string;
  label: string;
  description: string;
  /** Which filter row applies: the full period row, project and filters only, the period alone, or none. */
  periodic: boolean | "scope" | "period";
  /** Set on the per-project pages, which all share section `project`. */
  project?: string;
};

export type NavGroup = {
  id: "today" | "projects" | "money" | "apps" | "brain" | "plan" | "system";
  /** Null for a group that is a single destination and needs no heading. */
  label: string | null;
  items: NavItem[];
};

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "today",
    label: null,
    items: [
      { section: "home", label: "Dashboard", description: "Your products and where they live, what needs you today, and how the month is going.", periodic: false },
      { section: "support", label: "Support", description: "Messages from users of your products: read, answer by email, keep notes.", periodic: false },
      { section: "blog", label: "Blog", description: "Manage posts and comments by project.", periodic: false },
    ],
  },
  {
    id: "projects",
    label: "Projects",
    items: [
      { section: "projects", label: "All projects", description: "Products and their reporting status.", periodic: false },
      ...PROJECT_STACKS.map((stack) => ({ section: "project", project: stack.slug, label: stack.name, description: stack.tagline, periodic: false })),
    ],
  },
  {
    id: "money",
    label: "Money",
    items: [
      { section: "overview", label: "Overview", description: "How the business is doing this period.", periodic: true },
      { section: "sales", label: "Sales", description: "Every sale, refund and fee behind the figures.", periodic: true },
      { section: "expenses", label: "Expenses", description: "Record, post and allocate costs.", periodic: "scope" },
      { section: "accounts", label: "Cash", description: "Bank balances, payouts and unmatched settlements.", periodic: true },
      { section: "bank", label: "Bank", description: "Revolut Business balances and transactions, categorised for statements.", periodic: "period" },
      { section: "reports", label: "Statements", description: "Profit and loss by currency, allocation and export.", periodic: true },
    ],
  },
  {
    id: "apps",
    label: "Apps",
    items: [
      { section: "subscriptions", label: "RevenueCat", description: "In-app purchases and subscriptions from RevenueCat: revenue, proceeds, products, countries and history, app by app.", periodic: "period" },
      { section: "appstore", label: "App Store", description: "Units, proceeds and countries from App Store Connect.", periodic: false },
      { section: "traffic", label: "Audience", description: "Visitors and search, per provider.", periodic: false },
    ],
  },
  {
    id: "brain",
    label: "Brain",
    items: [
      { section: "notes", label: "Notes", description: "Your company notebook: write, link and find notes. Imports and exports Obsidian vaults.", periodic: false },
      { section: "documents", label: "Files", description: "The data folder: invoices, contracts, receipts and exports.", periodic: false },
      { section: "ask", label: "Ask", description: "Ask Claude about your notes, files and figures.", periodic: false },
    ],
  },
  {
    id: "plan",
    label: "Plan",
    items: [
      { section: "timeline", label: "Calendar", description: "Campaigns, bills, deadlines, meetings and everything dated from the other tabs, in one view.", periodic: false },
      { section: "tasks", label: "Tasks", description: "Tasks for you and for the agent, by due date.", periodic: false },
      { section: "records", label: "Company checklist", description: "Documents the company must hold and what it files next.", periodic: false },
    ],
  },
  {
    id: "system",
    label: "System",
    items: [
      { section: "integrations", label: "Sources", description: "Connections, datasets, sync runs and quarantine.", periodic: false },
      { section: "servers", label: "Servers", description: "Every server, whether it is up, attacks and cloud spend.", periodic: false },
      { section: "agent", label: "Agent activity", description: "Everything the agent did over MCP, newest first.", periodic: false },
    ],
  },
];

export const SETTINGS_ITEM: NavItem = { section: "settings", label: "Account", description: "Your sign-in, security and app settings.", periodic: false };

export function navItem(section: string, project: string | null = null): NavItem {
  for (const group of NAV_GROUPS) {
    const item = group.items.find((entry) => entry.section === section && (section !== "project" || entry.project === project));
    if (item) return item;
  }
  return section === "settings" ? SETTINGS_ITEM : NAV_GROUPS[0].items[0];
}

export function navGroupOf(section: string): NavGroup["id"] | "settings" {
  if (section === "settings") return "settings";
  return NAV_GROUPS.find((group) => group.items.some((item) => item.section === section))?.id ?? "today";
}

/** Stable React key: the project pages share one section id. */
export function navKey(item: NavItem): string {
  return item.project ? `${item.section}:${item.project}` : item.section;
}

export function isCurrent(query: WorkspaceQuery, item: NavItem): boolean {
  return query.section === item.section && (item.section !== "project" || query.project === item.project);
}

export function navigationGroups(canWrite: boolean): NavGroup[] {
  return canWrite ? NAV_GROUPS : NAV_GROUPS.map((group) => ({ ...group, items: group.items.filter((item) => item.section !== "blog") }));
}

/** Global destinations open their own scope. Only explicit shortcuts carry a project into a tool. */
export function sectionHref(base: "/admin", query: WorkspaceQuery, section: string): string {
  const local = ["project", "blog", "support"];
  const project = local.includes(query.section) || local.includes(section) ? null : query.project;
  return workspaceHref(base, query, { section, project, metric: null, tab: undefined });
}

export function navHref(base: "/admin", query: WorkspaceQuery, item: NavItem): string {
  if (item.project) return workspaceHref(base, query, { section: item.section, project: item.project, metric: null, tab: undefined });
  return sectionHref(base, query, item.section);
}

export function navGroupLabel(group: NavGroup, t: BosTranslate): string | null {
  if (!group.label) return null;
  return t(`nav.groups.${group.id}`);
}

export function navItemLabel(item: NavItem, t: BosTranslate): string {
  if (item.project) return item.label;
  return t(`nav.items.${item.section}.label`);
}

export function navItemDescription(item: NavItem, t: BosTranslate): string {
  if (item.project) return stackText(item.description, t);
  return t(`nav.items.${item.section}.description`);
}

export function navItemCopy(item: NavItem, t: BosTranslate): { label: string; description: string } {
  return { label: navItemLabel(item, t), description: navItemDescription(item, t) };
}
