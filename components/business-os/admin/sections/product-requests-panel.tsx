"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { businessPost } from "@/components/business-os/business-post";
import { useBosI18n, useBosT } from "@/components/business-os/i18n-provider";
import { useToast } from "@/components/business-os/ui/overlay";
import { Button, Input, KeyValues, Select } from "@/components/business-os/ui/primitives";
import { GAP_TYPES, REQUEST_STATUSES, type ProductGap, type ProductRequests, type RequestStatus } from "@/lib/business-os/requests/types";
import { formatDate } from "@/lib/business-os/workspace/format";

const ENDPOINT = "/api/business-os/projects/requests";
/** Rows shown before "Show more". */
const PAGE = 30;

/** One gap's row: what is missing, who links to it, demand, triage. */
function GapRow({ gap, project, site, canWrite }: { gap: ProductGap; project: string; site: string; canWrite: boolean }) {
  const t = useBosT();
  const router = useRouter();
  const toast = useToast();
  const [note, setNote] = useState(gap.note ?? "");
  const [busy, setBusy] = useState(false);

  async function send(body: Record<string, unknown>, done: string) {
    setBusy(true);
    const result = await businessPost(ENDPOINT, { project, key: gap.key, ...body });
    setBusy(false);
    if (!result.ok) return toast(t("sections.requests.saveFailed"), "bad");
    toast(done);
    router.refresh();
  }
  const save = (status: RequestStatus) => send({ action: "save", status, note }, t("sections.requests.saved"));
  const title = gap.type === "missing_locale" ? t("sections.requests.taskTranslate", { target: gap.target, locale: gap.locale ?? "" }) : t(`sections.requests.task.${gap.type}`, { target: gap.target });
  const demand = Object.entries(gap.demand).filter(([, n]) => n > 0);

  return (
    <tr>
      <td className="break-all">
        <a className="bos-link" href={`${site}${gap.locale && gap.locale !== "en" ? `/${gap.locale}` : ""}${gap.target}`} target="_blank" rel="noopener noreferrer">
          {gap.target}
        </a>
        <div className="bos-caption">
          {t(`sections.requests.type.${gap.type}`)}
          {gap.locale ? ` · ${gap.locale}` : ""}
        </div>
      </td>
      <td data-align="end" className="bos-num" title={gap.referencedBy.join("\n") || undefined}>
        {gap.refCount}
      </td>
      <td data-align="end" className="bos-num">
        {demand.length ? demand.map(([kind, n]) => `${n} ${t(`sections.requests.kind.${kind}`)}`).join(" · ") : "—"}
      </td>
      <td>
        {canWrite ? (
          <div className="flex flex-col gap-1.5">
            <Select size="sm" aria-label={t("sections.requests.colStatus")} value={gap.status} disabled={busy} onChange={(event) => save(event.target.value as RequestStatus)}>
              {REQUEST_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {t(`sections.requests.status.${status}`)}
                </option>
              ))}
            </Select>
            <Input
              size="sm"
              aria-label={t("sections.requests.note")}
              placeholder={t("sections.requests.note")}
              value={note}
              maxLength={2000}
              disabled={busy}
              onChange={(event) => setNote(event.target.value)}
              onBlur={() => (note !== (gap.note ?? "") ? save(gap.status) : undefined)}
            />
          </div>
        ) : (
          <>
            {t(`sections.requests.status.${gap.status}`)}
            {gap.note ? <div className="bos-caption">{gap.note}</div> : null}
          </>
        )}
      </td>
      <td data-align="end">
        {gap.taskId ? (
          <span className="bos-caption">{t("sections.requests.hasTask")}</span>
        ) : canWrite ? (
          <Button size="sm" disabled={busy} onClick={() => send({ action: "task", title }, t("sections.requests.taskCreated"))}>
            {t("sections.requests.createTask")}
          </Button>
        ) : null}
      </td>
    </tr>
  );
}

function Gaps({ data, project, site, canWrite }: { data: ProductRequests; project: string; site: string; canWrite: boolean }) {
  const t = useBosT();
  const [type, setType] = useState("");
  const [locale, setLocale] = useState("");
  const [status, setStatus] = useState("open");
  const [shown, setShown] = useState(PAGE);
  const locales = useMemo(() => [...new Set(data.gaps.flatMap((gap) => (gap.locale ? [gap.locale] : [])))].sort(), [data.gaps]);
  const matched = data.gaps.filter(
    (gap) =>
      (!type || gap.type === type) &&
      (!locale || gap.locale === locale) &&
      (status === "all" || (status === "open" ? gap.status === "new" || gap.status === "planned" : gap.status === status)),
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select size="sm" aria-label={t("sections.requests.filterType")} value={type} onChange={(event) => (setType(event.target.value), setShown(PAGE))}>
          <option value="">{t("sections.requests.allTypes")}</option>
          {GAP_TYPES.map((item) => (
            <option key={item} value={item}>
              {t(`sections.requests.type.${item}`)}
            </option>
          ))}
        </Select>
        <Select size="sm" aria-label={t("sections.requests.filterLocale")} value={locale} onChange={(event) => (setLocale(event.target.value), setShown(PAGE))}>
          <option value="">{t("sections.requests.allLocales")}</option>
          {locales.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </Select>
        <Select size="sm" aria-label={t("sections.requests.colStatus")} value={status} onChange={(event) => (setStatus(event.target.value), setShown(PAGE))}>
          <option value="open">{t("sections.requests.openOnly")}</option>
          <option value="all">{t("sections.requests.allStatuses")}</option>
          {REQUEST_STATUSES.map((item) => (
            <option key={item} value={item}>
              {t(`sections.requests.status.${item}`)}
            </option>
          ))}
        </Select>
        <span className="bos-caption">{t("sections.requests.shown", { shown: String(Math.min(shown, matched.length)), total: String(matched.length) })}</span>
      </div>
      {matched.length === 0 ? (
        <p className="bos-caption">{t("sections.requests.noGaps")}</p>
      ) : (
        <div className="bos-table-wrap">
          <table className="bos-table" aria-label={t("sections.requests.gaps")}>
            <thead>
              <tr>
                <th>{t("sections.requests.colTarget")}</th>
                <th data-align="end">{t("sections.requests.colRefs")}</th>
                <th data-align="end">{t("sections.requests.colDemand")}</th>
                <th>{t("sections.requests.colStatus")}</th>
                <th data-align="end" />
              </tr>
            </thead>
            <tbody>
              {matched.slice(0, shown).map((gap) => (
                <GapRow key={`${gap.key}|${gap.status}|${gap.note ?? ""}|${gap.taskId ?? ""}`} gap={gap} project={project} site={site} canWrite={canWrite} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {matched.length > shown ? (
        <div>
          <button type="button" className="bos-link text-sm" onClick={() => setShown(shown + PAGE * 4)}>
            {t("sections.requests.showMore")}
          </button>
        </div>
      ) : null}
      <p className="bos-caption">{t("sections.requests.gapsNote")}</p>
    </div>
  );
}

function Inbox({ data, project, canWrite }: { data: ProductRequests; project: string; canWrite: boolean }) {
  const t = useBosT();
  const { locale } = useBosI18n();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const counts = data.inbox.counts;
  const n = (key: string) => String(counts[key] ?? 0);

  async function markRead() {
    setBusy(true);
    const result = await businessPost(ENDPOINT, { project, action: "read" });
    setBusy(false);
    if (!result.ok) return toast(t("sections.requests.saveFailed"), "bad");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-3">
      <KeyValues
        rows={[
          [t("sections.requests.source.contact"), n("contact")],
          [t("sections.requests.source.signup"), n("signups")],
          [t("sections.requests.source.newsletter"), t("sections.requests.newsletterValue", { active: n("newsletter_active"), gone: n("newsletter_unsubscribed") })],
          [t("sections.requests.source.request"), n("requests")],
        ]}
      />
      <div className="flex flex-wrap items-center gap-3">
        <span className="bos-caption">{t("sections.requests.unread", { n: String(data.inbox.unread) })}</span>
        {canWrite && data.inbox.unread > 0 ? (
          <Button size="sm" disabled={busy} onClick={markRead}>
            {t("sections.requests.markRead")}
          </Button>
        ) : null}
      </div>
      {data.inbox.rows.length === 0 ? (
        <p className="bos-caption">{t("sections.requests.inboxEmpty")}</p>
      ) : (
        <div className="bos-table-wrap">
          <table className="bos-table" aria-label={t("sections.requests.inbox")}>
            <thead>
              <tr>
                <th>{t("sections.requests.colDate")}</th>
                <th>{t("sections.requests.colSource")}</th>
                <th>{t("sections.requests.colFrom")}</th>
                <th>{t("sections.requests.colMessage")}</th>
              </tr>
            </thead>
            <tbody>
              {data.inbox.rows.map((row) => {
                const fresh = !data.inbox.readAt || row.createdAt > data.inbox.readAt;
                return (
                  <tr key={`${row.source}:${row.id}`}>
                    <td className="bos-num whitespace-nowrap">
                      {formatDate(row.createdAt, "—", locale)}
                      {fresh ? <span className="bos-caption"> · {t("sections.requests.new")}</span> : null}
                    </td>
                    <td>{t(`sections.requests.sourceOne.${row.source}`)}</td>
                    <td className="break-all">
                      {row.name ? <div>{row.name}</div> : null}
                      {row.email ? (
                        <a className="bos-link" href={`mailto:${row.email}`}>
                          {row.email}
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="whitespace-pre-wrap">
                      {row.message ?? row.topic ?? (row.unsubscribedAt ? t("sections.requests.unsubscribed") : "—")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** The Requests card body: a Gaps tab and an Inbox tab. Writers triage gaps, create tasks and mark the inbox read. */
export function ProductRequestsPanel({ project, site, data, canWrite }: { project: string; site: string; data: ProductRequests; canWrite: boolean }) {
  const t = useBosT();
  const [tab, setTab] = useState<"gaps" | "inbox">("gaps");
  return (
    <div className="flex flex-col gap-4">
      <div className="bos-seg self-start" role="tablist" aria-label={t("sections.requests.title")}>
        <button type="button" role="tab" className="bos-seg__item" aria-selected={tab === "gaps"} onClick={() => setTab("gaps")}>
          {t("sections.requests.gaps")}
        </button>
        <button type="button" role="tab" className="bos-seg__item" aria-selected={tab === "inbox"} onClick={() => setTab("inbox")}>
          {data.inbox.unread > 0 ? t("sections.requests.inboxUnread", { n: String(data.inbox.unread) }) : t("sections.requests.inbox")}
        </button>
      </div>
      {tab === "gaps" ? <Gaps data={data} project={project} site={site} canWrite={canWrite} /> : <Inbox data={data} project={project} canWrite={canWrite} />}
    </div>
  );
}
