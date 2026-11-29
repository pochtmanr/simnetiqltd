"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Amount } from "@/components/business-os/admin/parts";
import { useBosLocale, useBosT } from "@/components/business-os/i18n-provider";
import { businessPost, explainFinanceError } from "@/components/business-os/business-post";
import { DataTable, type TableColumn } from "@/components/business-os/ui/data-table";
import { ExpenseIcon, SalesIcon } from "@/components/business-os/ui/icons";
import { Sheet, useToast } from "@/components/business-os/ui/overlay";
import { Button, EmptyState, Field, Input, KeyValues, MoneyInput, Notice, StatusPill } from "@/components/business-os/ui/primitives";
import { formatDate, formatDateTime, formatMoney, formatShortDate, humanize } from "@/lib/business-os/workspace/format";
import type { ExpenseRow, ObservationRow } from "@/lib/business-os/workspace/load";

type Projects = { slug: string; name: string }[];

/* ---------- Sales ---------- */

export function SalesTable({ rows, projects }: { rows: ObservationRow[]; projects: Projects }) {
  const t = useBosT();
  const locale = useBosLocale();
  const [open, setOpen] = useState<ObservationRow | null>(null);
  const name = (slug: string | null) => projects.find((project) => project.slug === slug)?.name ?? slug ?? t("tables.unknownProject");
  const columns = useMemo<TableColumn<ObservationRow>[]>(
    () => [
      { id: "date", header: t("tables.colDate"), cell: (row) => formatDateTime(row.occurredAt, "—", locale), sortValue: (row) => row.occurredAt },
      { id: "type", header: t("tables.colType"), cell: (row) => humanize(row.recordType), sortValue: (row) => row.recordType },
      { id: "project", header: t("tables.colProject"), cell: (row) => name(row.projectSlug), sortValue: (row) => row.projectSlug },
      { id: "channel", header: t("tables.colChannel"), cell: (row) => humanize(row.store ?? row.channel ?? row.source) || "—", sortValue: (row) => row.store ?? row.channel, wide: true },
      { id: "status", header: t("tables.colStatus"), cell: (row) => <StatusPill t={t} status={row.quality === "actual" ? row.status : row.quality} label={row.quality === "actual" ? humanize(row.status) : undefined} /> },
      { id: "amount", header: t("tables.colAmount"), align: "end", cell: (row) => <Amount t={t} amount={row.amount} currency={row.currency} />, sortValue: (row) => (row.amount === null ? null : Number(row.amount)) },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projects, t, locale],
  );
  return (
    <>
      <DataTable
        label={t("tables.salesLabel")}
        rows={rows}
        columns={columns}
        rowKey={(row) => row.id}
        initialSort={{ id: "date", desc: true }}
        onRowClick={setOpen}
        mobileRow={(row) => ({
          title: humanize(row.recordType),
          amount: <Amount amount={row.amount} currency={row.currency} />,
          caption: `${formatShortDate(row.occurredAt, locale)} · ${name(row.projectSlug)}`,
          badge: row.quality !== "actual" ? <StatusPill t={t} status={row.quality} /> : null,
        })}
        empty={
          <EmptyState icon={<SalesIcon />} title={t("tables.salesEmptyTitle")}>
            {t("tables.salesEmptyBody")}
          </EmptyState>
        }
      />
      <Sheet open={open !== null} onClose={() => setOpen(null)} title={open ? humanize(open.recordType) : ""}>
        {open ? (
          <div className="flex flex-col gap-6">
            <p className="bos-kpi__value">
              <Amount t={t} amount={open.amount} currency={open.currency} />
            </p>
            {open.amountReason ? <Notice>{humanize(open.amountReason)}</Notice> : null}
            <KeyValues
              rows={[
                [t("tables.occurred"), formatDateTime(open.occurredAt, "—", locale)],
                [t("tables.colProject"), name(open.projectSlug)],
                [t("tables.colStatus"), humanize(open.status)],
                [t("tables.quality"), humanize(open.quality)],
                [t("tables.source"), humanize(open.source) || t("tables.unspecified")],
                [t("tables.colChannel"), humanize(open.channel) || t("tables.unspecified")],
                [t("tables.store"), humanize(open.store) || t("tables.unspecified")],
                [t("tables.processor"), humanize(open.processor) || t("tables.unspecified")],
                [t("tables.postingRole"), humanize(open.postingRole)],
                [t("tables.revision"), `${open.revision}${open.supersedesRevision ? ` (${t("tables.replaces")} ${open.supersedesRevision})` : ""}`],
                [t("tables.formula"), <span key="f" className="bos-mono">{open.formulaVersion}</span>],
              ]}
            />
            {open.components.length > 0 ? (
              <div className="flex flex-col gap-2">
                <h3 className="bos-h3">{t("tables.components")}</h3>
                <div className="bos-card overflow-hidden">
                  <table className="bos-table">
                    <thead>
                      <tr>
                        <th>{t("tables.colComponent")}</th>
                        <th data-align="end">{t("tables.colAmount")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {open.components.map((component) => (
                        <tr key={component.componentId}>
                          <td>
                            {humanize(component.componentType)}
                            <span className="bos-caption block">
                              {humanize(component.quality)} · {humanize(component.postingRole)}
                              {component.reason ? ` · ${humanize(component.reason)}` : ""}
                            </span>
                          </td>
                          <td data-align="end">
                            <Amount t={t} amount={component.amount} currency={component.currency} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </Sheet>
    </>
  );
}

/* ---------- Drill ---------- */

export function DrillTable({ records }: { records: Record<string, unknown>[] }) {
  const t = useBosT();
  const columns = useMemo<TableColumn<Record<string, unknown>>[]>(
    () => [
      { id: "type", header: t("tables.colRecord"), cell: (row) => humanize(String(row.record_type ?? "record")), sortValue: (row) => String(row.record_type ?? "") },
      { id: "revision", header: t("tables.revision"), cell: (row) => String(row.revision ?? "—"), wide: true },
      { id: "formula", header: t("tables.formula"), cell: (row) => <span className="bos-mono">{String(row.formula_version ?? "—")}</span>, wide: true },
      {
        id: "amount",
        header: t("tables.colAmount"),
        align: "end",
        cell: (row) => <Amount t={t} amount={typeof row.original_amount === "string" ? row.original_amount : null} currency={typeof row.original_currency === "string" ? row.original_currency : null} />,
        sortValue: (row) => (typeof row.original_amount === "string" ? Number(row.original_amount) : null),
      },
    ],
    [t],
  );
  return (
    <DataTable
      label={t("tables.drillLabel")}
      rows={records}
      columns={columns}
      rowKey={(row) => String(row.observation_id ?? JSON.stringify(row))}
      mobileRow={(row) => ({
        title: humanize(String(row.record_type ?? "record")),
        amount: <Amount t={t} amount={typeof row.original_amount === "string" ? row.original_amount : null} currency={typeof row.original_currency === "string" ? row.original_currency : null} />,
        caption: `${t("tables.revision")} ${String(row.revision ?? "—")}`,
      })}
      empty={<EmptyState title={t("tables.drillEmpty")} />}
    />
  );
}

/* ---------- Expenses ---------- */

export function ExpensesTable({ rows, projects, canWrite }: { rows: ExpenseRow[]; projects: Projects; canWrite: boolean }) {
  const t = useBosT();
  const locale = useBosLocale();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = rows.find((row) => row.id === openId) ?? null;
  const projectName = (slug: string | null) => projects.find((project) => project.slug === slug)?.name ?? slug;
  const owner = (row: ExpenseRow) => (row.sourceOwner === "simnetiq" ? (projectName(row.projectSlug) ?? t("tables.shared")) : (projectName(row.projectSlug) ?? t("tables.sourceProject")));
  const date = (row: ExpenseRow) => row.serviceOn ?? row.paidOn ?? row.dueOn;
  const columns = useMemo<TableColumn<ExpenseRow>[]>(
    () => [
      { id: "date", header: t("tables.colDate"), cell: (row) => formatDate(date(row), "—", locale), sortValue: (row) => date(row) },
      { id: "vendor", header: t("tables.colVendor"), cell: (row) => row.vendor ?? <span className="text-[var(--color-text-dim)]">{t("tables.noVendor")}</span>, sortValue: (row) => row.vendor },
      { id: "kind", header: t("tables.colKind"), cell: (row) => humanize(row.workflowKind), wide: true },
      { id: "owner", header: t("tables.colOwner"), cell: (row) => owner(row), sortValue: (row) => owner(row) },
      { id: "status", header: t("tables.colStatus"), cell: (row) => <StatusPill t={t} status={row.status} /> },
      { id: "amount", header: t("tables.colAmount"), align: "end", cell: (row) => <Amount t={t} amount={row.amount} currency={row.currency} />, sortValue: (row) => (row.amount === null ? null : Number(row.amount)) },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projects, t, locale],
  );
  return (
    <>
      <DataTable
        label={t("tables.expensesLabel")}
        rows={rows}
        columns={columns}
        rowKey={(row) => row.id}
        initialSort={{ id: "date", desc: true }}
        onRowClick={(row) => setOpenId(row.id)}
        mobileRow={(row) => ({
          title: row.vendor ?? humanize(row.workflowKind),
          amount: <Amount amount={row.amount} currency={row.currency} />,
          caption: `${formatShortDate(date(row), locale)} · ${owner(row)}`,
          badge: <StatusPill t={t} status={row.status} />,
        })}
        empty={
          <EmptyState icon={<ExpenseIcon />} title={t("tables.expensesEmptyTitle")}>
            {t("tables.expensesEmptyBody")}
          </EmptyState>
        }
      />
      <Sheet open={open !== null} onClose={() => setOpenId(null)} title={open?.vendor ?? (open ? humanize(open.workflowKind) : "")}>
        {open ? <ExpenseDetail expense={open} projects={projects} canWrite={canWrite} onDone={() => setOpenId(null)} t={t} locale={locale} /> : null}
      </Sheet>
    </>
  );
}

function ExpenseDetail({
  expense,
  projects,
  canWrite,
  onDone,
  t,
  locale,
}: {
  expense: ExpenseRow;
  projects: Projects;
  canWrite: boolean;
  onDone: () => void;
  t: ReturnType<typeof useBosT>;
  locale: ReturnType<typeof useBosLocale>;
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <p className="bos-kpi__value">
          <Amount t={t} amount={expense.amount} currency={expense.currency} />
        </p>
        <StatusPill t={t} status={expense.status} />
      </div>
      <KeyValues
        rows={[
          [t("tables.kind"), humanize(expense.workflowKind)],
          [t("tables.owner"), expense.sourceOwner === "simnetiq" ? t("tables.central") : (expense.projectSlug ?? t("tables.sourceProject"))],
          [t("tables.serviceDate"), formatDate(expense.serviceOn, t("tables.unset"), locale)],
          [t("tables.due"), formatDate(expense.dueOn, t("tables.unset"), locale)],
          [t("tables.paid"), formatDate(expense.paidOn, t("tables.unset"), locale)],
          [t("tables.tax"), expense.taxAmount === null ? "—" : <Amount t={t} key="tax" amount={expense.taxAmount} currency={expense.currency} />],
        ]}
      />
      {expense.allocations.length > 0 ? (
        <div className="flex flex-col gap-2">
          <h3 className="bos-h3">{t("tables.allocation")}</h3>
          <KeyValues rows={expense.allocations.map((allocation) => [projects.find((project) => project.slug === allocation.projectSlug)?.name ?? allocation.projectSlug ?? t("tables.colProject"), <Amount t={t} key={allocation.id} amount={allocation.amount} currency={expense.currency} />])} />
        </div>
      ) : null}
      {expense.sourceOwner === "project" ? (
        <Notice>{t("tables.sourceOwnedNotice")}</Notice>
      ) : canWrite ? (
        <ExpenseActionsPanel expense={expense} projects={projects} onDone={onDone} t={t} />
      ) : (
        <Notice>{t("tables.viewOnlyNotice")}</Notice>
      )}
    </div>
  );
}

function ExpenseActionsPanel({ expense, projects, onDone, t }: { expense: ExpenseRow; projects: Projects; onDone: () => void; t: ReturnType<typeof useBosT> }) {
  const router = useRouter();
  const toast = useToast();
  const [confirm, setConfirm] = useState<"post" | "reverse" | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [split, setSplit] = useState<Record<string, string>>({});
  const amountText = expense.amount ?? "";

  async function run(path: string, body: Record<string, unknown>, success: string) {
    setPending(true);
    setError(null);
    const result = await businessPost(path, body);
    setPending(false);
    if (!result.ok) {
      setError(explainFinanceError(result.payload));
      return false;
    }
    toast(success);
    setConfirm(null);
    onDone();
    router.refresh();
    return true;
  }

  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await run(
      "/api/business-os/finance/drafts/update",
      { expenseId: expense.id, amount: String(form.get("amount") ?? "").trim().replace(",", "."), currency: expense.currency, vendor: String(form.get("vendor") ?? "") },
      t("tables.draftUpdated"),
    );
  }

  async function reverse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!expense.postedEntryId) return;
    const form = new FormData(event.currentTarget);
    await run("/api/business-os/finance/entries/reverse", { entryId: expense.postedEntryId, reason: String(form.get("reason") ?? "") }, t("tables.reversalRecorded"));
  }

  const allocated = Object.values(split).reduce((sum, value) => sum + (Number(value.replace(",", ".")) || 0), 0);
  const total = Number(amountText) || 0;
  const remaining = Math.round((total - allocated) * 100) / 100;

  async function allocate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!expense.currency) return;
    const allocations = Object.entries(split).flatMap(([projectSlug, amount]) => (amount.trim() ? [{ projectSlug, amount: amount.trim().replace(",", ".") }] : []));
    await run("/api/business-os/finance/allocations", { expenseId: expense.id, currency: expense.currency, allocations }, t("tables.saveAllocation"));
  }

  function splitEvenly() {
    if (!total || projects.length === 0) return;
    const cents = Math.round(total * 100);
    const share = Math.floor(cents / projects.length);
    const next: Record<string, string> = {};
    projects.forEach((project, index) => {
      const value = index === projects.length - 1 ? cents - share * (projects.length - 1) : share;
      next[project.slug] = (value / 100).toFixed(2);
    });
    setSplit(next);
  }

  return (
    <div className="flex flex-col gap-6">
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {expense.status === "draft" ? (
        <form onSubmit={update} className="bos-form">
          <h3 className="bos-h3">{t("tables.editDraft")}</h3>
          <Field label={t("tables.colAmount")} htmlFor="draft-amount">
            <MoneyInput id="draft-amount" name="amount" currency={expense.currency ?? undefined} defaultValue={amountText} required />
          </Field>
          <Field label={t("tables.colVendor")} htmlFor="draft-vendor">
            <Input id="draft-vendor" name="vendor" defaultValue={expense.vendor ?? ""} />
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="submit" disabled={pending}>
              {t("tables.saveChanges")}
            </Button>
            <Button variant="primary" onClick={() => setConfirm("post")} disabled={pending}>
              {t("tables.post")}
            </Button>
          </div>
        </form>
      ) : null}
      {expense.status === "posted" && expense.workflowKind === "expense" ? (
        <form onSubmit={allocate} className="bos-form">
          <div className="flex items-center justify-between gap-2">
            <h3 className="bos-h3">{t("tables.sharedAllocation")}</h3>
            <Button size="sm" variant="ghost" onClick={splitEvenly}>
              {t("tables.splitEvenly")}
            </Button>
          </div>
          {projects.map((project) => (
            <Field key={project.slug} label={project.name} htmlFor={`alloc-${project.slug}`}>
              <div className="bos-affix">
                <span className="bos-affix__text">{expense.currency ?? "—"}</span>
                <input
                  id={`alloc-${project.slug}`}
                  className="bos-input bos-money"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={split[project.slug] ?? ""}
                  onChange={(event) => setSplit((current) => ({ ...current, [project.slug]: event.target.value }))}
                />
              </div>
            </Field>
          ))}
          <p className="bos-caption" aria-live="polite" data-tone={remaining < 0 ? "bad" : undefined}>
            {remaining === 0
              ? t("tables.fullyAllocated")
              : remaining > 0
                ? t("tables.leftToAllocate", { amount: remaining.toFixed(2), currency: expense.currency ?? "" })
                : t("tables.overAllocated", { amount: Math.abs(remaining).toFixed(2), currency: expense.currency ?? "" })}
          </p>
          <div className="flex justify-end">
            <Button type="submit" disabled={pending || allocated === 0 || remaining < 0}>
              {t("tables.saveAllocation")}
            </Button>
          </div>
        </form>
      ) : null}
      {expense.status === "posted" && expense.postedEntryId ? (
        <div className="flex flex-col gap-2 border-t border-[var(--color-border)] pt-4">
          <h3 className="bos-h3">{t("tables.correctTitle")}</h3>
          <p className="bos-caption">{t("tables.correctHint")}</p>
          <Button variant="danger" className="self-start" onClick={() => setConfirm("reverse")}>
            {t("tables.reverseBtn")}
          </Button>
        </div>
      ) : null}

      <Sheet open={confirm === "post"} onClose={() => setConfirm(null)} title={t("tables.postTitle")} kind="dialog">
        <div className="flex flex-col gap-4">
          <p className="bos-body">
            {t("tables.postBody", { amount: formatMoney(expense.amount, expense.currency, t) })}
          </p>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setConfirm(null)}>{t("common.cancel")}</Button>
            <Button variant="primary" disabled={pending} onClick={() => run("/api/business-os/finance/drafts/post", { expenseId: expense.id }, t("tables.posted"))}>
              {pending ? t("tables.posting") : t("tables.post")}
            </Button>
          </div>
        </div>
      </Sheet>
      <Sheet open={confirm === "reverse"} onClose={() => setConfirm(null)} title={t("tables.reverseTitle")} kind="dialog">
        <form onSubmit={reverse} className="bos-form">
          <Field label={t("tables.correctionReason")} htmlFor="reverse-reason" hint={t("tables.correctionHint")}>
            <Input id="reverse-reason" name="reason" required autoFocus />
          </Field>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setConfirm(null)}>{t("common.cancel")}</Button>
            <Button type="submit" variant="danger" disabled={pending}>
              {pending ? t("tables.reversing") : (
                <>
                  {t("tables.reverse")} <Amount t={t} amount={expense.amount} currency={expense.currency} />
                </>
              )}
            </Button>
          </div>
        </form>
      </Sheet>
    </div>
  );
}

/* ---------- Generic dataset rows ---------- */

export function GenericTable({ columns, rows, label }: { columns: string[]; rows: Record<string, string>[]; label: string }) {
  const t = useBosT();
  const defs = useMemo<TableColumn<Record<string, string>>[]>(
    () =>
      columns.map((key) => ({
        id: key,
        header: humanize(key),
        cell: (row) => row[key],
        sortValue: (row) => {
          const value = row[key];
          return value !== undefined && value !== "—" && Number.isFinite(Number(value)) ? Number(value) : value;
        },
        align: rows.every((row) => row[key] === "—" || Number.isFinite(Number(row[key]))) ? ("end" as const) : undefined,
      })),
    [columns, rows],
  );
  const keyed = useMemo<Record<string, string>[]>(() => rows.map((row, index) => ({ ...row, __key: String(index) })), [rows]);
  return (
    <DataTable
      label={label}
      rows={keyed}
      columns={defs}
      rowKey={(row) => row.__key}
      pageSize={20}
      mobileRow={(row) => ({
        title: row[columns[0] ?? ""] ?? "Row",
        amount: columns[1] ? row[columns[1]] : undefined,
        caption: columns
          .slice(2, 5)
          .map((key) => `${humanize(key)} ${row[key]}`)
          .join(" · "),
      })}
      empty={<EmptyState title={t("tables.genericEmpty")} />}
    />
  );
}
