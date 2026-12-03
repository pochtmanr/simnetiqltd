"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useBosLocale, useBosT } from "@/components/business-os/i18n-provider";
import { businessPost, explainFinanceError } from "@/components/business-os/business-post";
import { KpiCard } from "@/components/business-os/admin/parts";
import { SeriesChart, Sparkline, type ChartRow } from "@/components/business-os/ui/charts";
import {
  AlertIcon,
  CashIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  CloseIcon,
  CloudIcon,
  CopyIcon,
  CpuIcon,
  ExternalIcon,
  MemoryIcon,
  MoreIcon,
  ServerIcon,
  StatementIcon,
  TagIcon,
  TriangleIcon,
  XCircleIcon,
} from "@/components/business-os/ui/icons";
import { Popover, Sheet, useIsMobile, useSheetClose, useToast } from "@/components/business-os/ui/overlay";
import { Button, ButtonLink, Card, CardHead, Checkbox, Chip, EmptyState, Input, KeyValues, Meter, Notice, StatusPill, type ChipTone, type Tone } from "@/components/business-os/ui/primitives";
import { copyText } from "@/lib/business-os/copy-text";
import { isRoleTag, ROLE_TAGS, serverGroup, shortSize, sizeSpec, type RoleTag, type SizeSpec } from "@/lib/business-os/servers/inventory";
import type { IncidentRow, ServerRow, ServersData, ServerSeries } from "@/lib/business-os/servers/load";
import { LIMITS } from "@/lib/business-os/servers/rules";
import type { BosTranslate } from "@/lib/business-os/t";
import { formatDateTime, formatMoney, relativeTime } from "@/lib/business-os/workspace/format";

type Status = ServerRow["status"];
type Group = RoleTag | "other";

const STATUS_TONE: Record<Status, Tone> = { live: "ok", warning: "warn", down: "bad", off: "muted", missing: "stale", unknown: "muted" };
/** Problems first inside a group, servers that are meant to be off last. */
const STATUS_ORDER: Status[] = ["down", "warning", "unknown", "missing", "live", "off"];
const ROLE_TONE: Record<RoleTag, ChipTone> = { VPN: 2, Infra: 1, Client: 5, Test: 4 };
const GROUPS: Group[] = [...ROLE_TAGS, "other"];
/** Amber before the alert threshold, red at it (the red line is the same one that opens an incident). */
const CPU_WARN = 75;
const RAM_WARN = 80;

function regionName(server: ServerRow, t: BosTranslate): string {
  if (!server.location) return "";
  const path = `sections.servers.regions.${server.location}`;
  const name = t(path);
  return name === path ? server.location : name;
}

function powerText(state: string, t: BosTranslate): string {
  const path = `sections.servers.powerStates.${state}`;
  const text = t(path);
  return text === path ? state : text;
}

/** Link to the VM in the Azure portal; null for nodes outside Azure. */
export function portalUrl(server: Pick<ServerRow, "portalPath">): string | null {
  return server.portalPath ? `https://portal.azure.com/#@/resource${server.portalPath}` : null;
}

export function incidentText(incident: Pick<IncidentRow, "kind" | "params">, t: BosTranslate): string {
  const p = incident.params;
  switch (incident.kind) {
    case "down":
      return p.reason === "power" ? t("sections.servers.incident.downPower", { power: String(p.power ?? "") }) : t("sections.servers.incident.downProbe");
    case "flood":
      return t(p.metric === "flows" ? "sections.servers.incident.floodFlows" : "sections.servers.incident.floodTraffic", { n: String(p.factor ?? "") });
    case "overload":
      return t(p.metric === "cpu" ? "sections.servers.incident.overloadCpu" : "sections.servers.incident.overloadMemory", { n: String(p.value ?? "") });
    case "throttle":
      return t("sections.servers.incident.throttle", { n: String(p.value ?? "") });
    case "cost":
      return p.reason === "forecast"
        ? t("sections.servers.incident.costForecast", { n: String(p.percent ?? "") })
        : t("sections.servers.incident.costSpike", { group: String(p.group ?? ""), n: String(p.factor ?? "") });
    default:
      return t(`sections.servers.incident.${incident.kind}`);
  }
}

const money = (amount: number | null, currency: string | null, t: BosTranslate) => formatMoney(amount === null ? null : amount.toFixed(2), currency, t);

function duration(ms: number, t: BosTranslate): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return t("sections.servers.duration.m", { n: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 48) return t("sections.servers.duration.h", { n: hours });
  return t("sections.servers.duration.d", { n: Math.round(hours / 24) });
}

function hourRows(series: ServerSeries | undefined, now: Date): ChartRow[] {
  return Array.from({ length: 24 }, (_, hour) => {
    const at = new Date(now.getTime() - (23 - hour) * 3_600_000);
    return {
      label: `${String(at.getHours()).padStart(2, "0")}:00`,
      cpu: series?.cpu[hour] ?? null,
      memUsed: series?.memFree[hour] === null || series?.memFree[hour] === undefined ? null : 100 - series.memFree[hour]!,
      netIn: series?.netIn[hour] === null || series?.netIn[hour] === undefined ? null : (series.netIn[hour]! * 8) / 300 / 1_000_000,
    };
  });
}

const byStatus = (a: ServerRow, b: ServerRow) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.name.localeCompare(b.name);

/** Every server, grouped by role with problems first: live or not, load, attacks and what the cloud costs this month. */
export function Servers({ data, canWrite }: { data: ServersData | undefined; canWrite: boolean }) {
  const t = useBosT();
  const locale = useBosLocale();
  const mobile = useIsMobile();
  const [filter, setFilter] = useState<RoleTag | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [tagFocus, setTagFocus] = useState(0);

  if (!data || "error" in data) return <Notice tone="bad">{t("sections.servers.loadError")}</Notice>;
  const now = new Date();
  if (!data.watch && data.servers.length === 0) {
    return (
      <Card>
        <EmptyState icon={<ServerIcon />} title={t("sections.servers.emptyTitle")}>
          {t("sections.servers.emptyBody")}
        </EmptyState>
      </Card>
    );
  }

  const byId = new Map(data.servers.map((server) => [server.id, server]));
  const open = data.incidents
    .filter((incident) => !incident.resolvedAt)
    .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "critical" ? -1 : 1) || b.openedAt.localeCompare(a.openedAt));
  const counted = data.servers.filter((server) => server.status !== "off" && server.status !== "missing");
  const live = counted.filter((server) => server.status === "live").length;
  const down = counted.filter((server) => server.status === "down").length;
  const off = data.servers.filter((server) => server.status === "off").length;
  const watch = data.watch;
  const stale = watch?.lastOkAt ? now.getTime() - new Date(watch.lastOkAt).getTime() > 15 * 60_000 : Boolean(watch);
  const change = watch?.forecast !== null && watch?.forecast !== undefined && watch.lastMonth ? Math.round((watch.forecast / watch.lastMonth - 1) * 100) : null;
  const roles = ROLE_TAGS.map((tag) => ({ tag, n: data.servers.filter((server) => server.tags.includes(tag)).length })).filter((role) => role.n > 0);
  const groups = GROUPS.map((group) => ({
    group,
    servers: data.servers.filter((server) => serverGroup(server.tags) === group && (!filter || server.tags.includes(filter))).sort(byStatus),
  })).filter((entry) => entry.servers.length > 0);
  const selected = openId ? byId.get(openId) : undefined;
  const { costGroups, servers: allServers } = data;
  const costTotal = data.costGroups.reduce((sum, group) => sum + group.amount, 0);

  function spendOf(server: ServerRow): Spend | null {
    const group = server.resourceGroup;
    const row = group ? costGroups.find((item) => item.resourceGroup.toLowerCase() === group.toLowerCase()) : undefined;
    if (!group || !row) return null;
    const shared = allServers.filter((item) => item.resourceGroup?.toLowerCase() === group.toLowerCase()).length;
    return { amount: row.amount, currency: watch?.currency ?? null, group: row.resourceGroup, shared };
  }

  function openServer(id: string, focusTags = false) {
    const server = byId.get(id);
    if (filter && server && !server.tags.includes(filter)) setFilter(null);
    setOpenId(id);
    if (focusTags) setTagFocus((n) => n + 1);
    if (!mobile) requestAnimationFrame(() => document.getElementById(`server-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }

  const detail = (server: ServerRow) => (
    <ServerDetail
      server={server}
      series={data.series[server.id]}
      incidents={data.incidents.filter((incident) => incident.serverId === server.id)}
      spend={spendOf(server)}
      canWrite={canWrite}
      tagFocus={tagFocus}
      onEditTags={() => setTagFocus((n) => n + 1)}
      now={now}
      locale={locale}
      t={t}
    />
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="bos-srv-head">
        <span className="bos-live" data-tone={stale ? "bad" : "ok"}>
          <span className="bos-live__dot" aria-hidden />
          {t("sections.servers.lastCheck", { when: relativeTime(watch?.lastRunAt, now, t) })}
        </span>
        <span>{t("sections.servers.everyFive")}</span>
        {watch?.costsAt ? <span>{t("sections.servers.kpi.costUpdated", { when: relativeTime(watch.costsAt, now, t) })}</span> : null}
      </div>

      {stale ? <Notice tone="warn">{t("sections.servers.stale", { when: relativeTime(watch?.lastOkAt, now, t) })}</Notice> : null}

      <div className="bos-kpis">
        <KpiCard
          label={t("sections.servers.kpi.live")}
          icon={<ServerIcon />}
          value={`${live}/${counted.length}`}
          delta={down ? { text: t("sections.servers.health.down", { n: down }), tone: "bad" } : null}
          caption={off ? t("sections.servers.health.off", { n: off }) : undefined}
          t={t}
        />
        <KpiCard
          label={t("sections.servers.kpi.incidents")}
          icon={<AlertIcon />}
          value={String(open.length)}
          delta={open.length ? { text: t("sections.servers.kpi.needsLook"), tone: "bad" } : { text: t("sections.servers.kpi.allClear"), tone: "ok" }}
          t={t}
        />
        <KpiCard
          label={t("sections.servers.kpi.spent")}
          icon={<CashIcon />}
          value={watch?.monthToDate === null || watch?.monthToDate === undefined ? null : money(watch.monthToDate, watch.currency, t)}
          caption={t("sections.servers.kpi.spentCaption", { d: now.getDate(), n: new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() })}
          t={t}
        />
        <KpiCard
          label={t("sections.servers.kpi.forecast")}
          icon={<StatementIcon />}
          value={watch?.forecast === null || watch?.forecast === undefined ? null : money(watch.forecast, watch.currency, t)}
          delta={change === null ? null : { text: t("sections.servers.kpi.vsLastMonth", { n: `${change >= 0 ? "+" : ""}${change}` }), tone: change > 25 ? "bad" : change < 0 ? "ok" : "muted" }}
          caption={watch?.lastMonth ? t("sections.servers.kpi.lastMonth", { amount: money(watch.lastMonth, watch.currency, t) }) : undefined}
          t={t}
        />
      </div>

      {open.length ? (
        <Card>
          <CardHead title={t("sections.servers.openTitle")} />
          <ul className="bos-rows">
            {open.map((incident) => {
              const server = incident.serverId ? byId.get(incident.serverId) : undefined;
              const critical = incident.severity === "critical";
              return (
                <li key={incident.id} className="bos-row bos-incident" data-tone={critical ? "bad" : "warn"}>
                  <span className="bos-incident__icon">{critical ? <XCircleIcon size={18} /> : <TriangleIcon size={18} />}</span>
                  <span className="bos-row__main">
                    {server ? (
                      <button type="button" className="bos-row-open bos-row__title bos-incident__server" onClick={() => openServer(server.id)}>
                        <span aria-hidden>{server.flag}</span> {server.name}
                      </button>
                    ) : (
                      <span className="bos-row__title">{t("sections.servers.account")}</span>
                    )}
                    <span className="bos-caption">{incidentText(incident, t)}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <StatusPill tone={critical ? "bad" : "warn"} label={t(`sections.servers.severity.${incident.severity}`)} t={t} />
                    <span className="bos-caption">{relativeTime(incident.openedAt, now, t)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}

      <Card>
        <CardHead title={t("sections.servers.listTitle")} meta={t("sections.servers.listMeta", { n: data.servers.length })} />
        {roles.length > 1 ? (
          <div className="bos-table-toolbar bos-srv-filter" role="group" aria-label={t("sections.servers.filterLabel")}>
            <button type="button" className="bos-chip" aria-pressed={filter === null} onClick={() => setFilter(null)}>
              {t("sections.servers.all")}
              <span className="bos-chip__count">{data.servers.length}</span>
            </button>
            {roles.map(({ tag, n }) => (
              <Chip key={tag} variant="role" tone={ROLE_TONE[tag]} size="md" pressed={filter === tag} onClick={() => setFilter(filter === tag ? null : tag)} trailing={<span className="bos-chip__count">{n}</span>}>
                {tag}
              </Chip>
            ))}
          </div>
        ) : null}
        {groups.map(({ group, servers }) => {
          const label = t(`sections.servers.groups.${group}`);
          return (
            <section key={group} className="bos-srv-group" aria-label={label}>
              <header className="bos-srv-group__head">
                {group === "other" ? <Chip variant="spec">{label}</Chip> : <Chip variant="role" tone={ROLE_TONE[group]}>{label}</Chip>}
                <span className="bos-chip__count">{servers.length}</span>
                <Health servers={servers} t={t} />
              </header>
              <ul className="bos-srv-list">
                {servers.map((server) => (
                  <ServerItem
                    key={server.id}
                    server={server}
                    series={data.series[server.id]}
                    expanded={openId === server.id}
                    inline={!mobile}
                    onToggle={() => setOpenId(openId === server.id ? null : server.id)}
                    onEditTags={() => openServer(server.id, true)}
                    canWrite={canWrite}
                    t={t}
                  >
                    {openId === server.id && !mobile ? detail(server) : null}
                  </ServerItem>
                ))}
              </ul>
            </section>
          );
        })}
      </Card>

      {mobile ? (
        <Sheet
          open={Boolean(selected)}
          onClose={() => setOpenId(null)}
          title={
            selected ? (
              <span className="flex min-w-0 items-center gap-2">
                <span aria-hidden>{selected.flag}</span>
                <span className="truncate">{selected.name}</span>
                <StatusPill tone={STATUS_TONE[selected.status]} label={t(`sections.servers.status.${selected.status}`)} t={t} />
              </span>
            ) : (
              ""
            )
          }
        >
          {selected ? detail(selected) : null}
        </Sheet>
      ) : null}

      {data.costGroups.length ? (
        <Card>
          <CardHead title={t("sections.servers.costTitle")} meta={t("sections.servers.costMeta")} />
          <ul className="bos-rows">
            {data.costGroups.map((group) => {
              const share = costTotal > 0 ? Math.round((group.amount / costTotal) * 100) : 0;
              return (
                <li key={group.resourceGroup} className="bos-row bos-cost">
                  <span className="bos-row__main">
                    <span className="bos-row__line">
                      <span className="truncate font-mono text-sm">{group.resourceGroup}</span>
                      <span className="flex shrink-0 items-baseline gap-3">
                        <span className="bos-caption">{share}%</span>
                        <span className="bos-num">{money(group.amount, watch?.currency ?? null, t)}</span>
                      </span>
                    </span>
                    <span className="bos-cost__bar" aria-hidden>
                      <span style={{ width: `${share}%` }} />
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}

function Health({ servers, t }: { servers: ServerRow[]; t: BosTranslate }) {
  const counts = STATUS_ORDER.map((status) => ({ status, n: servers.filter((server) => server.status === status).length })).filter((count) => count.n > 0);
  if (counts.length === 1 && counts[0].status === "live") {
    return (
      <span className="bos-srv-health" data-tone="ok">
        {t("sections.servers.health.allLive")}
      </span>
    );
  }
  return (
    <span className="bos-srv-health">
      {counts.map((count) => (
        <span key={count.status} data-tone={STATUS_TONE[count.status]}>
          {t(`sections.servers.health.${count.status}`, { n: count.n })}
        </span>
      ))}
    </span>
  );
}

function ServerChips({ server, spec, t }: { server: ServerRow; spec: SizeSpec | null; t: BosTranslate }) {
  const roles = server.tags.filter(isRoleTag);
  const others = server.tags.filter((tag) => !isRoleTag(tag));
  return (
    <>
      {roles.map((tag) => (
        <Chip key={tag} variant="role" tone={ROLE_TONE[tag]}>
          {tag}
        </Chip>
      ))}
      {spec ? (
        <>
          <Chip variant="spec" icon={<CpuIcon />}>
            {t("sections.servers.spec.vcpu", { n: spec.vcpu })}
          </Chip>
          <Chip variant="spec" icon={<MemoryIcon />}>
            {t("sections.servers.spec.ram", { n: spec.ramGb })}
          </Chip>
          {spec.arch === "arm64" ? <Chip variant="spec">{t("sections.servers.spec.arm")}</Chip> : null}
        </>
      ) : null}
      {server.provider && server.source === "external" ? (
        <Chip variant="spec" icon={<CloudIcon />}>
          {server.provider}
        </Chip>
      ) : null}
      {others.map((tag) => (
        <Chip key={tag} variant="spec" icon={<TagIcon />}>
          {tag}
        </Chip>
      ))}
    </>
  );
}

function Load({ server, t }: { server: ServerRow; t: BosTranslate }) {
  if (server.source === "external") return <span className="bos-caption">{t("sections.servers.pingOnly")}</span>;
  if (server.status === "off" || server.status === "missing" || server.cpu === null) return <span className="bos-caption">—</span>;
  const cpu = Math.round(server.cpu);
  const used = server.memFree === null ? null : Math.round(100 - server.memFree);
  return (
    <>
      <Meter label={t("sections.servers.spec.cpuShort")} value={cpu} tone={cpu >= LIMITS.cpuHigh ? "bad" : cpu >= CPU_WARN ? "warn" : undefined} ariaLabel={t("sections.servers.spec.cpuAria", { n: cpu })} />
      {used !== null ? (
        <Meter label={t("sections.servers.spec.ramShort")} value={used} tone={used >= 100 - LIMITS.memFreeLow ? "bad" : used >= RAM_WARN ? "warn" : undefined} ariaLabel={t("sections.servers.spec.ramAria", { n: used })} />
      ) : null}
    </>
  );
}

function ServerItem({
  server,
  series,
  expanded,
  inline,
  onToggle,
  onEditTags,
  canWrite,
  t,
  children,
}: {
  server: ServerRow;
  series: ServerSeries | undefined;
  expanded: boolean;
  inline: boolean;
  onToggle: () => void;
  onEditTags: () => void;
  canWrite: boolean;
  t: BosTranslate;
  children: ReactNode;
}) {
  const detailId = `server-${server.id}-detail`;
  const shownInline = expanded && inline;
  return (
    <li id={`server-${server.id}`} className="bos-srv" data-open={shownInline ? "" : undefined} data-status={server.status}>
      <div className="bos-srv__row">
        <button type="button" className="bos-srv__open" aria-expanded={expanded} aria-controls={shownInline ? detailId : undefined} onClick={onToggle}>
          <span className="bos-srv__flag" aria-hidden>
            {server.flag}
          </span>
          <span className="bos-srv__name">
            <span className="bos-row__title">{server.name}</span>
            <span className="bos-caption truncate">{[regionName(server, t), server.size ? shortSize(server.size) : null].filter(Boolean).join(" · ")}</span>
          </span>
          <span className="bos-srv__chips">
            <ServerChips server={server} spec={sizeSpec(server.size)} t={t} />
          </span>
          <span className="bos-srv__load">
            <Load server={server} t={t} />
          </span>
          <span className="bos-srv__spark">{series ? <Sparkline values={series.netIn} className="bos-srv__sparkline" /> : null}</span>
          <span className="bos-srv__status">
            <StatusPill tone={STATUS_TONE[server.status]} label={t(`sections.servers.status.${server.status}`)} t={t} />
          </span>
          <ChevronDownIcon size={16} className="bos-srv__chev" />
        </button>
        <Popover
          label={<MoreIcon />}
          title={server.name}
          align="end"
          variant="ghost"
          size="sm"
          iconOnly
          ariaLabel={t("sections.servers.menu.label", { name: server.name })}
          buttonClassName="bos-srv__menu"
        >
          <ServerMenu server={server} canWrite={canWrite} onEditTags={onEditTags} t={t} />
        </Popover>
      </div>
      {shownInline ? (
        <div id={detailId} className="bos-srv__detail">
          {children}
        </div>
      ) : null}
    </li>
  );
}

async function copyName(name: string, toast: ReturnType<typeof useToast>, t: BosTranslate) {
  const ok = await copyText(name);
  toast(t(ok ? "sections.servers.menu.copied" : "sections.servers.menu.copyFailed"), ok ? "ok" : "bad");
}

function ServerMenu({ server, canWrite, onEditTags, t }: { server: ServerRow; canWrite: boolean; onEditTags: () => void; t: BosTranslate }) {
  const close = useSheetClose();
  const toast = useToast();
  const portal = portalUrl(server);
  async function copy() {
    await copyName(server.name, toast, t);
    close();
  }
  return (
    <div className="flex flex-col">
      {portal ? (
        <a className="bos-menu-item" href={portal} target="_blank" rel="noreferrer" onClick={close}>
          <ExternalIcon size={16} />
          {t("sections.servers.menu.portal")}
        </a>
      ) : null}
      <button type="button" className="bos-menu-item" onClick={() => void copy()}>
        <CopyIcon size={16} />
        {t("sections.servers.menu.copy")}
      </button>
      {canWrite ? (
        <button
          type="button"
          className="bos-menu-item"
          onClick={() => {
            close();
            onEditTags();
          }}
        >
          <TagIcon size={16} />
          {t("sections.servers.menu.editTags")}
        </button>
      ) : null}
    </div>
  );
}

/** Mean, peak and latest of an hourly series; null when it has no readings. */
function summarise(values: (number | null)[] | undefined): { avg: number; peak: number; last: number } | null {
  const known = (values ?? []).filter((value): value is number => typeof value === "number");
  if (!known.length) return null;
  return { avg: known.reduce((sum, value) => sum + value, 0) / known.length, peak: Math.max(...known), last: known[known.length - 1] };
}

function mbpsText(value: number, t: BosTranslate): string {
  return t("sections.servers.mbps", { n: value < 10 ? value.toFixed(1) : String(Math.round(value)) });
}

type Spend = { amount: number; currency: string | null; group: string; shared: number };

function StatTile({ icon, label, value, caption, tone, bar }: { icon: ReactNode; label: string; value: string; caption: string; tone?: "warn" | "bad"; bar?: number }) {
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

function NowValue({ color, label, value }: { color: number; label: string; value: string }) {
  return (
    <span className="bos-srv-now">
      <span className="bos-swatch" style={{ background: `var(--bos-series-${color + 1})` }} />
      {label}
      <strong className="bos-num">{value}</strong>
    </span>
  );
}

function ServerDetail({
  server,
  series,
  incidents,
  spend,
  canWrite,
  tagFocus,
  onEditTags,
  now,
  locale,
  t,
}: {
  server: ServerRow;
  series: ServerSeries | undefined;
  incidents: IncidentRow[];
  spend: Spend | null;
  canWrite: boolean;
  tagFocus: number;
  onEditTags: () => void;
  now: Date;
  locale: ReturnType<typeof useBosLocale>;
  t: BosTranslate;
}) {
  const toast = useToast();
  const rows = hourRows(series, now);
  const spec = sizeSpec(server.size);
  const portal = portalUrl(server);
  const running = server.status !== "off" && server.status !== "missing";
  const cpu = summarise(series?.cpu);
  const memUsed = summarise(series?.memFree.map((free) => (free === null ? null : 100 - free)));
  const traffic = summarise(rows.map((row) => row.netIn as number | null));
  // net_in is bytes per 5-minute point, so an hour holds 12 of them.
  const trafficGb = (series?.netIn ?? []).reduce<number>((sum, bytes) => sum + (bytes ?? 0) * 12, 0) / 1e9;
  const cpuNow = running && server.cpu !== null ? Math.round(server.cpu) : null;
  const ramNow = running && server.memFree !== null ? Math.round(100 - server.memFree) : null;
  const percent = (value: number) => `${Math.round(value)}%`;
  const monthAgo = now.getTime() - 30 * 86_400_000;
  const recent = incidents.filter((incident) => new Date(incident.openedAt).getTime() >= monthAgo);
  const hardware: [string, string][] = [
    server.size ? [t("sections.servers.details.size"), server.size] : null,
    spec ? [t("sections.servers.details.family"), t(`sections.servers.families.${spec.family}`)] : null,
    spec ? [t("sections.servers.details.vcpu"), String(spec.vcpu)] : null,
    spec ? [t("sections.servers.details.ram"), t("sections.servers.spec.ram", { n: spec.ramGb })] : null,
    spec ? [t("sections.servers.details.arch"), t(`sections.servers.arch.${spec.arch}`)] : null,
  ].filter((row): row is [string, string] => row !== null);
  const placement: [string, string][] = [
    server.location ? [t("sections.servers.details.region"), `${server.flag} ${regionName(server, t)}`] : null,
    server.provider ? [t("sections.servers.details.provider"), server.provider] : null,
    server.resourceGroup ? [t("sections.servers.details.resourceGroup"), server.resourceGroup] : null,
    server.powerState ? [t("sections.servers.details.power"), powerText(server.powerState, t)] : null,
    [t("sections.servers.details.seen"), formatDateTime(server.lastSeenAt, "—", locale)],
  ].filter((row): row is [string, string] => row !== null);
  const tone = (value: number | null, warn: number, bad: number) => (value === null ? undefined : value >= bad ? "bad" : value >= warn ? "warn" : undefined);

  return (
    <div className="bos-srv-detail">
      <div className="bos-srv-detail__actions">
        {portal ? (
          <ButtonLink size="sm" href={portal} target="_blank" rel="noreferrer">
            <ExternalIcon size={16} />
            {t("sections.servers.menu.portal")}
          </ButtonLink>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => void copyName(server.name, toast, t)}>
          <CopyIcon size={16} />
          {t("sections.servers.menu.copy")}
        </Button>
        {canWrite ? (
          <Button size="sm" variant="ghost" onClick={onEditTags}>
            <TagIcon size={16} />
            {t("sections.servers.menu.editTags")}
          </Button>
        ) : null}
        <span className="bos-caption bos-srv-detail__fresh">{t("sections.servers.detail.reading", { when: relativeTime(server.lastSeenAt, now, t) })}</span>
      </div>

      {server.source === "azure" ? (
        <div className="bos-srv-detail__tiles">
          <StatTile
            icon={<CpuIcon size={14} />}
            label={t("sections.servers.detail.cpu")}
            value={cpuNow === null ? "—" : `${cpuNow}%`}
            bar={cpuNow ?? undefined}
            tone={tone(cpuNow, CPU_WARN, LIMITS.cpuHigh)}
            caption={cpu ? t("sections.servers.detail.cpuCaption", { avg: Math.round(cpu.avg), peak: Math.round(cpu.peak) }) : t("sections.servers.detail.noData")}
          />
          <StatTile
            icon={<MemoryIcon size={14} />}
            label={t("sections.servers.detail.memory")}
            value={ramNow === null ? "—" : `${ramNow}%`}
            bar={ramNow ?? undefined}
            tone={tone(ramNow, RAM_WARN, 100 - LIMITS.memFreeLow)}
            caption={
              ramNow !== null && spec
                ? t("sections.servers.detail.memCaption", { used: ((ramNow / 100) * spec.ramGb).toFixed(spec.ramGb < 4 ? 2 : 1), total: spec.ramGb })
                : memUsed
                  ? t("sections.servers.detail.cpuCaption", { avg: Math.round(memUsed.avg), peak: Math.round(memUsed.peak) })
                  : t("sections.servers.detail.noData")
            }
          />
          <StatTile
            icon={<StatementIcon size={14} />}
            label={t("sections.servers.detail.traffic")}
            value={traffic ? mbpsText(traffic.last, t) : "—"}
            caption={traffic ? t("sections.servers.detail.trafficCaption", { gb: trafficGb.toFixed(1), peak: mbpsText(traffic.peak, t) }) : t("sections.servers.detail.noData")}
          />
          <StatTile
            icon={<CashIcon size={14} />}
            label={t("sections.servers.detail.spend")}
            value={spend ? money(spend.amount, spend.currency, t) : "—"}
            caption={
              spend
                ? spend.shared > 1
                  ? t("sections.servers.detail.spendShared", { group: spend.group, n: spend.shared })
                  : t("sections.servers.detail.spendOwn", { group: spend.group })
                : t("sections.servers.detail.noData")
            }
          />
        </div>
      ) : null}

      {server.source === "azure" ? (
        <>
          <Card className="bos-srv-detail__load">
            <CardHead
              title={t("sections.servers.chartLoad")}
              actions={
                <span className="bos-srv-nows">
                  <NowValue color={0} label={t("sections.servers.chartCpu")} value={cpuNow === null ? "—" : `${cpuNow}%`} />
                  <NowValue color={2} label={t("sections.servers.chartRam")} value={ramNow === null ? "—" : `${ramNow}%`} />
                </span>
              }
            />
            <div className="bos-srv-detail__chart">
              <SeriesChart
                data={rows}
                series={[
                  { key: "cpu", label: t("sections.servers.chartCpu"), color: 0 },
                  { key: "memUsed", label: t("sections.servers.chartRam"), color: 2 },
                ]}
                kind="line"
                height={190}
                legend={false}
                yDomain={[0, 100]}
                format={percent}
                limits={[{ value: LIMITS.cpuHigh, label: t("sections.servers.detail.alertLine", { n: LIMITS.cpuHigh }), tone: "bad" }]}
                empty={t("sections.servers.chartEmpty")}
              />
            </div>
          </Card>
          <Card className="bos-srv-detail__traffic">
            <CardHead
              title={t("sections.servers.chartTraffic")}
              actions={
                traffic ? (
                  <span className="bos-srv-nows">
                    <NowValue color={1} label={t("sections.servers.detail.now")} value={mbpsText(traffic.last, t)} />
                    <span className="bos-srv-now">
                      {t("sections.servers.detail.peak")}
                      <strong className="bos-num">{mbpsText(traffic.peak, t)}</strong>
                    </span>
                  </span>
                ) : null
              }
            />
            <div className="bos-srv-detail__chart">
              <SeriesChart
                data={rows}
                series={[{ key: "netIn", label: t("sections.servers.chartNetIn"), color: 1 }]}
                kind="area"
                height={190}
                format={(value, compact) => (compact ? (value < 10 ? value.toFixed(1) : String(Math.round(value))) : mbpsText(value, t))}
                limits={traffic ? [{ value: traffic.avg, label: t("sections.servers.detail.avgLine"), tone: "muted" }] : undefined}
                empty={t("sections.servers.chartEmpty")}
              />
            </div>
          </Card>
        </>
      ) : null}

      <Card className="bos-srv-detail__specs">
        <CardHead title={t("sections.servers.detail.specsTitle")} />
        <div className="bos-srv-detail__body">
          {hardware.length ? (
            <>
              <p className="bos-label">{t("sections.servers.detail.hardware")}</p>
              <KeyValues rows={hardware} />
            </>
          ) : null}
          <p className="bos-label">{t("sections.servers.detail.placement")}</p>
          <KeyValues rows={placement} />
        </div>
      </Card>

      <Card className="bos-srv-detail__incidents">
        <CardHead title={t("sections.servers.detail.incidentsTitle")} meta={recent.length ? t("sections.servers.detail.incidents30", { n: recent.length }) : undefined} />
        <div className="bos-srv-detail__body">
          {incidents.length ? (
            <ul className="bos-srv-history">
              {incidents.slice(0, 6).map((incident) => {
                const opened = new Date(incident.openedAt).getTime();
                const state = incident.resolvedAt ? "ok" : incident.severity === "critical" ? "bad" : "warn";
                const span = incident.resolvedAt
                  ? t("sections.servers.lasted", { d: duration(new Date(incident.resolvedAt).getTime() - opened, t) })
                  : t("sections.servers.openFor", { d: duration(now.getTime() - opened, t) });
                return (
                  <li key={incident.id} data-tone={state}>
                    {state === "ok" ? <CheckCircleIcon size={16} /> : state === "bad" ? <XCircleIcon size={16} /> : <TriangleIcon size={16} />}
                    <span className="flex min-w-0 flex-col">
                      <span>{incidentText(incident, t)}</span>
                      <span className="bos-caption">
                        {formatDateTime(incident.openedAt, "—", locale)} · {span}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="bos-srv-detail__calm">
              <CheckCircleIcon size={16} />
              {t("sections.servers.noHistory")}
            </p>
          )}
        </div>
      </Card>

      {canWrite ? (
        <Card className="bos-srv-detail__tags">
          <CardHead title={t("sections.servers.tags")} />
          <div className="bos-srv-detail__body">
            <TagEditor server={server} focus={tagFocus} t={t} />
          </div>
        </Card>
      ) : null}
    </div>
  );
}

function TagEditor({ server, focus, t }: { server: ServerRow; focus: number; t: BosTranslate }) {
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [tags, setTags] = useState(server.tags);
  const [expectedOff, setExpectedOff] = useState(server.expectedOff);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const dirty = expectedOff !== server.expectedOff || tags.join("|") !== server.tags.join("|");

  useEffect(() => {
    if (focus) input.current?.focus();
  }, [focus]);

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const tag = draft.trim().slice(0, 24);
    if (tag && !tags.includes(tag) && tags.length < 8) setTags([...tags, tag]);
    setDraft("");
  }

  function reset() {
    setTags(server.tags);
    setExpectedOff(server.expectedOff);
    setDraft("");
    setProblem(null);
  }

  async function save() {
    setBusy(true);
    setProblem(null);
    const saved = await businessPost("/api/business-os/servers/tags", { id: server.id, tags, expectedOff });
    setBusy(false);
    if (!saved.ok) {
      setProblem(saved.payload.error === "invalid_body" ? t("sections.servers.tagsInvalid") : explainFinanceError(saved.payload));
      return;
    }
    toast(t("sections.servers.tagsSaved"));
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="bos-chips">
        {tags.map((tag) => {
          const remove = () => setTags(tags.filter((item) => item !== tag));
          const x = (
            <span className="bos-chip__x" aria-hidden>
              <CloseIcon size={12} />
            </span>
          );
          const label = t("sections.servers.removeTag", { tag });
          return isRoleTag(tag) ? (
            <Chip key={tag} variant="role" tone={ROLE_TONE[tag]} size="md" onClick={remove} ariaLabel={label} trailing={x}>
              {tag}
            </Chip>
          ) : (
            <Chip key={tag} variant="spec" size="md" icon={<TagIcon />} onClick={remove} ariaLabel={label} trailing={x}>
              {tag}
            </Chip>
          );
        })}
        <form onSubmit={add} className="flex items-center gap-2">
          <Input ref={input} size="sm" value={draft} maxLength={24} placeholder={t("sections.servers.addTag")} aria-label={t("sections.servers.addTag")} onChange={(event) => setDraft(event.target.value)} />
        </form>
      </div>
      <p className="bos-caption">{t("sections.servers.tagsHint")}</p>
      <Checkbox label={t("sections.servers.expectedOff")} checked={expectedOff} onChange={(event) => setExpectedOff(event.currentTarget.checked)} />
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      <div className="flex gap-2">
        <Button size="sm" variant={dirty ? "primary" : "secondary"} disabled={!dirty || busy} onClick={() => void save()}>
          {t("sections.servers.saveTags")}
        </Button>
        {dirty ? (
          <Button size="sm" variant="ghost" disabled={busy} onClick={reset}>
            {t("sections.servers.reset")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
