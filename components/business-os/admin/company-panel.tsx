"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { DeadlineRow } from "@/components/business-os/admin/sections/deadline-row";
import { useBosT } from "@/components/business-os/i18n-provider";
import { CopyControl } from "@/components/business-os/ui/copy-control";
import { CloseIcon, CopyIcon, RegistryIcon } from "@/components/business-os/ui/icons";
import { Sheet, useMediaQuery } from "@/components/business-os/ui/overlay";
import { Button, ButtonLink } from "@/components/business-os/ui/primitives";
import { Logo } from "@/components/logo";
import { copyText } from "@/lib/business-os/copy-text";
import { checklistProgress, checklistRows, CHECKLIST_FOLDER } from "@/lib/business-os/company/checklist";
import { upcomingDeadlines } from "@/lib/business-os/company/deadlines";
import type { CompanyChecklist } from "@/lib/business-os/company/load";
import { companyCopyFields, companyDatesFrom, COMPANY_PROFILE, companyFullAddress } from "@/lib/business-os/company/profile";
import { londonDate } from "@/lib/business-os/finance/london";
import type { BosTranslate } from "@/lib/business-os/t";

/** Remembers, per browser, that the panel is docked open on wide screens, so the server renders the same layout. */
export const COMPANY_PANEL_COOKIE = "bos_company";
const EVENT = "bos:company-panel";
/** Wide enough to give up ~400px and keep the page usable beside it. */
const DOCK_QUERY = "(min-width: 1280px)";

/** Toggles the panel from anywhere: the ⌘K palette, the phone "More" sheet. */
export const toggleCompanyPanel = () => window.dispatchEvent(new Event(EVENT));

type PanelState = { open: boolean; toggle: () => void; close: () => void; docked: boolean };
const PanelContext = createContext<PanelState>({ open: false, toggle: () => {}, close: () => {}, docked: false });

/**
 * Owns the panel's state for the whole admin frame. On wide screens "open" is the docked column and is kept in a cookie;
 * below that the panel is a sheet, opened only on request, so a phone never starts with it covering the page.
 */
export function CompanyPanelProvider({ initialDocked, children }: { initialDocked: boolean; children: ReactNode }) {
  const wide = useMediaQuery(DOCK_QUERY);
  const [docked, setDocked] = useState(initialDocked);
  const [sheet, setSheet] = useState(false);

  const setDock = useCallback((value: boolean) => {
    setDocked(value);
    document.cookie = `${COMPANY_PANEL_COOKIE}=${value ? "1" : ""}; path=/; max-age=${value ? 31536000 : 0}; samesite=lax`;
  }, []);
  const toggle = useCallback(() => {
    if (window.matchMedia(DOCK_QUERY).matches) setDock(!docked);
    else setSheet((value) => !value);
  }, [docked, setDock]);
  const close = useCallback(() => {
    if (window.matchMedia(DOCK_QUERY).matches) setDock(false);
    setSheet(false);
  }, [setDock]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      // ⇧C, but never while typing.
      if (event.key !== "C" || !event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], .cm-editor")) return;
      event.preventDefault();
      toggle();
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener(EVENT, toggle);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(EVENT, toggle);
    };
  }, [toggle]);

  const value = useMemo(() => ({ open: wide ? docked : sheet, toggle, close, docked }), [wide, docked, sheet, toggle, close]);
  return <PanelContext.Provider value={value}>{children}</PanelContext.Provider>;
}

/** The page-head button. Pressed while the panel is showing. */
export function CompanyPanelButton() {
  const t = useBosT();
  const { open, toggle } = useContext(PanelContext);
  return (
    <Button variant="secondary" size="sm" className="bos-company-btn" aria-pressed={open} onClick={toggle} title={`${t("company.panel.title")} (⇧C)`} aria-keyshortcuts="Shift+C">
      <RegistryIcon size={16} />
      <span className="bos-company-btn__text">{t("company.panel.button")}</span>
    </Button>
  );
}

/** Docked column on wide screens (rendered from the server cookie, so no flash), sheet below. */
export function CompanyPanel({ checklist, links }: { checklist: CompanyChecklist | undefined; links: { records: string; documents: string } }) {
  const t = useBosT();
  const { open, close, docked } = useContext(PanelContext);
  const wide = useMediaQuery(DOCK_QUERY);
  return (
    <>
      {docked ? (
        <aside className="bos-company-panel" aria-label={t("company.panel.title")}>
          <header className="bos-company-panel__head">
            <h2 className="bos-sheet__title">{t("company.panel.title")}</h2>
            <Button variant="ghost" iconOnly aria-label={t("common.close")} onClick={close}>
              <CloseIcon />
            </Button>
          </header>
          <div className="bos-company-panel__body">
            <CompanyDetails checklist={checklist} links={links} t={t} />
          </div>
        </aside>
      ) : null}
      <Sheet open={open && !wide} onClose={close} title={t("company.panel.title")}>
        <CompanyDetails checklist={checklist} links={links} t={t} />
      </Sheet>
    </>
  );
}

/** The address split the way forms ask for it; the one-line version is under Requisites. */
const ADDRESS_FIELDS = ["street", "area", "city", "postcode", "land", "country"];

function Row({ label, value, t }: { label: string; value: string; t: BosTranslate }) {
  return (
    <div className="bos-company-row">
      <span className="min-w-0 flex-1">
        <span className="bos-caption block">{label}</span>
        <span className="select-text break-words text-sm font-medium">{value}</span>
      </span>
      <CopyControl value={value} label={t("company.infoCard.copy", { label })} />
    </div>
  );
}

function CopyAll({ text, t }: { text: string; t: BosTranslate }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 1800);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <Button variant="secondary" size="sm" block onClick={async () => setState((await copyText(text)) ? "copied" : "failed")}>
      <CopyIcon size={16} />
      <span aria-live="polite">{state === "copied" ? t("company.panel.copied") : state === "failed" ? t("company.panel.copyFailed") : t("company.panel.copyAll")}</span>
    </Button>
  );
}

/** Everything a form asks for, the paperwork state and what is due next. Saved profile first, published facts as fallback. */
function CompanyDetails({ checklist, links, t }: { checklist: CompanyChecklist | undefined; links: { records: string; documents: string }; t: BosTranslate }) {
  const today = londonDate(new Date());
  const ready = checklist && "filesByTag" in checklist ? checklist : null;
  const saved = ready?.profile ?? null;
  const progress = ready ? checklistProgress(checklistRows(ready.filesByTag, today)) : null;
  const deadlines = upcomingDeadlines(companyDatesFrom(saved), today, 3);
  const fields = companyCopyFields(t);
  const address = fields.filter((field) => ADDRESS_FIELDS.includes(field.id));
  const sites = fields.filter((field) => field.id.startsWith("site-"));

  const legalName = saved?.legalName || COMPANY_PROFILE.legalName;
  const number = saved?.companyNumber ?? COMPANY_PROFILE.companyNumber;
  const office = saved?.address ?? companyFullAddress();
  const essentials: [string, string][] = [
    [t("sections.today.legalName"), legalName],
    [t("sections.today.companyNumber"), number],
    [t("sections.today.vatNumber"), saved?.vatNumber || COMPANY_PROFILE.vat],
    [t("sections.today.registeredOffice"), office],
    ...(saved?.directorName ? ([[t("company.panel.director"), saved.directorName]] as [string, string][]) : []),
    ...COMPANY_PROFILE.emails.map((email): [string, string] => [t("sections.today.email"), email]),
  ];
  const allText = essentials.map(([label, value]) => `${label}: ${value}`).join("\n");
  const filesHref = `${links.documents}&folder=${encodeURIComponent(CHECKLIST_FOLDER)}`;

  return (
    <div className="bos-company-details">
      <div className="bos-company-id">
        <span className="bos-company-id__logo" aria-hidden>
          <Logo width={22} height={22} className="!text-[color:var(--bos-accent)]" />
        </span>
        <span className="min-w-0">
          <span className="block truncate font-semibold">{legalName}</span>
          <span className="bos-caption block">{t("sections.today.companyStripShort", { number })}</span>
        </span>
      </div>

      <section className="bos-company-group">
        <p className="bos-label">{t("company.panel.requisites")}</p>
        <div className="bos-company-list">
          {essentials.map(([label, value]) => (
            <Row key={`${label}:${value}`} label={label} value={value} t={t} />
          ))}
        </div>
        <div className="mt-2">
          <CopyAll text={allText} t={t} />
        </div>
      </section>

      <section className="bos-company-group">
        <p className="bos-label">{t("company.panel.documents")}</p>
        <a className="bos-checklist-meter" href={filesHref}>
          <span className="flex items-baseline justify-between gap-3">
            <span className="text-sm font-medium">{t("sections.today.companyDocuments")}</span>
            <span className="bos-caption">
              {progress ? t("sections.today.checklistProgress", { onFile: String(progress.onFile), required: String(progress.required) }) : t("sections.today.checklistUnavailable")}
            </span>
          </span>
          <span className="bos-vault-bar" aria-hidden>
            <span style={{ width: progress && progress.required > 0 ? `${(progress.onFile / progress.required) * 100}%` : "0%" }} />
          </span>
          <span className="bos-caption">
            {progress ? (progress.missing > 0 ? t("sections.today.checklistMissing", { missing: String(progress.missing) }) : t("sections.today.checklistComplete")) : t("sections.today.checklistOpen")}
          </span>
        </a>
      </section>

      {deadlines.length > 0 ? (
        <section className="bos-company-group">
          <p className="bos-label">{t("company.panel.deadlines")}</p>
          <ul className="bos-rows">
            {deadlines.map((item) => (
              <DeadlineRow key={item.id} item={item} today={today} />
            ))}
          </ul>
        </section>
      ) : null}

      <section className="bos-company-group">
        <p className="bos-label">{t("company.panel.address")}</p>
        <div className="bos-company-list">
          {address.map((field) => (
            <Row key={field.id} label={field.label} value={field.value} t={t} />
          ))}
        </div>
      </section>

      {sites.length > 0 ? (
        <section className="bos-company-group">
          <p className="bos-label">{t("company.profile.groups.sites")}</p>
          <div className="bos-company-list">
            {sites.map((field) => (
              <Row key={field.id} label={t("company.panel.site")} value={field.value} t={t} />
            ))}
          </div>
        </section>
      ) : null}

      <div className="bos-company-details__foot">
        <ButtonLink variant="ghost" size="sm" href={links.records}>
          {t("company.panel.editProfile")}
        </ButtonLink>
        <ButtonLink variant="ghost" size="sm" href={filesHref}>
          {t("sections.today.companyDocuments")}
        </ButtonLink>
      </div>
      <p className="bos-caption">{t("company.infoCard.caption")}</p>
    </div>
  );
}
