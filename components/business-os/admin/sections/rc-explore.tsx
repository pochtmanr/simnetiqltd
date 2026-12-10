"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { KpiCard, type KpiDelta } from "@/components/business-os/admin/parts";
import { useBosLocale, useBosT } from "@/components/business-os/i18n-provider";
import { CompareChart, SeriesChart, type ChartSeries } from "@/components/business-os/ui/charts";
import { CheckIcon, CopyIcon, DownloadIcon, ExpandIcon, ImageIcon, MoreIcon, SortDownIcon, SortIcon, SortUpIcon } from "@/components/business-os/ui/icons";
import { Popover, Sheet, useIsMobile, useSheetClose, useToast } from "@/components/business-os/ui/overlay";
import { Button, Card, CardHead } from "@/components/business-os/ui/primitives";
import { chartPng, type ChartPngLegend } from "@/lib/business-os/chart-png";
import { copyText } from "@/lib/business-os/copy-text";
import { downloadBlob, toCsv, toTsv } from "@/lib/business-os/download";
import { changeOf, chartRows, figureMatrix, formatFigure, percentText, prevKey, sortRows, TOTAL, type RcMatrix, type RcRow, type RcTrend, type RcTrendView } from "@/lib/business-os/rc/explore";
import type { BosTranslate } from "@/lib/business-os/t";
import { compactMoney } from "@/lib/business-os/workspace/format";

const KEY = "sections.rc.explore";
const seriesColor = (index: number) => `var(--bos-series-${(index % 6) + 1})`;
/** The earlier total is drawn in a colour no app or figure uses. */
const TOTAL_COLOR = 2;

const ExploreContext = createContext<{ trends: Record<string, RcTrend>; open: (id: string) => void }>({ trends: {}, open: () => {} });

/** Holds the tab's trends and the one popup every chart card and KPI card opens. */
export function RcExploreProvider({ trends, className, children }: { trends: Record<string, RcTrend>; className?: string; children: ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const value = useMemo(() => ({ trends, open: setOpenId }), [trends]);
  const trend = openId ? (trends[openId] ?? null) : null;
  return (
    <ExploreContext.Provider value={value}>
      <div className={className}>
        {children}
        <Sheet open={trend !== null} onClose={() => setOpenId(null)} title={trend?.title ?? ""} kind="dialog" size="wide">
          {trend ? <Explore key={trend.id} trend={trend} /> : null}
        </Sheet>
      </div>
    </ExploreContext.Provider>
  );
}

/* ---------- Shared pieces ---------- */

function valueFormat(trend: RcTrend, t: BosTranslate, share = false) {
  return (value: number, compact: boolean) => {
    if (share) return `${Math.round(value)}%`;
    if (trend.unit === "percent") return percentText(value);
    if (trend.unit === "money" && compact) return compactMoney(value, trend.currency);
    if (trend.unit === "count" && compact && Math.abs(value) >= 10_000) return `${(value / 1000).toFixed(0)}k`;
    return formatFigure(value, trend.unit, trend.currency, t);
  };
}

/** The figures as raw numbers, tidied of float noise, for CSV and the clipboard. */
function exportMatrix(trend: RcTrend, view: RcTrendView, t: BosTranslate): RcMatrix {
  const matrix = figureMatrix(trend, view, true, matrixText(t));
  return matrix.map((row) => row.map((cell) => (typeof cell === "number" ? Math.round(cell * 10_000) / 10_000 : cell)));
}

const matrixText = (t: BosTranslate) => ({ period: t(`${KEY}.colPeriod`), total: t("sections.rc.colTotal"), previous: (name: string) => t(`${KEY}.previousOf`, { name }), change: t(`${KEY}.change`) });

const fileName = (trend: RcTrend, view: RcTrendView, extension: string) => `revenuecat-${trend.id}${view.file ? `-${view.file}` : ""}.${extension}`;

function saveCsv(trend: RcTrend, view: RcTrendView, t: BosTranslate) {
  downloadBlob(new Blob([toCsv(exportMatrix(trend, view, t))], { type: "text/csv;charset=utf-8" }), fileName(trend, view, "csv"));
}

async function savePng(root: RefObject<HTMLDivElement | null>, trend: RcTrend, view: RcTrendView, legend: ChartPngLegend[]): Promise<boolean> {
  if (!root.current) return false;
  try {
    downloadBlob(await chartPng(root.current, { title: trend.title, subtitle: view.caption, legend }), fileName(trend, view, "png"));
    return true;
  } catch {
    return false;
  }
}

function ChangeChip({ percent, tone }: { percent: number; tone: "ok" | "bad" | "muted" }) {
  const digits = Math.abs(percent) >= 10 || Number.isInteger(percent) ? 0 : 1;
  return (
    <span className="bos-trend bos-num" data-tone={tone}>
      <span aria-hidden>{percent > 0 ? "▲" : percent < 0 ? "▼" : "•"}</span>
      {Math.abs(percent).toFixed(digits)}%
    </span>
  );
}

/* ---------- The popup ---------- */

type Kind = "bar" | "line" | "area";
type Layout = "stacked" | "grouped" | "share";

function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div className="bos-seg" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" className="bos-seg__item" aria-pressed={option.id === value} onClick={() => onChange(option.id)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** A footer action that says, on the button itself, whether it worked: toasts sit under an open dialog. */
function ActionButton({ icon, label, done, failed, run }: { icon: ReactNode; label: string; done?: string; failed: string; run: () => boolean | Promise<boolean> }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  return (
    <Button size="sm" className="gap-1.5" data-state={state} onClick={async () => setState((await run()) ? "done" : "failed")}>
      {state === "done" ? <CheckIcon size={16} /> : icon}
      <span aria-live="polite">{state === "failed" ? failed : state === "done" && done ? done : label}</span>
    </Button>
  );
}

function Explore({ trend }: { trend: RcTrend }) {
  const t = useBosT();
  const phone = useIsMobile();
  const chart = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<"period" | "months">(trend.period ? "period" : "months");
  const [compare, setCompare] = useState(true);
  const [kind, setKind] = useState<Kind>(trend.additive && !trend.stock ? "bar" : "line");
  const [layout, setLayout] = useState<Layout>("stacked");
  const view = (range === "period" ? trend.period : trend.months) ?? trend.period ?? trend.months;
  if (!view) return null;

  const canLayout = trend.additive && trend.series.length > 1;
  const mode: Layout = canLayout ? layout : "grouped";
  const share = mode === "share";
  const stacked = mode !== "grouped" && kind !== "line";
  const keys = trend.series.map((item) => item.key);
  // Stacked bars cannot be matched app by app, so the earlier period is one line for the whole.
  const earlier = !compare || share ? [] : stacked && trend.hasTotal ? [TOTAL] : keys;
  const overlay: ChartSeries[] = earlier.map((key) => {
    const series = trend.series.find((item) => item.key === key);
    return series ? { key: prevKey(key), label: t(`${KEY}.previousOf`, { name: series.label }), color: series.color } : { key: prevKey(key), label: t(`${KEY}.previousTotal`), color: TOTAL_COLOR };
  });
  const format = valueFormat(trend, t, share);
  const text = (value: number | null) => formatFigure(value, trend.unit, trend.currency, t);
  const summary = [...trend.series.map((item) => ({ ...item, swatch: true })), ...(trend.hasTotal ? [{ key: TOTAL, label: t("sections.rc.colTotal"), color: 0, swatch: false }] : [])];
  const matrix = figureMatrix(trend, view, compare, matrixText(t));
  const cell = (value: string | number | null, column: number, width: number) => {
    if (typeof value !== "number") return value ?? "—";
    if (compare && column === width - 1) return `${value > 0 ? "+" : ""}${percentText(value)}`;
    return text(value);
  };
  const legend: ChartPngLegend[] = [...trend.series.map((item) => ({ label: item.label, color: seriesColor(item.color) })), ...overlay.map((item) => ({ label: item.label, color: seriesColor(item.color ?? 0), dashed: true }))];

  return (
    <div className="bos-rcx">
      <div>
        <p className="bos-caption">{view.caption}</p>
        {view.note ? <p className="bos-caption">{view.note}</p> : null}
      </div>

      <div className="bos-rcx__summary">
        {summary.map((item) => {
          const figure = view.figures[item.key] ?? { now: null, before: null };
          const change = changeOf(figure, trend.goodWhenUp);
          return (
            <div key={item.key} className="bos-rcx__stat">
              <span className="bos-label inline-flex items-center gap-1.5">
                {item.swatch ? <span className="bos-swatch" style={{ background: seriesColor(item.color) }} /> : null}
                {item.label}
              </span>
              <span className="bos-rcx__now">
                <span className="bos-num">{text(figure.now)}</span>
                {change ? <ChangeChip {...change} /> : null}
              </span>
              <span className="bos-caption bos-num">
                {t(`${KEY}.before`)}: {text(figure.before)}
              </span>
            </div>
          );
        })}
      </div>

      <div className="bos-rcx__controls">
        {trend.period && trend.months ? (
          <Seg
            label={t(`${KEY}.range`)}
            value={range}
            onChange={setRange}
            options={[
              { id: "period", label: t(`${KEY}.rangePeriod`) },
              { id: "months", label: t(`${KEY}.rangeMonths`) },
            ]}
          />
        ) : null}
        <div className="bos-seg">
          <button type="button" className="bos-seg__item" aria-pressed={compare} onClick={() => setCompare((on) => !on)}>
            {t(`${KEY}.compare`)}
          </button>
        </div>
        <Seg
          label={t(`${KEY}.type`)}
          value={kind}
          onChange={setKind}
          options={[
            { id: "bar", label: t(`${KEY}.bar`) },
            { id: "line", label: t(`${KEY}.line`) },
            { id: "area", label: t(`${KEY}.area`) },
          ]}
        />
        {canLayout ? (
          <Seg
            label={t(`${KEY}.layout`)}
            value={layout}
            onChange={setLayout}
            options={[
              { id: "stacked", label: t(`${KEY}.stacked`) },
              { id: "grouped", label: t(`${KEY}.grouped`) },
              { id: "share", label: t(`${KEY}.share`) },
            ]}
          />
        ) : null}
      </div>

      <div ref={chart}>
        <div className="bos-legend mb-2">
          {trend.series.map((item) => (
            <span key={item.key}>
              <span className="bos-swatch" style={{ background: seriesColor(item.color) }} />
              {item.label}
            </span>
          ))}
          {overlay.map((item) => (
            <span key={item.key}>
              <span className="bos-rcx__dash" style={{ color: seriesColor(item.color ?? 0) }} />
              {item.label}
            </span>
          ))}
        </div>
        <CompareChart
          data={chartRows(view, keys, { share, overlay: earlier })}
          series={trend.series}
          overlay={overlay}
          kind={kind}
          stacked={stacked}
          height={phone ? 240 : 340}
          format={format}
          yDomain={share ? [0, 100] : undefined}
          empty={t("sections.rc.noData")}
          unavailable={t("format.unavailable")}
        />
      </div>

      <div className="bos-rcx__figures">
        <div className="bos-rcx__figures-head">
          <h3 className="bos-h3">{t(`${KEY}.figures`)}</h3>
          <div className="bos-rcx__actions">
            <ActionButton icon={<ImageIcon size={16} />} label={t(`${KEY}.downloadPng`)} failed={t(`${KEY}.pngFailed`)} run={() => savePng(chart, trend, view, legend)} />
            <ActionButton
              icon={<DownloadIcon size={16} />}
              label={t(`${KEY}.exportCsv`)}
              failed={t(`${KEY}.exportCsv`)}
              run={() => {
                saveCsv(trend, view, t);
                return true;
              }}
            />
            <ActionButton icon={<CopyIcon size={16} />} label={t(`${KEY}.copyData`)} done={t("common.copied")} failed={t(`${KEY}.copyFailed`)} run={() => copyText(toTsv(exportMatrix(trend, view, t)))} />
          </div>
        </div>
        <div className="bos-table-wrap bos-rcx__table">
          <table className="bos-table" aria-label={t(`${KEY}.figures`)}>
            <thead>
              <tr>
                {matrix[0].map((head, i) => (
                  <th key={i} data-align={i > 0 ? "end" : undefined}>
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.slice(1, -1).map((row, r) => (
                <tr key={r}>
                  {row.map((value, i) => (
                    <td key={i} data-align={i > 0 ? "end" : undefined} className={i > 0 ? "bos-num" : "font-medium"}>
                      {cell(value, i, row.length)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                {matrix[matrix.length - 1].map((value, i, row) => (
                  <td key={i} data-align={i > 0 ? "end" : undefined} className={i > 0 ? "bos-num" : undefined}>
                    {cell(value, i, row.length)}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ---------- Chart card ---------- */

function ChartMenu({ onPng, onCsv, onCopy }: { onPng: () => void; onCsv: () => void; onCopy: () => void }) {
  const t = useBosT();
  const close = useSheetClose();
  const item = (icon: ReactNode, label: string, run: () => void) => (
    <button
      type="button"
      role="menuitem"
      className="bos-menu-item"
      onClick={() => {
        close();
        run();
      }}
    >
      {icon}
      {label}
    </button>
  );
  return (
    <div role="menu" className="flex flex-col">
      {item(<ImageIcon size={16} />, t(`${KEY}.downloadPng`), onPng)}
      {item(<DownloadIcon size={16} />, t(`${KEY}.exportCsv`), onCsv)}
      {item(<CopyIcon size={16} />, t(`${KEY}.copyData`), onCopy)}
    </div>
  );
}

/** A trend on the page: a legend that hides apps and shows their totals, with expand and export in the head. */
export function RcChartCard({ trend: id, title, meta, kind, stacked, empty }: { trend: string; /** The card's own heading when it differs from the figure's name. */ title?: string; meta?: string; kind: "bar" | "line" | "area"; stacked?: boolean; empty: string }) {
  const t = useBosT();
  const toast = useToast();
  const { trends, open } = useContext(ExploreContext);
  const chart = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const trend = trends[id];
  const view = trend?.period;
  if (!trend || !view) return null;

  const shown = trend.series.filter((item) => !hidden.includes(item.key));
  // The last visible series stays: an empty chart tells nothing.
  const toggle = (key: string) => setHidden((list) => (list.includes(key) ? list.filter((k) => k !== key) : shown.length > 1 ? [...list, key] : list));
  const legend = shown.map((item) => ({ label: item.label, color: seriesColor(item.color) }));

  return (
    <Card>
      <CardHead
        title={title ?? trend.title}
        meta={meta}
        actions={
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" iconOnly aria-label={t(`${KEY}.expand`)} title={t(`${KEY}.expand`)} aria-haspopup="dialog" onClick={() => open(id)}>
              <ExpandIcon size={16} />
            </Button>
            <Popover label={<MoreIcon size={16} />} title={title ?? trend.title} ariaLabel={t(`${KEY}.menu`)} variant="ghost" size="sm" iconOnly align="end">
              <ChartMenu
                onPng={async () => {
                  if (!(await savePng(chart, trend, view, legend))) toast(t(`${KEY}.pngFailed`), "bad");
                }}
                onCsv={() => saveCsv(trend, view, t)}
                onCopy={async () => {
                  const ok = await copyText(toTsv(exportMatrix(trend, view, t)));
                  toast(t(ok ? `${KEY}.dataCopied` : `${KEY}.copyFailed`), ok ? "ok" : "bad");
                }}
              />
            </Popover>
          </div>
        }
      />
      <div className="p-3 md:p-5" ref={chart}>
        {trend.series.length > 1 ? (
          <div className="bos-legend mb-2">
            {trend.series.map((item) => {
              const on = !hidden.includes(item.key);
              return (
                <button key={item.key} type="button" className="bos-legend__item" aria-pressed={on} title={t(on ? `${KEY}.hideSeries` : `${KEY}.showSeries`, { name: item.label })} onClick={() => toggle(item.key)}>
                  <span className="bos-swatch" style={{ background: seriesColor(item.color) }} />
                  {item.label}
                  <span className="bos-num bos-legend__total">{formatFigure(view.figures[item.key]?.now ?? null, trend.unit, trend.currency, t)}</span>
                </button>
              );
            })}
          </div>
        ) : null}
        <SeriesChart kind={kind} stacked={stacked} unit={trend.unit === "count" ? "count" : "money"} currency={trend.currency} data={chartRows(view, shown.map((item) => item.key))} series={shown} legend={false} empty={empty} />
      </div>
    </Card>
  );
}

/* ---------- KPI card ---------- */

/** A KPI card that opens its figure's trend. */
export function RcKpi({ trend, label, value, spark, delta, caption }: { trend: string; label: string; value: string | null; spark?: (number | null)[]; delta?: KpiDelta | null; caption?: string }) {
  const t = useBosT();
  const { trends, open } = useContext(ExploreContext);
  return <KpiCard label={label} value={value} spark={spark} delta={delta} caption={caption} t={t} onClick={trends[trend] ? () => open(trend) : undefined} />;
}

/* ---------- Tables ---------- */

export type RcColumn = { id: string; header: string; align?: "end"; /** Draws the cell's 0–1 value as a bar beside the text. */ bar?: boolean };

/** A breakdown table whose headers sort it. Text comes formatted from the server; sorting uses the raw values. */
export function RcTable({ label, columns, rows }: { label: string; columns: RcColumn[]; rows: RcRow[] }) {
  const locale = useBosLocale();
  const [sort, setSort] = useState<{ column: string; direction: "asc" | "desc" } | null>(null);
  const sorted = sortRows(rows, sort?.column ?? null, sort?.direction ?? "desc", locale);
  // Numbers open biggest first, names A to Z; a third press returns to the original order.
  const press = (column: string) => {
    const first = rows.some((row) => typeof row.cells[column]?.value === "number") ? "desc" : "asc";
    setSort((now) => (now?.column !== column ? { column, direction: first } : now.direction === first ? { column, direction: first === "desc" ? "asc" : "desc" } : null));
  };
  return (
    <div className="bos-table-wrap">
      <table className="bos-table" aria-label={label}>
        <thead>
          <tr>
            {columns.map((column) => {
              const direction = sort?.column === column.id ? sort.direction : null;
              return (
                <th key={column.id} data-align={column.align} aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : undefined}>
                  <button type="button" className="bos-sort" onClick={() => press(column.id)}>
                    {column.header}
                    {direction === "asc" ? <SortUpIcon size={14} /> : direction === "desc" ? <SortDownIcon size={14} /> : <SortIcon size={14} className="opacity-40" />}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={row.key}>
              {columns.map((column, i) => {
                const cell = row.cells[column.id];
                const end = column.align === "end";
                return (
                  <td key={column.id} data-align={column.align} title={i === 0 ? row.title : undefined} className={end ? `bos-num${row.pinned ? " bos-caption" : ""}` : row.pinned ? "bos-caption pl-6" : i === 0 ? "font-medium" : undefined}>
                    {column.bar && typeof cell?.value === "number" ? (
                      <span className="bos-sharecell">
                        {cell.text ?? "—"}
                        <span className="bos-bar-track" aria-hidden>
                          <span className="bos-bar-fill" style={{ width: `${Math.max(0, Math.min(1, cell.value)) * 100}%` }} />
                        </span>
                      </span>
                    ) : (
                      (cell?.text ?? "—")
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Saves a table's raw figures, in the order the server gave them. */
export function RcCsvLink({ rows, file, label }: { rows: RcMatrix; file: string; label: string }) {
  return (
    <button type="button" className="bos-caption bos-link" aria-label={label} title={label} onClick={() => downloadBlob(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }), file)}>
      CSV
    </button>
  );
}
