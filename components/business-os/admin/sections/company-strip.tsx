import { CopyControl } from "@/components/business-os/ui/copy-control";
import { DeadlineRow } from "@/components/business-os/admin/sections/deadline-row";
import { FoldCard } from "@/components/business-os/ui/fold";
import { ButtonLink } from "@/components/business-os/ui/primitives";
import type { BosTranslate } from "@/lib/business-os/t";
import { checklistProgress, checklistRows, CHECKLIST_FOLDER } from "@/lib/business-os/company/checklist";
import { upcomingDeadlines } from "@/lib/business-os/company/deadlines";
import { companyDatesFrom, COMPANY_PROFILE, companyFullAddress } from "@/lib/business-os/company/profile";
import { londonDate } from "@/lib/business-os/finance/london";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";

function Fact({ label, value, t }: { label: string; value: string; t: BosTranslate }) {
  return (
    <div className="bos-fact">
      <span className="min-w-0 flex-1">
        <span className="bos-caption block">{label}</span>
        <span className="select-text text-sm font-medium">{value}</span>
      </span>
      <CopyControl value={value} label={t("sections.today.copy", { label: label.toLowerCase() })} />
    </div>
  );
}

/** The company's essentials at the top of the Dashboard: copyable facts, document progress and what is due next. */
export function CompanyStrip({ query, checklist, t }: { query: WorkspaceQuery; checklist: WorkspaceData["checklist"]; t: BosTranslate }) {
  const today = londonDate(new Date());
  const filesHref = `${workspaceHref("/admin", query, { section: "documents", metric: null })}&folder=${encodeURIComponent(CHECKLIST_FOLDER)}`;
  const checklistHref = workspaceHref("/admin", query, { section: "records", metric: null });
  const progress = checklist && "filesByTag" in checklist ? checklistProgress(checklistRows(checklist.filesByTag, today)) : null;
  const saved = checklist && "filesByTag" in checklist ? checklist.profile : null;
  const deadlines = upcomingDeadlines(companyDatesFrom(saved), today, 3);

  return (
    // Folded on phones so the day's work is above the fold; the summary line still says how the paperwork stands.
    <FoldCard
      title={COMPANY_PROFILE.legalName}
      meta={progress ? `${t("sections.today.companyStripShort", { number: saved?.companyNumber ?? COMPANY_PROFILE.companyNumber })} · ${t("sections.today.checklistProgress", { onFile: String(progress.onFile), required: String(progress.required) })}` : t("sections.today.companyStripMeta")}
      actions={
        <ButtonLink variant="ghost" size="sm" href={filesHref} className="bos-desktop-only">
          {t("sections.today.companyDocuments")}
        </ButtonLink>
      }
    >
      <div className="bos-company-strip">
        <div className="bos-facts">
          <Fact label={t("sections.today.companyNumber")} value={saved?.companyNumber ?? COMPANY_PROFILE.companyNumber} t={t} />
          <Fact label={t("sections.today.legalName")} value={saved?.legalName || COMPANY_PROFILE.legalName} t={t} />
          {saved?.vatNumber ? <Fact label={t("sections.today.vatNumber")} value={saved.vatNumber} t={t} /> : null}
          <Fact label={t("sections.today.registeredOffice")} value={saved?.address ?? companyFullAddress()} t={t} />
          <Fact label={t("sections.today.email")} value={COMPANY_PROFILE.emails[0]} t={t} />
        </div>
        <div className="min-w-0">
          <a className="bos-checklist-meter" href={checklistHref}>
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
              {progress
                ? progress.missing > 0
                  ? t("sections.today.checklistMissing", { missing: String(progress.missing) })
                  : t("sections.today.checklistComplete")
                : t("sections.today.checklistOpen")}
            </span>
          </a>
          <ul className="bos-rows">
            {deadlines.map((item) => (
              <DeadlineRow key={item.id} item={item} today={today} />
            ))}
          </ul>
        </div>
      </div>
    </FoldCard>
  );
}
