"use client";

import { sectionIcon } from "@/components/business-os/admin/nav-icons";
import { KpiCard } from "@/components/business-os/admin/parts";
import { useHealth } from "@/components/business-os/admin/project-status";
import { useBosT } from "@/components/business-os/i18n-provider";

/** How many project websites answer right now, from the same 60-second check as the project dots. */
export function SitesUpCard({ urls, href }: { urls: string[]; href: string }) {
  const t = useBosT();
  const health = useHealth();
  const checked = urls.map((url) => health?.get(url)).filter((result) => result !== undefined);
  const up = checked.filter((result) => result.up).length;
  const down = urls.filter((url) => health?.get(url) && !health.get(url)?.up);
  const ready = health !== null;
  return (
    <KpiCard
      label={t("sections.today.ops.sites")}
      icon={sectionIcon("projects", 16)}
      value={ready ? t("sections.today.ops.upOf", { up, total: urls.length }) : "…"}
      caption={!ready ? t("projectStatus.checking") : down.length > 0 ? t("sections.today.ops.sitesDown", { list: down.map((url) => url.replace(/^https?:\/\/(www\.)?/, "")).join(", ") }) : t("sections.today.ops.sitesAllUp")}
      tone={down.length > 0 ? "bad" : undefined}
      href={href}
      t={t}
    />
  );
}
