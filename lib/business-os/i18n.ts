export const BOS_LOCALES = ["en", "ru"] as const;
export type BosLocale = (typeof BOS_LOCALES)[number];

export const DEFAULT_BOS_LOCALE: BosLocale = "en";
export const BOS_LOCALE_COOKIE = "BOS_LOCALE";

export const BOS_LOCALE_LABELS: Record<BosLocale, string> = {
  en: "English",
  ru: "Русский",
};

export const BOS_LOCALE_SHORT: Record<BosLocale, string> = {
  en: "EN",
  ru: "RU",
};

export const BOS_HTML_LANG: Record<BosLocale, string> = {
  en: "en-GB",
  ru: "ru-RU",
};

export const BOS_INTL_LOCALE: Record<BosLocale, string> = {
  en: "en-GB",
  ru: "ru-RU",
};

export function isBosLocale(value: string | undefined | null): value is BosLocale {
  return value === "en" || value === "ru";
}

export function parseBosLocale(value: string | undefined | null): BosLocale {
  return isBosLocale(value) ? value : DEFAULT_BOS_LOCALE;
}
