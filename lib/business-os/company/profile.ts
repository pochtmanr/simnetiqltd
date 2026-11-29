/**
 * Official Simnetiq facts already published on simnetiq.com.
 * VAT has no public number; the impressum says it is available on request.
 * Keep this aligned with Doppler admin's company card.
 */

import type { CompanyDates } from "@/lib/business-os/company/deadlines";
import type { BosTranslate } from "@/lib/business-os/t";

const ADDRESS = {
  street: "2 Frederick Street",
  area: "Kings Cross",
  city: "London",
  land: "England and Wales",
  country: "United Kingdom",
  postcode: "WC1X 0ND",
} as const;

export const COMPANY_PROFILE = {
  legalName: "Simnetiq Ltd",
  companyNumber: "16861177",
  vat: "On request",
  address: ADDRESS,
  emails: ["support@simnetiq.com"] as const,
  sites: ["simnetiq.com", "dopplervpn.org"] as const,
} as const;

/**
 * Dates from the public Companies House record (read 28 November 2026).
 * The VAT quarter group is on the VAT certificate; null until it is entered.
 */
export const COMPANY_DATES: CompanyDates = {
  incorporatedOn: "2025-11-17",
  yearEnd: { month: 11, day: 30 },
  vatStagger: null,
  oneOff: [
    {
      id: "director-identity-verification",
      title: "Director identity verification",
      due: "2026-11-30",
      detail: "Verify with GOV.UK One Login. The confirmation statement cannot be filed before this is done.",
    },
  ],
  // Both done on 29 November 2026 (CS01 submission 120-781600).
  filed: ["director-identity-verification", "confirmation-statement-2026-11-16"],
};

export function companyFullAddress(): string {
  const { street, area, city, postcode, land, country } = ADDRESS;
  return `${street}, ${area}, ${city}, ${postcode}, ${land}, ${country}`;
}

/** Flat copy fields for the Files card and MCP. */
export type CompanyCopyField = { id: string; label: string; value: string; group: string };

export function companyCopyFields(t?: BosTranslate): CompanyCopyField[] {
  const { address } = COMPANY_PROFILE;
  const label = (id: string, fallback: string) => (t ? t(`company.profile.fields.${id}`) : fallback);
  const group = (id: string, fallback: string) => (t ? t(`company.profile.groups.${id}`) : fallback);
  return [
    { id: "legalName", label: label("legalName", "Legal name"), value: COMPANY_PROFILE.legalName, group: group("business", "Business") },
    { id: "companyNumber", label: label("companyNumber", "Company number"), value: COMPANY_PROFILE.companyNumber, group: group("business", "Business") },
    { id: "vat", label: label("vat", "VAT"), value: COMPANY_PROFILE.vat, group: group("business", "Business") },
    { id: "street", label: label("street", "Street and number"), value: address.street, group: group("address", "Address") },
    { id: "area", label: label("area", "Area"), value: address.area, group: group("address", "Address") },
    { id: "city", label: label("city", "City"), value: address.city, group: group("address", "Address") },
    { id: "land", label: label("land", "Land"), value: address.land, group: group("address", "Address") },
    { id: "country", label: label("country", "Country"), value: address.country, group: group("address", "Address") },
    { id: "postcode", label: label("postcode", "Postcode"), value: address.postcode, group: group("address", "Address") },
    { id: "fullAddress", label: label("fullAddress", "Full address"), value: companyFullAddress(), group: group("address", "Address") },
    ...COMPANY_PROFILE.emails.map((email, index) => ({
      id: `email-${index}`,
      label: label("email", "Email"),
      value: email,
      group: group("email", "Email"),
    })),
    ...COMPANY_PROFILE.sites.map((host) => ({
      id: `site-${host}`,
      label: host,
      value: host,
      group: group("sites", "Sites"),
    })),
  ];
}

/** The editable profile row (business_os.legal_entities), as the database functions return it. */
export type CompanyProfileRow = {
  legalName: string;
  jurisdiction: string | null;
  companyNumber: string | null;
  utr: string | null;
  address: string | null;
  incorporatedOn: string | null;
  yearEndMonth: number | null;
  yearEndDay: number | null;
  vatNumber: string | null;
  vatStagger: number | null;
  directorName: string | null;
};

/** Filing dates from the saved profile; what was never entered falls back to the public record above. */
export function companyDatesFrom(row: CompanyProfileRow | null | undefined): CompanyDates {
  if (!row) return COMPANY_DATES;
  return {
    incorporatedOn: row.incorporatedOn ?? COMPANY_DATES.incorporatedOn,
    yearEnd: row.yearEndMonth && row.yearEndDay ? { month: row.yearEndMonth, day: row.yearEndDay } : COMPANY_DATES.yearEnd,
    vatStagger: row.vatStagger === 1 || row.vatStagger === 2 || row.vatStagger === 3 ? row.vatStagger : COMPANY_DATES.vatStagger,
    oneOff: COMPANY_DATES.oneOff,
    filed: COMPANY_DATES.filed,
  };
}
