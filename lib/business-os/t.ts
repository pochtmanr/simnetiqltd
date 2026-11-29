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
