import "server-only";
import { parseCalendarParams, withCalendarParams } from "@/lib/business-os/calendar/params";
import { isUuid } from "@/lib/business-os/finance/body";
import { parseWorkspaceQuery, workspaceHref } from "@/lib/business-os/workspace/filters";

type Params = Record<string, string | string[] | undefined>;
export type LoginDestination = "/tg" | "/admin" | `/admin?${string}`;

/** Rebuild the destination from recognized filters. Never forward a supplied URL or arbitrary query keys. */
function adminPath(params: Params): LoginDestination {
  if (!Object.keys(params).length) return "/admin";
  const query = parseWorkspaceQuery(params, "admin");
  const project = query.project && /^[a-z0-9-]{1,40}$/.test(query.project) ? query.project : null;
  let href = workspaceHref("/admin", query, { project });
  if (query.section === "timeline") href = withCalendarParams(href, parseCalendarParams(params));
  if (query.section === "support" && isUuid(params.ticket)) href += `&ticket=${params.ticket}`;
  return href as `/admin?${string}`;
}

export function adminLoginHref(params: Params): string {
  return `/login?${new URLSearchParams({ next: adminPath(params) })}`;
}

export function safeNextPath(value: string | string[] | null | undefined): LoginDestination {
  if (value === "/tg") return "/tg";
  if (typeof value !== "string" || !value.startsWith("/admin?")) return "/admin";
  const search = new URLSearchParams(value.slice("/admin?".length));
  return adminPath(Object.fromEntries(search));
}
