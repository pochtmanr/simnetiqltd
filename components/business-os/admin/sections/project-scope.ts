/** Which projects a board KPI card narrows the list to. Pure, so the board's filters can be tested without a browser. */

export type ProjectScope = "reporting" | "down" | "failing";

type Scoped = { reporting: boolean | null; health: string[]; source: { status: string } | null };

export function inProjectScope(item: Scoped, scope: ProjectScope, health: Map<string, { up: boolean }> | null): boolean {
  if (scope === "reporting") return item.reporting === true;
  if (scope === "down") return item.health.some((url) => health?.get(url)?.up === false);
  return item.source?.status === "failing" || item.source?.status === "degraded";
}
