import { GoogleAnalyticsIcon, SearchConsoleIcon } from "@/components/business-os/ui/icons";
import type { BosTranslate } from "@/lib/business-os/t";
import type { TrafficProvider } from "@/lib/business-os/web/types";

/** The brand mark of the service a figure came from: Google Analytics or Search Console. Vercel has no mark yet. */
export function ProviderIcon({ provider, size = 16, className }: { provider: TrafficProvider | string | null | undefined; size?: number; className?: string }) {
  const label = provider === "ga4" ? "Google Analytics" : provider === "gsc" ? "Google Search Console" : null;
  if (!label) return null;
  const Icon = provider === "ga4" ? GoogleAnalyticsIcon : SearchConsoleIcon;
  return (
    <span className={className ? `inline-flex shrink-0 ${className}` : "inline-flex shrink-0"} title={label}>
      <Icon size={size} />
    </span>
  );
}

export function providerLabel(provider: TrafficProvider | string, t: BosTranslate): string {
  return provider === "ga4" || provider === "gsc" || provider === "vercel" ? t(`sections.web.provider.${provider}`) : provider;
}
