import "server-only";
import { cookies } from "next/headers";
import {
  BOS_LOCALE_COOKIE,
  parseBosLocale,
  type BosLocale,
} from "@/lib/business-os/i18n";
import type { BosDictionary } from "@/lib/business-os/t";

export type { BosDictionary };

const loaders = {
  en: () => import("@/messages/business-os/en.json").then((m) => m.default),
  ru: () => import("@/messages/business-os/ru.json").then((m) => m.default),
} satisfies Record<BosLocale, () => Promise<BosDictionary>>;

export async function getBosDictionary(locale: BosLocale): Promise<BosDictionary> {
  return loaders[locale]();
}

export async function getBosLocale(): Promise<BosLocale> {
  const value = (await cookies()).get(BOS_LOCALE_COOKIE)?.value;
  return parseBosLocale(value);
}

export async function loadBosI18n(): Promise<{ locale: BosLocale; dictionary: BosDictionary }> {
  try {
    const locale = await getBosLocale();
    const dictionary = await getBosDictionary(locale);
    return { locale, dictionary };
  } catch {
    const locale: BosLocale = "en";
    const dictionary = await getBosDictionary(locale);
    return { locale, dictionary };
  }
}
