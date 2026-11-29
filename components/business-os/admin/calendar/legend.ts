import type { CalendarCategory, CalendarItem, CalendarSource, CalendarStatus } from "@/lib/business-os/calendar/types";
import type { Tone } from "@/components/business-os/ui/primitives";
import type { BosTranslate } from "@/lib/business-os/t";

/** How a kind of calendar item is coloured and abbreviated. Colours are token references only. */
export type LegendEntry = { color: string; glyph: string };

export const CATEGORY_VISUAL: Record<CalendarCategory, LegendEntry> = {
  advertising: { color: "var(--bos-series-4)", glyph: "Ad" },
  bill: { color: "var(--bos-series-3)", glyph: "Pay" },
  deadline: { color: "var(--bos-series-5)", glyph: "Due" },
  meeting: { color: "var(--bos-series-2)", glyph: "Mtg" },
  release: { color: "var(--bos-series-6)", glyph: "Rel" },
};

/*
 * Categories take the plain series hues so they stand out most. Sources that would
 * share a hue get a mix instead: the money ones lean on the bills amber (orange
 * when due, olive when recurring), the rest are greyed versions of a series hue.
 */
const SOURCE_TAB_NAV: Partial<Record<CalendarSource, string>> = {
  expense_due: "expenses",
  expense_paid: "expenses",
  income: "expenses",
  recurring: "subscriptions",
  renewal: "registrations",
  service_due: "registrations",
  document: "documents",
  note: "notes",
  bank: "bank",
};

export const SOURCE_VISUAL: Record<CalendarSource, LegendEntry> = {
  event: { color: "var(--bos-accent)", glyph: "Ev" },
  expense_due: { color: "color-mix(in srgb, var(--bos-series-3) 50%, var(--bos-bad))", glyph: "Exp" },
  expense_paid: { color: "var(--bos-muted)", glyph: "Paid" },
  income: { color: "var(--bos-ok)", glyph: "In" },
  recurring: { color: "color-mix(in srgb, var(--bos-series-3) 50%, var(--bos-ok))", glyph: "Rep" },
  renewal: { color: "var(--bos-series-1)", glyph: "Ren" },
  service_due: { color: "color-mix(in srgb, var(--bos-series-1) 45%, var(--bos-muted))", glyph: "Svc" },
  document: { color: "var(--bos-series-6)", glyph: "Doc" },
  note: { color: "color-mix(in srgb, var(--bos-series-4) 45%, var(--bos-muted))", glyph: "Note" },
  bank: { color: "var(--bos-info)", glyph: "Bank" },
  legacy: { color: "var(--bos-muted)", glyph: "Old" },
};

export const STATUS_TONE: Record<CalendarStatus, Tone> = {
  planned: "info",
  pending: "warn",
  overdue: "bad",
  done: "ok",
  paid: "ok",
  cancelled: "muted",
};

export function categoryLegendLabel(category: CalendarCategory, t: BosTranslate): string {
  return t(`sections.calendar.legend.categories.${category}`);
}

export function sourceLegendLabel(source: CalendarSource, t: BosTranslate): string {
  return t(`sections.calendar.legend.sources.${source}`);
}

export function sourceLegendTab(source: CalendarSource, t: BosTranslate): string | null {
  const nav = SOURCE_TAB_NAV[source];
  return nav ? t(`nav.items.${nav}.label`) : null;
}

export function statusLegendLabel(status: CalendarStatus, t: BosTranslate): string {
  return t(`sections.calendar.legend.status.${status}`);
}

export type LegendResolved = LegendEntry & { label: string };

/** Items with a category are tinted by it; everything else by where it came from. */
export function legendFor(item: Pick<CalendarItem, "category" | "source">, t: BosTranslate): LegendResolved {
  if (item.category) {
    return { ...CATEGORY_VISUAL[item.category], label: categoryLegendLabel(item.category, t) };
  }
  return { ...SOURCE_VISUAL[item.source], label: sourceLegendLabel(item.source, t) };
}

/** Faded and struck through in every view. */
export function isSettled(item: Pick<CalendarItem, "status">): boolean {
  return item.status === "done" || item.status === "cancelled";
}

/** Filter key used by the chips: events filter by category, everything else by source. */
export function filterKey(item: Pick<CalendarItem, "category" | "source">): string {
  return item.category ? `category:${item.category}` : `source:${item.source}`;
}