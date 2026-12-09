import { KpiCard } from "@/components/business-os/admin/parts";
import { sectionIcon } from "@/components/business-os/admin/nav-icons";
import { rcCount, rcDeltaBadge, rcMoney } from "@/components/business-os/admin/sections/rc-subscriptions";
import { hasProjectLogo, ProjectLogo } from "@/components/project-logo";
import { periodValue, rcCurrency, rcSpark, rcSplit } from "@/lib/business-os/rc/view";
import type { BosTranslate } from "@/lib/business-os/t";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";

/** The Dashboard's Apps row: RevenueCat revenue, proceeds, MRR and trials for the period. Cards stay when empty and say why. */
export function AppsKpis({ query, data, t }: { query: WorkspaceQuery; data: WorkspaceData; t: BosTranslate }) {
  const href = workspaceHref("/admin", query, { section: "subscriptions", metric: null });
  const rc = data.rc && !("error" in data.rc) ? data.rc : null;
  const ready = rc && rc.projects.some((p) => p.fetchedAt);
  const reason = !rc ? t("sections.rc.unavailableTitle") : !rc.projects.some((p) => p.configured) ? t("sections.rc.unconfiguredTitle") : t("sections.rc.waitingTitle");
  const currency = rc ? rcCurrency(rc.projects) : "USD";
  const now = (chart: string) => (rc && ready ? periodValue(rc.days, chart, rc.from, rc.to) : null);
  const before = (chart: string) => (rc && ready ? periodValue(rc.days, chart, rc.prevFrom, rc.prevTo) : null);
  const spark = (chart: string) => (rc && ready ? rcSpark(rc.days, chart, rc.from, rc.to) : undefined);
  const split = rc && ready ? rcSplit(rc.days, "revenue", rc.from, rc.to, rc.projects.filter((p) => p.configured).map((p) => p.slug)) : [];
  const icon = sectionIcon("subscriptions", 16);
  const card = (label: string, chart: string, value: string | null, breakdown?: React.ReactNode) => (
    <KpiCard label={label} icon={icon} value={value} spark={spark(chart)} breakdown={breakdown} delta={ready ? rcDeltaBadge(now(chart), before(chart), t) : null} caption={ready ? undefined : reason} href={href} t={t} />
  );
  // Revenue shows which app it came from; the other cards keep their trend line.
  const byApp =
    split.length > 0 ? (
      <ul className="bos-split" aria-label={t("sections.rc.byApp")}>
        {split.map((app) => (
          <li key={app.slug} className="bos-split__row">
            <span className="bos-split__logo" aria-hidden>
              {hasProjectLogo(app.slug) ? <ProjectLogo project={app.slug} alt="" size={14} /> : app.slug.slice(0, 1).toUpperCase()}
            </span>
            <span className="bos-split__name">{t(`sections.rc.project.${app.slug}`)}</span>
            <span className="bos-split__share bos-num">{app.share}%</span>
            <span className="bos-split__amount bos-num">{rcMoney(app.value, currency, t)}</span>
            <span className="bos-split__bar" aria-hidden>
              <span style={{ width: `${app.share}%` }} />
            </span>
          </li>
        ))}
      </ul>
    ) : undefined;
  return (
    <div className="bos-kpis" data-brand="rc">
      {card(t("sections.rc.appRevenue"), "revenue", rcMoney(now("revenue"), currency, t), byApp)}
      {card(t("sections.rc.appProceeds"), "proceeds", rcMoney(now("proceeds"), currency, t))}
      {card(t("sections.rc.mrr"), "mrr", rcMoney(now("mrr"), currency, t))}
      {card(t("sections.rc.trials"), "trials", rcCount(now("trials")))}
    </div>
  );
}
