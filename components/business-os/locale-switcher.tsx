"use client";

import { useRouter } from "next/navigation";
import { useBosI18n } from "@/components/business-os/i18n-provider";
import {
  BOS_LOCALES,
  BOS_LOCALE_COOKIE,
  BOS_LOCALE_LABELS,
  BOS_LOCALE_SHORT,
  type BosLocale,
} from "@/lib/business-os/i18n";

function rememberLocale(locale: BosLocale) {
  document.cookie = `${BOS_LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
}

export function BosLocaleSwitcher({ className = "" }: { className?: string }) {
  const { locale, t } = useBosI18n();
  const router = useRouter();

  function select(next: BosLocale) {
    if (next === locale) return;
    rememberLocale(next);
    router.refresh();
  }

  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <p className="bos-label">{t("meta.language")}</p>
      <div className="bos-seg" role="group" aria-label={t("meta.language")}>
        {BOS_LOCALES.map((value) => (
          <button
            key={value}
            type="button"
            className="bos-seg__item"
            aria-pressed={locale === value}
            title={BOS_LOCALE_LABELS[value]}
            onClick={() => select(value)}
          >
            {BOS_LOCALE_SHORT[value]}
          </button>
        ))}
      </div>
    </div>
  );
}
