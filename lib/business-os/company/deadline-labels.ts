import type { BosLocale } from "@/lib/business-os/i18n";
import type { BosTranslate } from "@/lib/business-os/t";
import type { Deadline } from "@/lib/business-os/company/deadlines";

function longDate(iso: string, locale: BosLocale): string {
  const date = new Date(`${iso}T12:00:00Z`);
  return new Intl.DateTimeFormat(locale === "ru" ? "ru-RU" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/** Map one-off deadline ids (stable) to dictionary key suffixes (camelCase). */
const ONE_OFF_KEYS: Record<string, string> = {
  "director-identity-verification": "directorIdentity",
};

function oneOffKey(id: string): string {
  return ONE_OFF_KEYS[id] ?? id;
}

export function deadlineTitle(item: Deadline, t: BosTranslate): string {
  switch (item.meta.type) {
    case "one_off":
      return t(`company.deadlines.titles.${oneOffKey(item.meta.key)}`);
    case "confirmation":
      return t("company.deadlines.titles.confirmationStatement");
    case "accounts":
      return t("company.deadlines.titles.annualAccounts");
    case "corp_tax":
      return t("company.deadlines.titles.corporationTax");
    case "company_tax_return":
      return t("company.deadlines.titles.companyTaxReturn");
    case "vat":
      return t("company.deadlines.titles.vatReturn");
    default:
      return item.title;
  }
}

export function deadlineDetail(item: Deadline, t: BosTranslate, locale: BosLocale): string {
  switch (item.meta.type) {
    case "one_off":
      return t(`company.deadlines.details.${oneOffKey(item.meta.key)}`);
    case "confirmation":
      return t("company.deadlines.details.confirmationStatement", { date: longDate(item.meta.statement, locale) });
    case "accounts":
      return t("company.deadlines.details.annualAccounts", { date: longDate(item.meta.periodEnd, locale) });
    case "corp_tax":
      return t("company.deadlines.details.corporationTax", {
        start: longDate(item.meta.periodStart, locale),
        end: longDate(item.meta.periodEnd, locale),
      });
    case "company_tax_return":
      return item.meta.twoReturns
        ? t("company.deadlines.details.companyTaxReturnSplit", { date: longDate(item.meta.periodEnd, locale) })
        : t("company.deadlines.details.companyTaxReturn", { date: longDate(item.meta.periodEnd, locale) });
    case "vat":
      return t("company.deadlines.details.vatReturn", { date: longDate(item.meta.quarterEnd, locale) });
    default:
      return item.detail;
  }
}

export function dueLabel(days: number, t: BosTranslate): string {
  if (days === -1) return t("company.deadlines.due.overdueOne");
  if (days < 0) return t("company.deadlines.due.overdue", { n: -days });
  if (days === 0) return t("company.deadlines.due.today");
  if (days === 1) return t("company.deadlines.due.tomorrow");
  return days <= 60 ? t("company.deadlines.due.inDays", { n: days }) : "";
}