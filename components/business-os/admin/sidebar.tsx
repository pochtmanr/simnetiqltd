"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { NAV_GROUPS, SETTINGS_ITEM, isCurrent, navGroupLabel, navHref, navItemLabel, navKey, type NavGroup, type NavItem } from "@/components/business-os/admin/nav";
import { BosLocaleSwitcher } from "@/components/business-os/locale-switcher";
import { useBosT } from "@/components/business-os/i18n-provider";
import { sectionIcon } from "@/components/business-os/admin/nav-icons";
import { SIDEBAR_COOKIE, serializeSidebarPrefs, type SidebarPrefs } from "@/components/business-os/admin/sidebar-prefs";
import { businessPost } from "@/components/business-os/business-post";
import { PaletteTrigger } from "@/components/business-os/admin/command-palette";
import { ChevronDownIcon, EyeIcon, EyeOffIcon, LogoutIcon, MonitorIcon, MoonIcon, SidebarIcon, SortIcon, SunIcon } from "@/components/business-os/ui/icons";
import { Logo } from "@/components/logo";
import { hasProjectLogo, ProjectLogo } from "@/components/project-logo";
import { useTheme, type ThemeChoice } from "@/components/theme-provider";
import type { WorkspaceQuery } from "@/lib/business-os/workspace/filters";

const BASE = "/admin" as const;

function savePrefs(prefs: SidebarPrefs) {
  document.cookie = `${SIDEBAR_COOKIE}=${serializeSidebarPrefs(prefs)}; path=/admin; max-age=31536000; samesite=lax`;
}

function toggled(list: string[], key: string, on: boolean): string[] {
  return on ? [...new Set([...list, key])] : list.filter((entry) => entry !== key);
}

export function AdminSidebar({
  query,
  initialPrefs,
  attentionCount,
  sourcesAlert,
  serversAlert = false,
  supportUnread = 0,
  account,
}: {
  query: WorkspaceQuery;
  initialPrefs: SidebarPrefs;
  attentionCount: number;
  sourcesAlert: boolean;
  serversAlert?: boolean;
  supportUnread?: number;
  account: { name: string; role: string };
}) {
  const t = useBosT();
  const [prefs, setPrefs] = useState(initialPrefs);
  const [editing, setEditing] = useState(false);
  const hidden = new Set(prefs.hidden);
  const collapseLabel = prefs.collapsed ? t("chrome.expandSidebar") : t("chrome.collapseSidebar");

  function update(next: Partial<SidebarPrefs>) {
    setPrefs((current) => {
      const merged = { ...current, ...next };
      savePrefs(merged);
      return merged;
    });
  }

  function badge(item: NavItem): ReactNode {
    if (item.section === "home" && attentionCount > 0) {
      return (
        <span className="bos-side-link__badge bos-count" aria-label={t("chrome.attentionCountAria", { n: attentionCount })}>
          {attentionCount}
        </span>
      );
    }
    if (item.section === "support" && supportUnread > 0) {
      return (
        <span className="bos-side-link__badge bos-count" aria-label={t("chrome.supportUnreadAria", { n: supportUnread })}>
          {supportUnread}
        </span>
      );
    }
    if (item.section === "servers" && serversAlert) {
      return (
        <span className="bos-side-link__badge bos-count" aria-label={t("chrome.serverNeedsAttentionAria")}>
          !
        </span>
      );
    }
    if (item.section === "integrations" && sourcesAlert) {
      return (
        <span className="bos-side-link__badge bos-count" aria-label={t("chrome.sourceNeedsAttentionAria")}>
          !
        </span>
      );
    }
    return null;
  }

  return (
    <aside className="bos-sidebar" aria-label={t("chrome.workspace")} data-collapsed={prefs.collapsed && !editing ? "" : undefined} data-editing={editing ? "" : undefined}>
      <div className="bos-side-head">
        <a href={navHref(BASE, query, NAV_GROUPS[0].items[0])} className="bos-side-brand" title={t("chrome.brand")}>
          <Logo width={22} height={22} />
          <span>{t("chrome.brand")}</span>
        </a>
        <button
          type="button"
          className="bos-side-icon-btn bos-side-toggle"
          aria-label={collapseLabel}
          title={collapseLabel}
          onClick={() => update({ collapsed: !prefs.collapsed })}
        >
          <SidebarIcon size={18} />
        </button>
      </div>
      <PaletteTrigger compact={prefs.collapsed && !editing} />

      <nav aria-label={t("chrome.admin")} className="bos-side-scroll">
        {editing ? (
          <div className="bos-side-editbar">
            <span>{t("chrome.sidebarSettings")}</span>
            <button type="button" className="bos-side-editbar__done" onClick={() => setEditing(false)}>
              {t("chrome.done")}
            </button>
          </div>
        ) : null}
        {NAV_GROUPS.map((group) => (
          <SideGroup
            key={group.id}
            group={group}
            query={query}
            editing={editing}
            hidden={hidden}
            folded={prefs.folded.includes(group.id)}
            alert={group.items.some((item) => badge(item) !== null)}
            badge={badge}
            t={t}
            onFold={(fold) => update({ folded: toggled(prefs.folded, group.id, fold) })}
            onHide={(keys, hide) => update({ hidden: keys.reduce((list, key) => toggled(list, key, hide), prefs.hidden) })}
          />
        ))}
      </nav>

      <AccountMenu
        account={account}
        settingsHref={navHref(BASE, query, SETTINGS_ITEM)}
        onSettings={query.section === "settings"}
        collapsed={prefs.collapsed}
        onCustomize={() => setEditing(true)}
        onToggleCollapsed={() => update({ collapsed: !prefs.collapsed })}
      />
    </aside>
  );
}

export function ItemIcon({ item }: { item: NavItem }) {
  return item.project && hasProjectLogo(item.project) ? (
    <span className="bos-side-link__logo">
      <ProjectLogo project={item.project} alt="" size={18} />
    </span>
  ) : (
    sectionIcon(item.section)
  );
}

function SideGroup({
  group,
  query,
  editing,
  hidden,
  folded,
  alert,
  badge,
  t,
  onFold,
  onHide,
}: {
  group: NavGroup;
  query: WorkspaceQuery;
  editing: boolean;
  hidden: Set<string>;
  folded: boolean;
  alert: boolean;
  badge: (item: NavItem) => ReactNode;
  t: ReturnType<typeof useBosT>;
  onFold: (fold: boolean) => void;
  onHide: (keys: string[], hide: boolean) => void;
}) {
  const keys = group.items.map(navKey);
  const groupLabel = navGroupLabel(group, t);

  if (editing) {
    const allHidden = keys.every((key) => hidden.has(key));
    return (
      <div className="bos-side-group">
        {groupLabel ? (
          <div className="bos-side-group__head">
            <span className="bos-side-group__title">{groupLabel}</span>
            <button
              type="button"
              className="bos-side-icon-btn"
              aria-label={allHidden ? t("chrome.showAllOf", { name: groupLabel }) : t("chrome.hideAllOf", { name: groupLabel })}
              title={allHidden ? t("chrome.showGroup") : t("chrome.hideGroup")}
              onClick={() => onHide(keys, !allHidden)}
            >
              {allHidden ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
            </button>
          </div>
        ) : null}
        {group.items.map((item) => {
          const key = navKey(item);
          const off = hidden.has(key);
          return (
            <button key={key} type="button" className="bos-side-link" data-off={off ? "" : undefined} aria-pressed={!off} onClick={() => onHide([key], !off)}>
              <ItemIcon item={item} />
              <span className="bos-side-link__text">{navItemLabel(item, t)}</span>
              <span className="bos-side-link__eye" aria-hidden>
                {off ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  // The page you are on stays reachable even when hidden or folded away.
  const visible = group.items.filter((item) => !hidden.has(navKey(item)) || isCurrent(query, item));
  if (visible.length === 0) return null;
  const panelId = `bos-side-${group.id}`;

  return (
    <div className="bos-side-group" data-folded={folded ? "" : undefined}>
      {groupLabel ? (
        <button type="button" className="bos-side-group__head bos-side-group__toggle" aria-expanded={!folded} aria-controls={panelId} onClick={() => onFold(!folded)}>
          <span className="bos-side-group__title">{groupLabel}</span>
          {folded && alert ? <span className="bos-side-group__dot" aria-label={t("chrome.groupNeedsAttentionAria")} /> : null}
          <ChevronDownIcon size={14} className="bos-side-group__chevron" />
        </button>
      ) : null}
      <div id={panelId} className="bos-side-group__items">
        {visible.map((item) => (
          <a
            key={navKey(item)}
            href={navHref(BASE, query, item)}
            className="bos-side-link"
            aria-current={isCurrent(query, item) ? "page" : undefined}
            title={navItemLabel(item, t)}
          >
            <ItemIcon item={item} />
            <span className="bos-side-link__text">{navItemLabel(item, t)}</span>
            {badge(item)}
          </a>
        ))}
      </div>
    </div>
  );
}

function AccountMenu({
  account,
  settingsHref,
  onSettings,
  collapsed,
  onCustomize,
  onToggleCollapsed,
}: {
  account: { name: string; role: string };
  settingsHref: string;
  onSettings: boolean;
  collapsed: boolean;
  onCustomize: () => void;
  onToggleCollapsed: () => void;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const t = useBosT();
  const { choice, setChoice } = useTheme();

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (anchor.current && !anchor.current.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      anchor.current?.querySelector<HTMLButtonElement>("button")?.focus();
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey, true);
    anchor.current?.querySelector<HTMLElement>(".bos-side-account__menu :is(a, button)")?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  async function logout() {
    await businessPost("/api/business-os/auth/logout", {});
    window.location.assign("/login?next=/admin");
  }

  const themes: [ThemeChoice, string, ReactNode][] = [
    ["system", t("chrome.themeSystem"), <MonitorIcon key="s" size={16} />],
    ["light", t("chrome.themeLight"), <SunIcon key="l" size={16} />],
    ["dark", t("chrome.themeDark"), <MoonIcon key="d" size={16} />],
  ];

  return (
    <div className="bos-side-account" ref={anchor}>
      <button
        type="button"
        className="bos-side-link bos-side-account__btn"
        data-current={onSettings ? "" : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title={t("chrome.settings")}
        onClick={() => setOpen((value) => !value)}
      >
        {sectionIcon("settings")}
        <span className="bos-side-link__text bos-side-account__meta">{t("chrome.settings")}</span>
        <SortIcon size={14} className="bos-side-account__chevron" />
      </button>
      {open ? (
        <div id={panelId} className="bos-pop bos-side-account__menu" role="dialog" aria-label={t("chrome.settings")}>
          <div className="bos-side-account__who">
            <span className="bos-avatar" aria-hidden>
              {account.name.charAt(0).toUpperCase()}
            </span>
            <span className="bos-side-account__meta">
              <span className="bos-side-account__name">{account.name}</span>
              <span className="bos-side-account__role">{account.role}</span>
            </span>
          </div>
          <div className="bos-menu-sep" />
          <p className="bos-side-account__label">{t("chrome.theme")}</p>
          <div className="bos-side-account__themes" role="group" aria-label={t("chrome.theme")}>
            {themes.map(([value, label, icon]) => (
              <button key={value} type="button" className="bos-side-account__theme" aria-pressed={choice === value} onClick={() => setChoice(value)}>
                {icon}
                <span className="bos-side-account__tile-text">{label}</span>
              </button>
            ))}
          </div>
          <BosLocaleSwitcher variant="tiles" />
          <div className="bos-menu-sep" />
          <a className="bos-menu-item" href={settingsHref} onClick={() => setOpen(false)}>
            {sectionIcon("settings", 16)}
            {t("chrome.accountAndSecurity")}
          </a>
          <button
            type="button"
            className="bos-menu-item"
            onClick={() => {
              setOpen(false);
              onCustomize();
            }}
          >
            <EyeIcon size={16} />
            {t("chrome.showOrHideSections")}
          </button>
          <button
            type="button"
            className="bos-menu-item bos-side-account__collapse"
            onClick={() => {
              setOpen(false);
              onToggleCollapsed();
            }}
          >
            <SidebarIcon size={16} />
            {collapsed ? t("chrome.expandSidebar") : t("chrome.iconsOnly")}
          </button>
          <div className="bos-menu-sep" />
          <button type="button" className="bos-menu-item bos-side-account__logout" onClick={logout}>
            <LogoutIcon size={16} />
            {t("chrome.logOut")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
