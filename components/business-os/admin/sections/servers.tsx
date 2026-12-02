"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useBosLocale, useBosT } from "@/components/business-os/i18n-provider";
import { businessPost, explainFinanceError } from "@/components/business-os/business-post";
import { KpiCard } from "@/components/business-os/admin/parts";
import { SeriesChart, Sparkline, type ChartRow } from "@/components/business-os/ui/charts";
import { AlertIcon, CashIcon, CheckCircleIcon, ChevronDownIcon, CloseIcon, ServerIcon, StatementIcon } from "@/components/business-os/ui/icons";
import { useToast } from "@/components/business-os/ui/overlay";
import { Button, Card, CardHead, Checkbox, EmptyState, Input, Notice, StatusPill, type Tone } from "@/components/business-os/ui/primitives";
import type { IncidentRow, ServerRow, ServersData, ServerSeries } from "@/lib/business-os/servers/load";
import type { BosTranslate } from "@/lib/business-os/t";
import { formatDateTime, formatMoney, relativeTime } from "@/lib/business-os/workspace/format";

const STATUS_TONE: Record<ServerRow["status"], Tone> = { live: "ok", warning: "warn", down: "bad", off: "muted", missing: "stale", unknown: "muted" };
const FILTERS = ["VPN", "Infra", "Client", "Test"] as const;

function regionName(server: ServerRow, t: BosTranslate): string {
  if (!server.location) return "";
  const path = `sections.servers.regions.${server.location}`;
  const name = t(path);
  return name === path ? server.location : name;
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

function hourRows(series: ServerSeries | undefined, now: Date): ChartRow[] {
  return Array.from({ length: 24 }, (_, hour) => {
    const at = new Date(now.getTime() - (23 - hour) * 3_600_000);
    return {
      label: `${String(at.getHours()).padStart(2, "0")}:00`,
      cpu: series?.cpu[hour] ?? null,
      memUsed: series?.memFree[hour] === null || series?.memFree[hour] === undefined ? null : 100 - series.memFree[hour]!,
      netIn: series?.netIn[hour] === null || series?.netIn[hour] === undefined ? null : Math.round(series.netIn[hour]! / 1_048_576),
    };
  });
}

/** Every server in one list: live or not, load, attacks and what the cloud costs this month. */
export function Servers({ data, canWrite }: { data: ServersData | undefined; canWrite: boolean }) {
  const t = useBosT();
  const locale = useBosLocale();
  const [filter, setFilter] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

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

  const names = new Map(data.servers.map((server) => [server.id, server.name]));
  const open = data.incidents.filter((incident) => !incident.resolvedAt);
  const counted = data.servers.filter((server) => server.status !== "off" && server.status !== "missing");
  const live = counted.filter((server) => server.status === "live").length;
  const watch = data.watch;
  const stale = watch?.lastOkAt ? now.getTime() - new Date(watch.lastOkAt).getTime() > 15 * 60_000 : Boolean(watch);
  const change = watch?.forecast !== null && watch?.forecast !== undefined && watch.lastMonth ? Math.round((watch.forecast / watch.lastMonth - 1) * 100) : null;
  const shown = data.servers.filter((server) => !filter || server.tags.includes(filter));
  const tags = [...new Set([...FILTERS.filter((tag) => data.servers.some((server) => server.tags.includes(tag))), ...data.servers.flatMap((server) => server.tags)])];

  return (
    <div className="flex flex-col gap-4">
      {stale ? <Notice tone="warn">{t("sections.servers.stale", { when: relativeTime(watch?.lastOkAt, now, t) })}</Notice> : null}

      <div className="bos-kpis">
        <KpiCard label={t("sections.servers.kpi.live")} icon={<ServerIcon />} value={`${live}/${counted.length}`} caption={t("sections.servers.kpi.checked", { when: relativeTime(watch?.lastRunAt, now, t) })} t={t} />
        <KpiCard
          label={t("sections.servers.kpi.incidents")}
          icon={<AlertIcon />}
          value={String(open.length)}
          delta={open.length ? { text: t("sections.servers.kpi.needsLook"), tone: "bad" } : { text: t("sections.servers.kpi.allClear"), tone: "ok" }}
          t={t}
        />
        <KpiCard label={t("sections.servers.kpi.spent")} icon={<CashIcon />} value={watch?.monthToDate === null || watch?.monthToDate === undefined ? null : money(watch.monthToDate, watch.currency, t)} caption={t("sections.servers.kpi.costUpdated", { when: relativeTime(watch?.costsAt, now, t) })} t={t} />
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
            {open.map((incident) => (
              <li key={incident.id} className="bos-row">
                <span className="bos-row__main">
                  <span className="bos-row__title">{incident.serverId ? names.get(incident.serverId) : t("sections.servers.account")}</span>
                  <span className="bos-caption">{incidentText(incident, t)}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <StatusPill tone={incident.severity === "critical" ? "bad" : "warn"} label={t(`sections.servers.severity.${incident.severity}`)} t={t} />
                  <span className="bos-caption">{relativeTime(incident.openedAt, now, t)}</span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card>
        <CardHead
          title={t("sections.servers.listTitle")}
          meta={t("sections.servers.listMeta", { n: data.servers.length })}
          actions={
            <div className="bos-chips">
              <button type="button" className="bos-chip" aria-pressed={filter === null} data-active={filter === null ? "" : undefined} style={{ paddingInlineEnd: 10 }} onClick={() => setFilter(null)}>
                {t("sections.servers.all")}
              </button>
              {tags.map((tag) => (
                <button key={tag} type="button" className="bos-chip" aria-pressed={filter === tag} data-active={filter === tag ? "" : undefined} style={{ paddingInlineEnd: 10 }} onClick={() => setFilter(filter === tag ? null : tag)}>
                  {tag}
                </button>
              ))}
            </div>
          }
        />
        <ul className="bos-rows">
          {shown.map((server) => (
            <ServerItem
              key={server.id}
              server={server}
              series={data.series[server.id]}
              incidents={data.incidents.filter((incident) => incident.serverId === server.id)}
              expanded={openId === server.id}
              onToggle={() => setOpenId(openId === server.id ? null : server.id)}
              canWrite={canWrite}
              now={now}
              locale={locale}
              t={t}
            />
          ))}
        </ul>
      </Card>

      {data.costGroups.length ? (
        <Card>
          <CardHead title={t("sections.servers.costTitle")} meta={t("sections.servers.costMeta")} />
          <ul className="bos-rows">
            {data.costGroups.map((group) => (
              <li key={group.resourceGroup} className="bos-row" style={{ minHeight: 44 }}>
                <span className="bos-row__main font-mono text-sm">{group.resourceGroup}</span>
                <span className="bos-num">{money(group.amount, watch?.currency ?? null, t)}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}

function ServerItem({
  server,
  series,
  incidents,
  expanded,
  onToggle,
  canWrite,
  now,
  locale,
  t,
}: {
  server: ServerRow;
  series: ServerSeries | undefined;
  incidents: IncidentRow[];
  expanded: boolean;
  onToggle: () => void;
  canWrite: boolean;
  now: Date;
  locale: ReturnType<typeof useBosLocale>;
  t: BosTranslate;
}) {
  const running = server.status !== "off" && server.status !== "missing";
  const load =
    server.source === "external"
      ? t("sections.servers.pingOnly")
      : running && server.cpu !== null
        ? [t("sections.servers.cpu", { n: Math.round(server.cpu) }), server.memFree !== null ? t("sections.servers.ram", { n: Math.round(100 - server.memFree) }) : null].filter(Boolean).join(" · ")
        : null;
  return (
    <li className="flex flex-col" style={{ borderBottom: "1px solid var(--color-border)" }}>
      <button type="button" className="bos-row" style={{ borderBottom: 0 }} aria-expanded={expanded} onClick={onToggle}>
        <span aria-hidden className="text-lg">{server.flag}</span>
        <span className="bos-row__main">
          <span className="bos-row__line">
            <span className="bos-row__title truncate">{server.name}</span>
          </span>
          <span className="bos-caption truncate">{[regionName(server, t), server.provider, load].filter(Boolean).join(" · ")}</span>
          {server.tags.length ? (
            <span className="mt-1 flex flex-wrap gap-1">
              {server.tags.map((tag) => (
                <span key={tag} className="bos-pill" data-tone="muted" data-outline="">
                  <span className="bos-pill__text">{tag}</span>
                </span>
              ))}
            </span>
          ) : null}
        </span>
        <span className="hidden text-[var(--bos-link)] sm:block">{series ? <Sparkline values={series.netIn} /> : null}</span>
        <StatusPill tone={STATUS_TONE[server.status]} label={t(`sections.servers.status.${server.status}`)} t={t} />
        <ChevronDownIcon size={16} style={{ transform: expanded ? "rotate(180deg)" : undefined }} />
      </button>
      {expanded ? <ServerDetail server={server} series={series} incidents={incidents} canWrite={canWrite} now={now} locale={locale} t={t} /> : null}
    </li>
  );
}

function ServerDetail({
  server,
  series,
  incidents,
  canWrite,
  now,
  locale,
  t,
}: {
  server: ServerRow;
  series: ServerSeries | undefined;
  incidents: IncidentRow[];
  canWrite: boolean;
  now: Date;
  locale: ReturnType<typeof useBosLocale>;
  t: BosTranslate;
}) {
  const rows = hourRows(series, now);
  return (
    <div className="flex flex-col gap-4 px-4 pb-4">
      <p className="bos-caption">
        {[server.size, server.resourceGroup, server.powerState ? t("sections.servers.power", { state: server.powerState }) : null, t("sections.servers.seen", { when: formatDateTime(server.lastSeenAt, "—", locale) })]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {server.source === "azure" ? (
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <p className="bos-label mb-1">{t("sections.servers.chartLoad")}</p>
            <SeriesChart data={rows} series={[{ key: "cpu", label: t("sections.servers.chartCpu"), color: 0 }, { key: "memUsed", label: t("sections.servers.chartRam"), color: 2 }]} kind="line" unit="count" height={160} empty={t("sections.servers.chartEmpty")} />
          </div>
          <div>
            <p className="bos-label mb-1">{t("sections.servers.chartTraffic")}</p>
            <SeriesChart data={rows} series={[{ key: "netIn", label: t("sections.servers.chartNetIn"), color: 1 }]} kind="area" unit="count" height={160} empty={t("sections.servers.chartEmpty")} />
          </div>
        </div>
      ) : null}
      <div>
        <p className="bos-label mb-1">{t("sections.servers.history")}</p>
        {incidents.length ? (
          <ul className="flex flex-col gap-1">
            {incidents.slice(0, 5).map((incident) => (
              <li key={incident.id} className="bos-caption flex items-center gap-2">
                {incident.resolvedAt ? <CheckCircleIcon size={14} /> : <AlertIcon size={14} />}
                <span>
                  {formatDateTime(incident.openedAt, "—", locale)} · {incidentText(incident, t)}
                  {incident.resolvedAt ? ` · ${t("sections.servers.resolved")}` : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="bos-caption">{t("sections.servers.noHistory")}</p>
        )}
      </div>
      {canWrite ? <TagEditor server={server} t={t} /> : null}
    </div>
  );
}

function TagEditor({ server, t }: { server: ServerRow; t: BosTranslate }) {
  const router = useRouter();
  const toast = useToast();
  const [tags, setTags] = useState(server.tags);
  const [expectedOff, setExpectedOff] = useState(server.expectedOff);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const dirty = expectedOff !== server.expectedOff || tags.join("|") !== server.tags.join("|");

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const tag = draft.trim().slice(0, 24);
    if (tag && !tags.includes(tag) && tags.length < 8) setTags([...tags, tag]);
    setDraft("");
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
      <p className="bos-label">{t("sections.servers.tags")}</p>
      <div className="bos-chips">
        {tags.map((tag) => (
          <button key={tag} type="button" className="bos-chip" aria-label={t("sections.servers.removeTag", { tag })} onClick={() => setTags(tags.filter((item) => item !== tag))}>
            {tag}
            <CloseIcon size={14} />
          </button>
        ))}
        <form onSubmit={add} className="flex items-center gap-2">
          <Input size="sm" value={draft} maxLength={24} placeholder={t("sections.servers.addTag")} aria-label={t("sections.servers.addTag")} onChange={(event) => setDraft(event.target.value)} />
        </form>
      </div>
      <Checkbox label={t("sections.servers.expectedOff")} checked={expectedOff} onChange={(event) => setExpectedOff(event.currentTarget.checked)} />
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      <div>
        <Button size="sm" disabled={!dirty || busy} onClick={() => void save()}>
          {t("sections.servers.saveTags")}
        </Button>
      </div>
    </div>
  );
}
