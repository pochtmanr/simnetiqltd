"use client";

import { useState, type ReactNode } from "react";
import { ExpenseForm } from "@/components/business-os/admin/expense-form";
import { NAV_GROUPS, navigationGroups, SETTINGS_ITEM, isCurrent, navGroupLabel, navGroupOf, navHref, navItemCopy, navKey, type NavGroup } from "@/components/business-os/admin/nav";
import { ItemIcon } from "@/components/business-os/admin/sidebar";
import { CtaButton } from "@/components/business-os/ui/cta";
import { useBosT } from "@/components/business-os/i18n-provider";
import { BosLocaleSwitcher } from "@/components/business-os/locale-switcher";
import { useAdminLogout } from "@/components/business-os/admin/use-admin-logout";
import {
  BrainIcon,
  ExpenseIcon,
  HomeIcon,
  IncomeIcon,
  LogoutIcon,
  MoneyNavIcon,
  MoreIcon,
  MoonIcon,
  PlusIcon,
  ProjectIcon,
  SunIcon,
} from "@/components/business-os/admin/nav-icons";
import { CheckCircleIcon, ChevronDownIcon, MonitorIcon } from "@/components/business-os/ui/icons";
import { openTaskQuickAdd } from "@/components/business-os/admin/tasks/quick-add-sheet";
import { MenuLink, Popover, Sheet, useSheetClose } from "@/components/business-os/ui/overlay";
import { Button } from "@/components/business-os/ui/primitives";
import { useTheme, type ThemeChoice } from "@/components/theme-provider";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";

type Categories = { code: string; name: string }[] | null;
type Projects = { slug: string; name: string }[];

/* ---------- App settings ---------- */

export function AppSettings() {
  const t = useBosT();
  const { choice, setChoice } = useTheme();
  const logout = useAdminLogout();
  const themes: [ThemeChoice, string, ReactNode][] = [
    ["system", t("chrome.themeSystem"), <MonitorIcon key="s" size={16} />],
    ["light", t("chrome.themeLight"), <SunIcon key="l" size={16} />],
    ["dark", t("chrome.themeDark"), <MoonIcon key="d" size={16} />],
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <p className="bos-label">{t("chrome.theme")}</p>
        <div className="bos-seg" data-fill="" role="group" aria-label={t("chrome.theme")}>
          {themes.map(([value, label, icon]) => (
            <button key={value} type="button" className="bos-seg__item gap-1.5" aria-pressed={choice === value} onClick={() => setChoice(value)}>
              {icon}
              {label}
            </button>
          ))}
        </div>
      </div>
      <BosLocaleSwitcher variant="fill" />
      <div className="flex justify-start border-t border-[var(--color-border)] pt-4">
        <Button onClick={logout}>
          <LogoutIcon size={16} />
          {t("chrome.logOut")}
        </Button>
      </div>
    </div>
  );
}

/* ---------- Project scope ---------- */

export function ProjectSwitcher({ base, query, projects }: { base: "/admin"; query: WorkspaceQuery; projects: Projects }) {
  const t = useBosT();
  const current = projects.find((project) => project.slug === query.project);
  return (
    <Popover
      title={t("chrome.project")}
      label={
        <>
          <ProjectIcon size={16} />
          <span className="max-w-[10rem] truncate">{current?.name ?? (query.section === "blog" && projects.length <= 1 ? t("sections.blog.choose") : t("chrome.allProjects"))}</span>
          <ChevronDownIcon size={14} />
        </>
      }
    >
      <div className="flex min-w-56 flex-col" role="menu">
        {query.section !== "blog" || projects.length > 1 ? (
          <>
            <MenuLink href={workspaceHref(base, query, { project: null, metric: null })} current={!query.project}>
              {t("chrome.allProjects")}
            </MenuLink>
            <div className="bos-menu-sep" />
          </>
        ) : null}
        {projects.map((project) => (
          <MenuLink key={project.slug} href={workspaceHref(base, query, { project: project.slug, metric: null })} current={query.project === project.slug}>
            {project.name}
          </MenuLink>
        ))}
      </div>
    </Popover>
  );
}

/* ---------- New entry ---------- */

function NewEntryChooser({ onPick }: { onPick: (kind: "expense" | "manual_income") => void }) {
  const t = useBosT();
  const close = useSheetClose();
  return (
    <div className="flex min-w-52 flex-col" role="menu">
      <button
        type="button"
        role="menuitem"
        className="bos-menu-item"
        onClick={() => {
          close();
          onPick("expense");
        }}
      >
        <ExpenseIcon size={16} />
        {t("chrome.expense")}
      </button>
      <button
        type="button"
        role="menuitem"
        className="bos-menu-item"
        onClick={() => {
          close();
          onPick("manual_income");
        }}
      >
        <IncomeIcon size={16} />
        {t("chrome.income")}
      </button>
    </div>
  );
}

export function EntrySheet({ kind, onClose, projects, categories, project }: { kind: "expense" | "manual_income" | null; onClose: () => void; projects: Projects; categories: Categories; project: string | null }) {
  const t = useBosT();
  return (
    <Sheet open={kind !== null} onClose={onClose} title={t("chrome.newEntryFull")} kind="dialog">
      {kind ? <ExpenseForm key={kind} projects={projects} categories={categories} defaultKind={kind} defaultProject={project} /> : null}
    </Sheet>
  );
}

export function NewEntryButton({
  projects,
  categories,
  project,
  kind,
  label,
  fly = false,
}: {
  projects: Projects;
  categories: Categories;
  project: string | null;
  /** Skip the chooser and open this form directly. */
  kind?: "expense" | "manual_income";
  label?: string;
  /** The Dashboard's single "+" with the hover win, opening the entry dialog on Expense. */
  fly?: boolean;
}) {
  const t = useBosT();
  const entryLabel = label === undefined ? t("chrome.newEntry") : label;
  const [open, setOpen] = useState<"expense" | "manual_income" | null>(null);
  if (fly && !kind) {
    // One "+" for every entry: the dialog opens on Expense and switches to Income at the top.
    return (
      <>
        <CtaButton className="bos-entry-cta" size="sm" icon={<PlusIcon size={16} />} label={t("chrome.newEntryFull")} hoverLabel={t("chrome.logWin")} aria-label={t("chrome.newEntryFull")} onClick={() => setOpen("expense")} />
        <EntrySheet kind={open} onClose={() => setOpen(null)} projects={projects} categories={categories} project={project} />
      </>
    );
  }
  return (
    <>
      {kind ? (
        <Button variant="primary" onClick={() => setOpen(kind)}>
          <PlusIcon size={16} />
          {entryLabel}
        </Button>
      ) : (
        <Popover title={t("chrome.newEntry")} align="end" variant="primary" label={<><PlusIcon size={16} />{entryLabel}</>}>
          <NewEntryChooser onPick={setOpen} />
        </Popover>
      )}
      <EntrySheet kind={open} onClose={() => setOpen(null)} projects={projects} categories={categories} project={project} />
    </>
  );
}

/* ---------- Mobile tab bar ---------- */

function GroupLinks({ groups, query, titled = false }: { groups: NavGroup[]; query: WorkspaceQuery; titled?: boolean }) {
  const t = useBosT();
  return (
    <div className="flex flex-col gap-4">
      {groups.map((navGroup) => (
        <div key={`${navGroup.id}-${navGroup.items[0]?.section}`} className="flex flex-col gap-2">
          {titled ? (() => { const groupLabel = navGroupLabel(navGroup, t); return groupLabel ? <p className="bos-label">{groupLabel}</p> : null; })() : null}
          <div className="bos-card overflow-hidden">
            {navGroup.items.map((item) => {
              const copy = navItemCopy(item, t);
              return (
              <a key={navKey(item)} className="bos-row" href={navHref("/admin", query, item)} aria-current={isCurrent(query, item) ? "page" : undefined}>
                <ItemIcon item={item} />
                <span className="bos-row__main">
                  <span className="bos-row__title">{copy.label}</span>
                  <span className="bos-caption">{copy.description}</span>
                </span>
              </a>
            );})}
          </div>
        </div>
      ))}
    </div>
  );
}

export function MobileTabBar({
  query,
  projects,
  categories,
  canWrite,
  sourcesAlert,
}: {
  query: WorkspaceQuery;
  projects: Projects;
  categories: Categories;
  canWrite: boolean;
  sourcesAlert: boolean;
}) {
  const t = useBosT();
  const [sheet, setSheet] = useState<"money" | "brain" | "more" | "new" | null>(null);
  const [entry, setEntry] = useState<"expense" | "manual_income" | null>(null);
  const group = navGroupOf(query.section);
  const groups = (...ids: NavGroup["id"][]) => navigationGroups(canWrite).filter((item) => ids.includes(item.id)).map((group) =>
    group.id === "today" ? { ...group, items: group.items.filter((item) => item.section !== "home") } : group,
  );
  const moreActive = (group === "today" && query.section !== "home") || group === "projects" || group === "apps" || group === "plan" || group === "system" || group === "settings";

  return (
    <>
      <nav className="bos-tabbar" aria-label={t("chrome.primaryNav")}>
        <a className="bos-tab" href={navHref("/admin", query, NAV_GROUPS[0].items[0])} aria-current={query.section === "home" ? "page" : undefined}>
          <HomeIcon size={22} />
          {t("nav.items.home.label")}
        </a>
        <button type="button" className="bos-tab" aria-current={group === "money" ? "page" : undefined} onClick={() => setSheet("money")}>
          <MoneyNavIcon size={22} />
          {t("chrome.money")}
        </button>
        {canWrite ? (
          <button type="button" className="bos-tab" aria-label={t("chrome.newEntrySheet")} onClick={() => setSheet("new")}>
            <span className="bos-tab__add">
              <PlusIcon size={22} />
            </span>
          </button>
        ) : (
          <span className="bos-tab" aria-hidden />
        )}
        <button type="button" className="bos-tab" aria-current={group === "brain" ? "page" : undefined} onClick={() => setSheet("brain")}>
          <BrainIcon size={22} />
          {t("chrome.brain")}
        </button>
        <button type="button" className="bos-tab" aria-current={moreActive ? "page" : undefined} onClick={() => setSheet("more")}>
          <MoreIcon size={22} />
          {sourcesAlert ? <span className="bos-tab__dot" aria-label={t("chrome.sourceNeedsAttentionAria")} /> : null}
          {t("chrome.more")}
        </button>
      </nav>
      <Sheet open={sheet === "money"} onClose={() => setSheet(null)} title={t("chrome.money")}>
        <GroupLinks groups={groups("money")} query={query} />
      </Sheet>
      <Sheet open={sheet === "brain"} onClose={() => setSheet(null)} title={t("chrome.brain")}>
        <GroupLinks groups={groups("brain")} query={query} />
      </Sheet>
      <Sheet open={sheet === "more"} onClose={() => setSheet(null)} title={t("chrome.more")}>
        <div className="flex flex-col gap-4">
          <GroupLinks groups={groups("today", "projects", "apps", "plan", "system")} query={query} titled />
          <GroupLinks groups={[{ id: "system", label: null, items: [SETTINGS_ITEM] }]} query={query} />
        </div>
      </Sheet>
      <Sheet open={sheet === "new"} onClose={() => setSheet(null)} title={t("chrome.newEntrySheet")}>
        <div className="bos-card overflow-hidden">
          {(
            [
              ["expense", t("chrome.expense"), t("chrome.expenseCaption"), <ExpenseIcon key="e" />],
              ["manual_income", t("chrome.income"), t("chrome.incomeCaption"), <IncomeIcon key="i" />],
              ["task", t("chrome.task"), t("chrome.taskCaption"), <CheckCircleIcon key="t" />],
            ] as const
          ).map(([kind, label, caption, icon]) => (
            <button
              key={kind}
              type="button"
              className="bos-row"
              onClick={() => {
                setSheet(null);
                if (kind === "task") openTaskQuickAdd({ project: query.project });
                else setEntry(kind);
              }}
            >
              {icon}
              <span className="bos-row__main">
                <span className="bos-row__title">{label}</span>
                <span className="bos-caption">{caption}</span>
              </span>
            </button>
          ))}
        </div>
      </Sheet>
      <EntrySheet kind={entry} onClose={() => setEntry(null)} projects={projects} categories={categories} project={query.project} />
    </>
  );
}
