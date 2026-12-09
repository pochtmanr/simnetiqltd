import type { BosTranslate } from "@/lib/business-os/t";
import type { TrafficProvider } from "@/lib/business-os/web/types";

const PROVIDER_LABEL: Record<TrafficProvider, string> = { ga4: "Google Analytics", gsc: "Search Console", vercel: "Vercel" };

const ERROR_TEXT: Record<string, string> = {
  google_unconfigured: "The Google service account is not set up (GOOGLE_SA_CLIENT_EMAIL, GOOGLE_SA_PRIVATE_KEY).",
  google_key_invalid: "Google refused the service account key. Create a new key and update GOOGLE_SA_PRIVATE_KEY.",
  google_unavailable: "Google did not answer. The next sync tries again.",
  rate_limited: "Google is limiting requests. The next sync tries again.",
  response_invalid: "Google sent an answer Business OS could not read.",
  ga4_no_access: "Add {email} as Viewer in GA4 property {property} (Admin › Property access management).",
  ga4_api_disabled: "Enable the Google Analytics Data API in the service account's Google Cloud project.",
  ga4_property_missing: "GA4 property {property} was not found. Check the numeric property id (Admin › Property details).",
  ga4_bad_request: "GA4 refused the report request for property {property}.",
  gsc_no_access: "Add {email} as a user (Restricted is enough) in Search Console for {site} (Settings › Users and permissions).",
  gsc_api_disabled: "Enable the Google Search Console API in the service account's Google Cloud project.",
};

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => vars[key] ?? match);
}

/** `t(path, vars)`, or the English fallback when there is no `t` or the key is missing. */
export function translated(t: BosTranslate | undefined, path: string, fallback: string, vars: Record<string, string | number> = {}): string {
  if (t) {
    const value = t(path, vars);
    if (value !== path) return value;
  }
  return fill(fallback, Object.fromEntries(Object.entries(vars).map(([key, value]) => [key, String(value)])));
}

export function providerName(provider: TrafficProvider, t?: BosTranslate): string {
  return translated(t, `sections.web.provider.${provider}`, PROVIDER_LABEL[provider]);
}

/** What a stored pull error means and what the owner does about it. Unknown codes are humanized. */
export function webErrorText(
  code: string,
  context: { provider: TrafficProvider; email: string | null; propertyId: string | null; siteUrl: string | null },
  t?: BosTranslate,
): string {
  const fallback = ERROR_TEXT[code];
  if (!fallback) {
    const spaced = code.replaceAll("_", " ");
    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
  }
  return translated(t, `sections.web.error.${code}`, fallback, {
    email: context.email ?? "the service account",
    property: context.propertyId ?? "—",
    site: context.siteUrl ?? "—",
  });
}
