"use client";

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

/**
 * `seg`: short codes in a compact segmented control (sign-in page).
 * `fill`: full names, buttons share the control's full width (settings page).
 * `tiles`: full names as tiles, matching the theme tiles in the sidebar menu.
 */
export function BosLocaleSwitcher({ className = "", variant = "seg" }: { className?: string; variant?: "seg" | "fill" | "tiles" }) {
  const { locale, t } = useBosI18n();

  function select(next: BosLocale) {
    if (next === locale) return;
    rememberLocale(next);
    // Full reload so the server layout re-reads BOS_LOCALE. Avoids useRouter,
    // which throws outside App Router (e.g. static render tests).
    window.location.reload();
  }

  if (variant === "tiles") {
    return (
      <div className={className}>
        <p className="bos-side-account__label">{t("meta.language")}</p>
        <div className="bos-side-account__themes" data-count={BOS_LOCALES.length} role="group" aria-label={t("meta.language")}>
          {BOS_LOCALES.map((value) => (
            <button key={value} type="button" className="bos-side-account__theme" aria-pressed={locale === value} onClick={() => select(value)}>
              <span className="bos-side-account__code">{BOS_LOCALE_SHORT[value]}</span>
              <span className="bos-side-account__tile-text">{BOS_LOCALE_LABELS[value]}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const fill = variant === "fill";
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <p className="bos-label">{t("meta.language")}</p>
      <div className="bos-seg" data-fill={fill ? "" : undefined} role="group" aria-label={t("meta.language")}>
        {BOS_LOCALES.map((value) => (
          <button
            key={value}
            type="button"
            className="bos-seg__item"
            aria-pressed={locale === value}
            title={BOS_LOCALE_LABELS[value]}
            onClick={() => select(value)}
          >
            {fill ? BOS_LOCALE_LABELS[value] : BOS_LOCALE_SHORT[value]}
          </button>
        ))}
      </div>
    </div>
  );
}
