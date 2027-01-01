import type { BosTranslate } from "@/lib/business-os/t";

/** A new product can supply a category or language before it has an admin translation. */
export function blogLabel(t: BosTranslate, group: "categories" | "locale", value: string): string {
  const path = `sections.blog.${group}.${value}`;
  const label = t(path);
  if (label !== path) return label;
  return group === "locale" ? value.toUpperCase() : value.replace(/[-_]/g, " ");
}
