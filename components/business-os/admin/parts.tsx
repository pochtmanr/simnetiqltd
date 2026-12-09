import type { ReactNode } from "react";
import { Sparkline } from "@/components/business-os/ui/charts";
import { StatusPill, statusLabel } from "@/components/business-os/ui/primitives";
import type { BosTranslate } from "@/lib/business-os/t";
import { chartNumber, formatMonth, formatMoney, humanize, isNegative, reasonText } from "@/lib/business-os/workspace/format";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";
import type { MoneyMetric, ReportBucket } from "@/lib/business-os/workspace/present";

/** A money figure: grouped digits, currency symbol, red minus. Null reads "Unavailable". */
export function Amount({ amount, currency, className, t }: { amount: string | null; currency: string | null; className?: string; t?: BosTranslate }) {
  const text = formatMoney(amount, currency, t);
  if (amount === null) return <span className={["text-[var(--color-text-dim)]", className].filter(Boolean).join(" ")}>{text}</span>;
  return <span className={["bos-num", isNegative(amount) ? "bos-neg" : "", className].filter(Boolean).join(" ")}>{text}</span>;
}

/** Quality pill for any figure that is not a plain actual. The reason sits in the tooltip. */
export function QualityPill({ metric, compact, t }: { metric: MoneyMetric | null; compact?: boolean; t?: BosTranslate }) {
  if (!metric) return <StatusPill status="unavailable" compact={compact} t={t} />;
  if (metric.amount !== null && metric.quality === "actual" && (!metric.coverage || metric.coverage === "complete")) return null;
  const status = metric.amount === null ? "unavailable" : metric.quality === "actual" ? (metric.coverage ?? "partial") : metric.quality;
  const known = status === "unavailable" ? (t ? t("format.unavailable") : "Unavailable") : t ? statusLabel(status, t) : humanize(status);
  const why = metric.reason ? (t ? reasonText(metric.reason, t) : humanize(metric.reason)) : null;
  return <StatusPill status={status} compact={compact} t={t} title={why ? `${known} · ${why}` : undefined} />;
}

export function metricReason(metric: MoneyMetric | null, fallback?: string | null): string | null {
  if (metric?.amount === null || !metric) return humanize(metric?.reason ?? fallback ?? null) || null;
  return metric.reason ? humanize(metric.reason) : null;
}

/** A KPI's change line. With `change` it is a percentage, drawn as a compact chip beside the figure, and `hint` says against what. */
export type KpiDelta = { text: string; tone: "ok" | "bad" | "muted"; change?: number; hint?: string };

/** A percentage change as a chip: "4%" with an arrow, the comparison in the tooltip. */
export function percentDelta(change: number, hint: string, good: boolean): KpiDelta {
  const rounded = Math.round(change * 10) / 10;
  const digits = Math.abs(rounded) >= 10 || Number.isInteger(rounded) ? 0 : 1;
  return { change: rounded, text: `${Math.abs(rounded).toFixed(digits)}%`, hint, tone: rounded === 0 ? "muted" : good ? "ok" : "bad" };
}

export function KpiCard({
  label,
  icon,
  metric,
  href,
  spark,
  delta,
  caption,
  value,
  onClick,
  pressed,
  tone,
  breakdown,
  t,
}: {
  label: string;
  icon?: ReactNode;
  metric?: MoneyMetric | null;
  href?: string;
  /** Makes the card a toggle, for cards that filter the list below them. */
  onClick?: () => void;
  pressed?: boolean;
  spark?: (number | null)[];
  delta?: KpiDelta | null;
  caption?: ReactNode;
  /** Overrides the metric for non-money figures. */
  value?: string | null;
  /** Colours the figure when something needs a look. */
  tone?: "warn" | "bad";
  /** Shown under the figure in place of the sparkline, full width: what the figure is made of. */
  breakdown?: ReactNode;
  t?: BosTranslate;
}) {
  const shown = value !== undefined ? value : (metric?.amount ?? null);
  const text = value !== undefined ? (value ?? (t ? t("format.unavailable") : "Unavailable")) : formatMoney(metric?.amount ?? null, metric?.currency ?? null, t);
  const body = (
    <>
      <div className="bos-kpi__top">
        {icon ? <span className="bos-kpi__icon text-[var(--bos-link)]">{icon}</span> : null}
        <span className="bos-label">{label}</span>
        {metric !== undefined ? <QualityPill metric={metric ?? null} t={t} /> : null}
      </div>
      <div className="bos-kpi__value-row">
        <p className={`bos-kpi__value bos-num ${shown !== null && isNegative(shown) ? "bos-neg" : ""}`} data-unavailable={shown === null ? "" : undefined}>
          {text}
        </p>
        {delta?.change !== undefined ? (
          <span className="bos-trend bos-num" data-tone={delta.tone} title={delta.hint} aria-label={delta.hint}>
            <span aria-hidden>{delta.change > 0 ? "▲" : delta.change < 0 ? "▼" : "•"}</span>
            {delta.text}
          </span>
        ) : null}
      </div>
      <div className="bos-kpi__foot">
        <div className="min-w-0">
          {delta && delta.change === undefined ? (
            <p className="bos-delta" data-tone={delta.tone}>
              {delta.text}
            </p>
          ) : null}
          {caption ? <p className="bos-caption">{caption}</p> : null}
        </div>
        {spark && !breakdown ? <Sparkline values={spark} /> : null}
      </div>
      {breakdown}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className="bos-card bos-kpi bos-kpi--toggle" data-tone={tone} aria-pressed={pressed} onClick={onClick}>
        {body}
      </button>
    );
  }
  return href ? (
    <a href={href} className="bos-card bos-kpi" data-tone={tone}>
      {body}
    </a>
  ) : (
    <div className="bos-card bos-kpi" data-tone={tone}>
      {body}
    </div>
  );
}

/** Small figure card: label with icon, big value, optional bar, one line of context. */
export function StatTile({ icon, label, value, caption, tone, bar }: { icon: ReactNode; label: string; value: string; caption: string; tone?: "warn" | "bad"; bar?: number }) {
  return (
    <div className="bos-card bos-srv-tile" data-tone={tone}>
      <span className="bos-srv-tile__label">
        {icon}
        {label}
      </span>
      <span className="bos-srv-tile__value bos-num">{value}</span>
      {bar !== undefined ? (
        <span className="bos-srv-tile__bar" aria-hidden>
          <span style={{ width: `${Math.max(0, Math.min(100, bar))}%` }} />
        </span>
      ) : null}
      <span className="bos-caption">{caption}</span>
    </div>
  );
}

/* ---------- Trend ---------- */

export type TrendPoint = { label: string; from: string | null; partial: boolean; metrics: Record<string, MoneyMetric | null> | null };

/**
 * Monthly points in one currency: GBP when every bucket was converted, else the
 * requested or only native currency. Mixed currencies return no currency and
 * the chart explains why instead of adding them up.
 */
export function trendPoints(data: WorkspaceData, preferred: string | null, t?: BosTranslate): { currency: string | null; points: TrendPoint[]; reason: string | null } {
  const buckets: ReportBucket[] = data.trend?.report?.buckets ?? [];
  if (buckets.length === 0) return { currency: null, points: [], reason: data.trend?.error ? humanize(data.trend.error) : null };
  const natives = new Set(buckets.flatMap((bucket) => bucket.native.map((block) => block.currency)));
  const allGbp = buckets.every((bucket) => bucket.gbp.metrics);
  const currency = preferred && natives.has(preferred) ? preferred : allGbp ? "GBP" : natives.size === 1 ? [...natives][0] : null;
  if (!currency) return { currency: null, points: [], reason: t ? t("format.trend.multiCurrency") : "Several currencies without a GBP conversion. Pick a currency in Filters." };
  const points = buckets.map((bucket) => {
    const native = bucket.native.find((block) => block.currency === currency);
    const metrics = preferred === currency && native ? native.metrics : allGbp ? bucket.gbp.metrics : (native?.metrics ?? null);
    return { label: formatMonth(bucket.from), from: bucket.from, partial: bucket.partial, metrics };
  });
  return { currency, points, reason: null };
}

export function series(points: TrendPoint[], metric: string): (number | null)[] {
  return points.map((point) => chartNumber(point.metrics?.[metric]?.amount));
}

/**
 * Change against the previous month. Hidden when the latest month is still in
 * progress, so a part-month is never compared with a whole one. Costs going up read as bad.
 */
export function deltaOf(points: TrendPoint[], metric: string, t: BosTranslate, costLike = false): KpiDelta | null {
  if (points.length < 2 || points[points.length - 1]?.partial) return null;
  const values = series(points, metric);
  const current = values[values.length - 1];
  const previous = values[values.length - 2];
  if (current === null || current === undefined || previous === null || previous === undefined || previous === 0) return null;
  const change = (current - previous) / Math.abs(previous);
  if (!Number.isFinite(change)) return null;
  const up = change >= 0;
  const signed = `${up ? "+" : "−"}${Math.abs(change * 100).toFixed(1)}%`;
  const label = points[points.length - 2]?.label;
  return percentDelta(change * 100, label ? t("format.vsPeriod", { change: signed, label }) : t("sections.rc.vsPrevious", { change: signed }), costLike ? !up : up);
}
