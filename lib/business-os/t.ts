export type BosDictionary = typeof import("@/messages/business-os/en.json");

/** Client- and server-safe lookup. Lives outside server-only so islands can import it. */
export function bosT(
  dictionary: BosDictionary,
  path: string,
  vars?: Record<string, string | number>
): string {
  const parts = path.split(".");
  let cur: unknown = dictionary;
  for (const part of parts) {
    if (cur === null || typeof cur !== "object" || !(part in cur)) {
      return path;
    }
    cur = (cur as Record<string, unknown>)[part];
  }
  if (typeof cur !== "string") return path;
  if (!vars) return cur;
  return cur.replace(/\{(\w+)\}/g, (_, key: string) =>
    key in vars ? String(vars[key]) : `{${key}}`
  );
}

export type BosTranslate = (
  path: string,
  vars?: Record<string, string | number>
) => string;

/**
 * The singular key `base` or the plural key `${base}s` for a count: English uses the singular for 1,
 * Russian for 1, 21, 31… (but not 11), which covers words that follow a preposition such as «у».
 */
export function pluralWord(count: number, base: string, locale: string, t: BosTranslate): string {
  const one = locale === "ru" ? count % 10 === 1 && count % 100 !== 11 : count === 1;
  return t(one ? base : `${base}s`);
}
