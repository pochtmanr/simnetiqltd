"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { BosLocale } from "@/lib/business-os/i18n";
import { bosT, type BosDictionary, type BosTranslate } from "@/lib/business-os/t";

type BosI18nValue = {
  locale: BosLocale;
  dictionary: BosDictionary;
  t: BosTranslate;
};

const BosI18nContext = createContext<BosI18nValue | null>(null);

export function BosI18nProvider({
  locale,
  dictionary,
  children,
}: {
  locale: BosLocale;
  dictionary: BosDictionary;
  children: ReactNode;
}) {
  const value = useMemo<BosI18nValue>(
    () => ({
      locale,
      dictionary,
      t: (path, vars) => bosT(dictionary, path, vars),
    }),
    [locale, dictionary]
  );

  return <BosI18nContext.Provider value={value}>{children}</BosI18nContext.Provider>;
}

export function useBosI18n(): BosI18nValue {
  const ctx = useContext(BosI18nContext);
  if (!ctx) {
    throw new Error("useBosI18n must be used within BosI18nProvider");
  }
  return ctx;
}

/** Like useBosT, but null outside the provider, for shared primitives that also render without one. */
export function useOptionalBosT(): BosTranslate | null {
  return useContext(BosI18nContext)?.t ?? null;
}

export function useBosT(): BosTranslate {
  return useBosI18n().t;
}

export function useBosLocale(): BosLocale {
  return useBosI18n().locale;
}
