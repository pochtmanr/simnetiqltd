"use client";

import type { ReactNode } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { compactMoney, groupDigits } from "@/lib/business-os/workspace/format";

export type ChartRow = { label: string } & Record<string, number | string | null>;
export type ChartSeries = { key: string; label: string; color?: number };
/** A dashed horizontal line, e.g. the threshold that opens an alert. */
export type ChartLimit = { value: number; label: string; tone: "bad" | "warn" | "muted" };

const LIMIT_COLOR: Record<ChartLimit["tone"], string> = { bad: "var(--bos-bad)", warn: "var(--bos-warn)", muted: "var(--color-text-dim)" };

const color = (index: number) => `var(--bos-series-${(index % 6) + 1})`;

function valueText(value: number, unit: "money" | "count", currency: string | null, compact: boolean): string {
  if (unit === "money") {
    if (compact) return compactMoney(value, currency);
    return `${groupDigits(value.toFixed(2))}${currency ? ` ${currency}` : ""}`;
  }
  return compact && Math.abs(value) >= 10_000 ? `${(value / 1000).toFixed(0)}k` : groupDigits(String(Math.round(value)));
}

/**
 * Line, area, or bar chart over labelled rows. Missing values stay gaps — a null
 * is never drawn as zero. A visually hidden table carries the same figures.
 */
export function SeriesChart({
  data,
  series,
  kind = "area",
  unit = "money",
  currency = null,
  height = 240,
  empty = "No data for this period",
  stacked = false,
  format,
  yDomain,
  limits,
  legend = true,
}: {
  data: ChartRow[];
  series: ChartSeries[];
  kind?: "area" | "line" | "bar";
  unit?: "money" | "count";
  currency?: string | null;
  height?: number;
  empty?: ReactNode;
  stacked?: boolean;
  /** Overrides how values are written; `compact` is true for axis ticks (e.g. "42%"). */
  format?: (value: number, compact: boolean) => string;
  /** Fixed value axis, e.g. [0, 100] for percentages. */
  yDomain?: [number, number];
  limits?: ChartLimit[];
  /** Hide the built-in legend when the caller shows its own. */
  legend?: boolean;
}) {
  const text = (value: number, compact: boolean) => (format ? format(value, compact) : valueText(value, unit, currency, compact));
  const hasValue = data.some((row) => series.some((item) => typeof row[item.key] === "number"));
  if (!hasValue) {
    return (
      <div className="bos-chart" style={{ height }}>
        <div className="bos-chart__empty">{empty}</div>
      </div>
    );
  }
  const common = {
    data,
    responsive: true,
    style: { width: "100%", height },
    margin: { top: 8, right: 8, bottom: 0, left: 0 },
    accessibilityLayer: false,
  } as const;
  const axes = (
    <>
      <CartesianGrid vertical={false} strokeDasharray="0" />
      <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={16} tickMargin={8} />
      <YAxis
        width={56}
        tickLine={false}
        axisLine={false}
        tickCount={5}
        domain={yDomain}
        allowDataOverflow={Boolean(yDomain)}
        tickFormatter={(value: number) => text(value, true)}
      />
      {limits?.map((limit) => (
        <ReferenceLine
          key={limit.label}
          y={limit.value}
          stroke={LIMIT_COLOR[limit.tone]}
          strokeDasharray="4 4"
          strokeOpacity={0.8}
          ifOverflow="extendDomain"
          label={{ value: limit.label, position: "insideTopRight", fill: LIMIT_COLOR[limit.tone], fontSize: 11 }}
        />
      ))}
      <Tooltip
        cursor={kind === "bar" ? { fill: "var(--bos-hover)" } : undefined}
        content={({ active, payload, label }) =>
          active && payload?.length ? (
            <div className="bos-tooltip">
              <p className="bos-caption mb-1">{label}</p>
              {payload.map((entry) => (
                <p key={String(entry.dataKey)} className="bos-tooltip__row">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="bos-swatch" style={{ background: entry.color }} />
                    {entry.name}
                  </span>
                  <span className="bos-num font-medium">
                    {typeof entry.value === "number" ? text(entry.value, false) : "Unavailable"}
                  </span>
                </p>
              ))}
            </div>
          ) : null
        }
      />
    </>
  );

  let chart: ReactNode;
  if (kind === "bar") {
    chart = (
      <BarChart {...common} barCategoryGap="24%">
        {axes}
        {series.map((item, index) => (
          <Bar key={item.key} dataKey={item.key} name={item.label} fill={color(item.color ?? index)} radius={stacked ? 0 : [4, 4, 0, 0]} stackId={stacked ? "a" : undefined} maxBarSize={36} isAnimationActive={false} />
        ))}
      </BarChart>
    );
  } else if (kind === "line") {
    chart = (
      <LineChart {...common}>
        {axes}
        {series.map((item, index) => (
          <Line key={item.key} dataKey={item.key} name={item.label} stroke={color(item.color ?? index)} strokeWidth={2} dot={false} activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={false} type="monotone" />
        ))}
      </LineChart>
    );
  } else {
    chart = (
      <AreaChart {...common}>
        <defs>
          {series.map((item, index) => (
            <linearGradient key={item.key} id={`bos-fill-${item.key}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={color(item.color ?? index)} stopOpacity={0.24} />
              <stop offset="100%" stopColor={color(item.color ?? index)} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        {axes}
        {series.map((item, index) => (
          <Area key={item.key} dataKey={item.key} name={item.label} stroke={color(item.color ?? index)} strokeWidth={2} fill={`url(#bos-fill-${item.key})`} connectNulls={false} isAnimationActive={false} type="monotone" />
        ))}
      </AreaChart>
    );
  }

  return (
    <div className="bos-chart">
      {legend && series.length > 1 ? (
        <div className="bos-legend mb-2">
          {series.map((item, index) => (
            <span key={item.key}>
              <span className="bos-swatch" style={{ background: color(item.color ?? index) }} />
              {item.label}
            </span>
          ))}
        </div>
      ) : null}
      <div aria-hidden>{chart}</div>
      <div className="sr-only">
        <table>
          <thead>
            <tr>
              <th>Period</th>
              {series.map((item) => (
                <th key={item.key}>{item.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((row) => (
              <tr key={row.label}>
                <td>{row.label}</td>
                {series.map((item) => (
                  <td key={item.key}>{typeof row[item.key] === "number" ? text(row[item.key] as number, false) : "Unavailable"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * A trend with an earlier period drawn over it: the series as bars, lines or areas,
 * and `overlay` as dashed lines in the same colours. Each row may carry `prevLabel`,
 * the earlier bucket its overlay values belong to. The caller shows the figures as a table.
 */
export function CompareChart({
  data,
  series,
  overlay = [],
  kind,
  stacked = false,
  height = 340,
  format,
  yDomain,
  empty,
  unavailable,
}: {
  data: ChartRow[];
  series: ChartSeries[];
  overlay?: ChartSeries[];
  kind: "area" | "line" | "bar";
  stacked?: boolean;
  height?: number;
  format: (value: number, compact: boolean) => string;
  yDomain?: [number, number];
  empty: ReactNode;
  unavailable: string;
}) {
  const hasValue = data.some((row) => series.some((item) => typeof row[item.key] === "number"));
  if (!hasValue) {
    return (
      <div className="bos-chart" style={{ height }}>
        <div className="bos-chart__empty">{empty}</div>
      </div>
    );
  }
  const earlier = new Set(overlay.map((item) => item.key));
  return (
    <div className="bos-chart" aria-hidden>
      <ComposedChart data={data} responsive style={{ width: "100%", height }} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} accessibilityLayer={false} barCategoryGap="24%">
        <defs>
          {kind === "area"
            ? series.map((item, index) => (
                <linearGradient key={item.key} id={`bos-cmp-fill-${item.key}`} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={color(item.color ?? index)} stopOpacity={0.24} />
                  <stop offset="100%" stopColor={color(item.color ?? index)} stopOpacity={0} />
                </linearGradient>
              ))
            : null}
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="0" />
        <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={16} tickMargin={8} />
        <YAxis width={56} tickLine={false} axisLine={false} tickCount={5} domain={yDomain} allowDataOverflow={Boolean(yDomain)} tickFormatter={(value: number) => format(value, true)} />
        <Tooltip
          content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null;
            const prevLabel = (payload[0]?.payload as ChartRow | undefined)?.prevLabel;
            const row = (entry: (typeof payload)[number]) => (
              <p key={String(entry.dataKey)} className="bos-tooltip__row">
                <span className="inline-flex items-center gap-1.5">
                  <span className="bos-swatch" style={{ background: entry.color, opacity: earlier.has(String(entry.dataKey)) ? 0.55 : 1 }} />
                  {entry.name}
                </span>
                <span className="bos-num font-medium">{typeof entry.value === "number" ? format(entry.value, false) : unavailable}</span>
              </p>
            );
            const now = payload.filter((entry) => !earlier.has(String(entry.dataKey)));
            const before = payload.filter((entry) => earlier.has(String(entry.dataKey)));
            return (
              <div className="bos-tooltip">
                <p className="bos-caption mb-1">{label}</p>
                {now.map(row)}
                {before.length && typeof prevLabel === "string" ? <p className="bos-caption mt-1.5 mb-1">{prevLabel}</p> : null}
                {before.map(row)}
              </div>
            );
          }}
        />
        {series.map((item, index) =>
          kind === "bar" ? (
            <Bar key={item.key} dataKey={item.key} name={item.label} fill={color(item.color ?? index)} radius={stacked ? 0 : [4, 4, 0, 0]} stackId={stacked ? "a" : undefined} maxBarSize={36} isAnimationActive={false} />
          ) : kind === "area" ? (
            <Area key={item.key} dataKey={item.key} name={item.label} stroke={color(item.color ?? index)} strokeWidth={2} fill={`url(#bos-cmp-fill-${item.key})`} stackId={stacked ? "a" : undefined} connectNulls={false} isAnimationActive={false} type="monotone" />
          ) : (
            <Line key={item.key} dataKey={item.key} name={item.label} stroke={color(item.color ?? index)} strokeWidth={2} dot={false} activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={false} type="monotone" />
          ),
        )}
        {overlay.map((item, index) => (
          <Line key={item.key} dataKey={item.key} name={item.label} stroke={color(item.color ?? index)} strokeWidth={1.75} strokeDasharray="5 4" strokeOpacity={0.65} dot={false} activeDot={{ r: 3 }} connectNulls={false} isAnimationActive={false} type="monotone" />
        ))}
      </ComposedChart>
    </div>
  );
}

/** Hand-drawn sparkline: no axes, gaps for missing points, last point marked. */
export function Sparkline({ values, className }: { values: (number | null)[]; className?: string }) {
  const points = values.map((value, index) => ({ value, index }));
  const known = points.filter((point): point is { value: number; index: number } => point.value !== null);
  if (known.length < 2) return null;
  const min = Math.min(...known.map((point) => point.value));
  const max = Math.max(...known.map((point) => point.value));
  const span = max - min || 1;
  const width = 96;
  const height = 32;
  const x = (index: number) => (values.length === 1 ? width : (index / (values.length - 1)) * (width - 4) + 2);
  const y = (value: number) => height - 3 - ((value - min) / span) * (height - 6);
  let path = "";
  let pen = false;
  for (const point of points) {
    if (point.value === null) {
      pen = false;
      continue;
    }
    path += `${pen ? "L" : "M"}${x(point.index).toFixed(1)},${y(point.value).toFixed(1)}`;
    pen = true;
  }
  const last = known[known.length - 1];
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className={className ?? "bos-kpi__spark"} aria-hidden>
      <path d={path} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
      {last ? <circle cx={x(last.index)} cy={y(last.value)} r={2.5} fill="currentColor" /> : null}
    </svg>
  );
}
