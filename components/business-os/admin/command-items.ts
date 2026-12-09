/** What the ⌘K palette offers, and how typing narrows it. Pure, so it can be tested without a browser. */

import { NAV_GROUPS, SETTINGS_ITEM, navGroupLabel, navHref, navItemCopy, navKey } from "@/components/business-os/admin/nav";
import type { BosTranslate } from "@/lib/business-os/t";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";

export type CommandGroup = "actions" | "projects" | "goto";

export type CommandItem = {
  id: string;
  group: CommandGroup;
  label: string;
  hint: string;
  /** The side-menu section whose icon the row shows. */
  section: string;
  project?: string;
  /** Searched as well as the label and hint. */
  keywords: string;
} & (
  | { href: string; entry?: never; panel?: never; action?: never }
  | { entry: "expense" | "manual_income"; href?: never; panel?: never; action?: never }
  | { panel: "company"; href?: never; entry?: never; action?: never }
  | { action: "task"; href?: never; entry?: never; panel?: never }
);

const BASE = "/admin" as const;

export function commandItems(query: WorkspaceQuery, canWrite: boolean, t: BosTranslate, isOwner = false): CommandItem[] {
  const go = (section: string) => workspaceHref(BASE, query, { section, metric: null, ...(query.section === "project" ? { project: null } : {}) });
  const actions: CommandItem[] = canWrite
    ? [
        { id: "new-expense", group: "actions", section: "expenses", label: t("chrome.palette.newExpense"), hint: t("chrome.expenseCaption"), keywords: "add cost bill", entry: "expense" },
        { id: "new-income", group: "actions", section: "sales", label: t("chrome.palette.newIncome"), hint: t("chrome.incomeCaption"), keywords: "add revenue", entry: "manual_income" },
        { id: "new-task", group: "actions", section: "tasks", label: t("chrome.palette.newTask"), hint: t("chrome.palette.newTaskHint"), keywords: "todo задача", action: "task" },
        { id: "new-note", group: "actions", section: "notes", label: t("chrome.palette.newNote"), hint: t("chrome.palette.newNoteHint"), keywords: "write", href: go("notes") },
        { id: "upload", group: "actions", section: "documents", label: t("chrome.palette.upload"), hint: t("chrome.palette.uploadHint"), keywords: "file document", href: go("documents") },
      ]
    : [];
  const account = (anchor: string) => `${navHref(BASE, query, SETTINGS_ITEM)}#${anchor}`;
  if (isOwner) {
    actions.push({ id: "invite", group: "actions", section: "settings", label: t("chrome.palette.invite"), hint: t("chrome.palette.inviteHint"), keywords: "team member admin link access", href: account("team") });
  }
  const projects: CommandItem[] = [];
  const goto: CommandItem[] = [];
  for (const group of NAV_GROUPS) {
    const groupLabel = navGroupLabel(group, t) ?? "";
    for (const item of group.items) {
      const copy = navItemCopy(item, t);
      const entry = { id: navKey(item), section: item.section, project: item.project, label: copy.label, hint: copy.description, keywords: groupLabel, href: navHref(BASE, query, item) };
      (item.project ? projects : goto).push({ ...entry, group: item.project ? "projects" : "goto" });
    }
  }
  const settings = navItemCopy(SETTINGS_ITEM, t);
  goto.push({ id: "settings", group: "goto", section: "settings", label: settings.label, hint: settings.description, keywords: "", href: navHref(BASE, query, SETTINGS_ITEM) });
  goto.push(
    { id: "company", group: "goto", section: "records", label: t("company.panel.title"), hint: t("company.infoCard.caption"), keywords: "company details requisites address vat number реквизиты", panel: "company" },
    { id: "team", group: "goto", section: "settings", label: t("chrome.palette.team"), hint: t("chrome.palette.teamHint"), keywords: "members admins people access", href: account("team") },
    { id: "change-password", group: "goto", section: "settings", label: t("chrome.palette.changePassword"), hint: t("chrome.palette.changePasswordHint"), keywords: "security reset", href: account("security") },
  );
  return [...actions, ...projects, ...goto];
}

/** Case-insensitive match on every word typed; label matches rank above hint-only matches. Order is otherwise kept. */
export function filterCommands(items: CommandItem[], text: string): CommandItem[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  const ranked: { item: CommandItem; rank: number }[] = [];
  for (const item of items) {
    const label = item.label.toLowerCase();
    const all = `${label} ${item.hint} ${item.keywords}`.toLowerCase();
    if (!words.every((word) => all.includes(word))) continue;
    ranked.push({ item, rank: label.startsWith(words[0]) ? 0 : words.every((word) => label.includes(word)) ? 1 : 2 });
  }
  return ranked.sort((a, b) => a.rank - b.rank).map((entry) => entry.item);
}
