"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Amount } from "@/components/business-os/admin/parts";
import { businessPost, explainFinanceError, resultRecord } from "@/components/business-os/business-post";
import { DataTable, type TableColumn } from "@/components/business-os/ui/data-table";
import { SearchIcon, TrashIcon } from "@/components/business-os/ui/icons";
import { useToast } from "@/components/business-os/ui/overlay";
import { Button, Field, Input, Select, StatusPill } from "@/components/business-os/ui/primitives";
import { useBosLocale, useBosT } from "@/components/business-os/i18n-provider";
import { BANK_CATEGORIES, bankCategory, bankCategoryLabel } from "@/lib/business-os/bank/categories";
import type { BankAccount, BankRule, BankTransaction } from "@/lib/business-os/bank/load";
import { formatShortDate, humanize } from "@/lib/business-os/workspace/format";

/* ---------- Connection ---------- */

export function RevolutConnect({ connected, label }: { connected: boolean; label: string }) {
  const t = useBosT();
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function connect() {
    setBusy(true);
    const started = await businessPost("/api/business-os/providers/revolut/connect", {});
    const url = resultRecord(started.payload)?.url;
    if (!started.ok || typeof url !== "string") {
      setBusy(false);
      toast(explainFinanceError(started.payload), "bad");
      return;
    }
    window.location.href = url;
  }

  async function disconnect() {
    if (!window.confirm(t("tables.disconnectConfirm"))) return;
    setBusy(true);
    const done = await businessPost("/api/business-os/providers/revolut/disconnect", {});
    setBusy(false);
    if (!done.ok) {
      toast(explainFinanceError(done.payload), "bad");
      return;
    }
    toast(t("tables.disconnected"));
    router.refresh();
  }

  return connected ? (
    <Button size="sm" variant="ghost" onClick={disconnect} disabled={busy}>
      {t("tables.disconnect")}
    </Button>
  ) : (
    <Button size="sm" variant="primary" onClick={connect} disabled={busy}>
      {busy ? t("tables.openingRevolut") : label}
    </Button>
  );
}

/* ---------- Category picker ---------- */

function CategorySelect({ row, canWrite }: { row: BankTransaction; canWrite: boolean }) {
  const t = useBosT();
  const toast = useToast();
  const router = useRouter();
  const [value, setValue] = useState(row.category ?? "");
  const known = BANK_CATEGORIES.some((item) => item.slug === value);

  if (!canWrite)
    return (
      <span>
        {row.category ? bankCategoryLabel(row.category, t) : <span className="text-[var(--color-text-dim)]">{t("sections.bank.uncategorised")}</span>}
      </span>
    );

  async function change(next: string) {
    const previous = value;
    setValue(next);
    const saved = await businessPost("/api/business-os/bank/category", { id: row.id, category: next || null });
    if (!saved.ok) {
      setValue(previous);
      toast(explainFinanceError(saved.payload), "bad");
      return;
    }
    router.refresh();
  }

  return (
    <Select
      size="sm"
      aria-label={t("tables.categoryFor")}
      value={value}
      onChange={(event) => change(event.target.value)}
      onClick={(event) => event.stopPropagation()}
      title={row.categorySource === "rule" ? t("tables.setByRule") : row.categorySource === "manual" ? t("tables.setByHand") : undefined}
      data-source={row.categorySource ?? undefined}
    >
      <option value="">{t("sections.bank.uncategorised")}</option>
      {!known && value ? <option value={value}>{bankCategoryLabel(value, t)}</option> : null}
      {(["in", "out", "transfer"] as const).map((flow) => (
        <optgroup key={flow} label={flow === "in" ? t("tables.flowIn") : flow === "out" ? t("tables.flowOut") : t("tables.flowTransfer")}>
          {BANK_CATEGORIES.filter((item) => item.flow === flow).map((item) => (
            <option key={item.slug} value={item.slug}>
              {bankCategoryLabel(item.slug, t)}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}

/* ---------- Transactions ---------- */

const STATE_TONE: Record<string, "ok" | "warn" | "bad" | "muted"> = { completed: "ok", pending: "warn", created: "warn", declined: "bad", failed: "bad", reverted: "bad" };

export function BankTransactionsTable({ rows, accounts, canWrite }: { rows: BankTransaction[]; accounts: BankAccount[]; canWrite: boolean }) {
  const t = useBosT();
  const locale = useBosLocale();
  const [search, setSearch] = useState("");
  const [account, setAccount] = useState("");
  const [category, setCategory] = useState("");
  const accountName = useMemo(() => new Map(accounts.map((item) => [item.id, item.name ?? item.currency])), [accounts]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (account && row.accountId !== account) return false;
      if (category === "__none" ? row.category !== null : category && row.category !== category) return false;
      if (!needle) return true;
      return [row.counterparty, row.description, row.reference, row.amount].some((value) => value?.toLowerCase().includes(needle));
    });
  }, [rows, search, account, category]);

  const columns: TableColumn<BankTransaction>[] = [
    { id: "date", header: t("tables.colDate"), cell: (row) => formatShortDate(row.createdAt, locale), sortValue: (row) => row.createdAt },
    {
      id: "who",
      header: t("tables.colCounterparty"),
      cell: (row) => (
        <span className="flex min-w-0 max-w-[26rem] flex-col">
          <span className="truncate font-medium" title={row.counterparty ?? row.description ?? undefined}>
            {row.counterparty ?? row.description ?? humanize(row.kind)}
          </span>
          {row.counterparty && row.description ? (
            <span className="bos-caption truncate" title={row.description}>
              {row.description}
            </span>
          ) : null}
        </span>
      ),
      sortValue: (row) => (row.counterparty ?? row.description ?? "").toLowerCase(),
    },
    { id: "account", header: t("tables.colAccount"), cell: (row) => accountName.get(row.accountId) ?? "—", wide: true },
    { id: "category", header: t("tables.colCategory"), cell: (row) => <CategorySelect key={`${row.id}-${row.category}`} row={row} canWrite={canWrite} />, sortValue: (row) => row.category ?? "" },
    {
      id: "state",
      header: t("tables.colState"),
      cell: (row) => (row.state === "completed" ? null : <StatusPill tone={STATE_TONE[row.state] ?? "muted"} label={humanize(row.state)} compact />),
      wide: true,
    },
    { id: "amount", header: t("tables.colAmount"), align: "end", cell: (row) => <Amount t={t} amount={row.amount} currency={row.currency} />, sortValue: (row) => Number(row.amount) },
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="bos-bank-filters">
        <label className="bos-bank-search">
          <SearchIcon size={16} />
          <Input size="sm" type="search" placeholder={t("tables.bankSearch")} value={search} onChange={(event) => setSearch(event.target.value)} aria-label={t("tables.bankSearchAria")} />
        </label>
        <Select size="sm" value={account} onChange={(event) => setAccount(event.target.value)} aria-label={t("tables.colAccount")}>
          <option value="">{t("tables.allAccounts")}</option>
          {accounts.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name ?? item.currency} · {item.currency}
            </option>
          ))}
        </Select>
        <Select size="sm" value={category} onChange={(event) => setCategory(event.target.value)} aria-label={t("tables.colCategory")}>
          <option value="">{t("tables.allCategories")}</option>
          <option value="__none">{t("sections.bank.uncategorised")}</option>
          {BANK_CATEGORIES.map((item) => (
            <option key={item.slug} value={item.slug}>
              {bankCategoryLabel(item.slug, t)}
            </option>
          ))}
        </Select>
      </div>
      <DataTable
        rows={filtered}
        columns={columns}
        rowKey={(row) => row.id}
        label={t("tables.bankLabel")}
        initialSort={{ id: "date", desc: true }}
        pageSize={50}
        empty={rows.length === 0 ? t("tables.noTxPeriod") : t("tables.noTxMatch")}
        mobileRow={(row) => ({
          title: row.counterparty ?? row.description ?? humanize(row.kind),
          amount: <Amount amount={row.amount} currency={row.currency} />,
          caption: `${formatShortDate(row.createdAt, locale)} · ${bankCategoryLabel(row.category, t)}${row.state === "completed" ? "" : ` · ${humanize(row.state)}`}`,
        })}
      />
    </div>
  );
}

/* ---------- Rules ---------- */

export function BankRules({ rules, canWrite }: { rules: BankRule[]; canWrite: boolean }) {
  const t = useBosT();
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    const saved = await businessPost("/api/business-os/bank/rules", { match: String(form.get("match") ?? ""), category: String(form.get("category") ?? "") });
    setBusy(false);
    if (!saved.ok) {
      toast(saved.payload.error === "rule_invalid" ? t("tables.ruleInvalid") : explainFinanceError(saved.payload), "bad");
      return;
    }
    const applied = Number(resultRecord(saved.payload)?.applied ?? 0);
    toast(applied > 0 ? t("tables.ruleSavedApplied", { n: applied }) : t("tables.ruleSaved"));
    (event.target as HTMLFormElement).reset();
    router.refresh();
  }

  async function remove(id: string) {
    const removed = await businessPost("/api/business-os/bank/rules", { delete: id });
    if (!removed.ok) {
      toast(explainFinanceError(removed.payload), "bad");
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-col">
      {rules.length === 0 ? (
        <p className="bos-caption px-4 py-3 md:px-5">{t("tables.rulesEmpty")}</p>
      ) : (
        <ul className="bos-rows">
          {rules.map((rule) => (
            <li key={rule.id} className="bos-row">
              <span className="bos-row__main">
                <span className="bos-row__title">{`“${rule.match}”`}</span>
                <span className="bos-caption">→ {bankCategoryLabel(rule.category, t)}</span>
              </span>
              {canWrite ? (
                <Button size="sm" variant="ghost" iconOnly aria-label={t("tables.deleteRule", { match: rule.match })} onClick={() => remove(rule.id)}>
                  <TrashIcon size={16} />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canWrite ? (
        <form onSubmit={add} className="bos-bank-rule-form">
          <Field label={t("tables.ruleMatchLabel")} htmlFor="rule-match">
            <Input id="rule-match" name="match" size="sm" required minLength={2} maxLength={80} placeholder="e.g. azure" />
          </Field>
          <Field label={t("tables.ruleCategoryLabel")} htmlFor="rule-category">
            <Select id="rule-category" name="category" size="sm" required defaultValue="">
              <option value="" disabled>
                {t("tables.choose")}
              </option>
              {BANK_CATEGORIES.map((item) => (
                <option key={item.slug} value={item.slug}>
                  {bankCategoryLabel(item.slug, t)}
                </option>
              ))}
            </Select>
          </Field>
          <Button type="submit" size="sm" disabled={busy}>
            {t("tables.addRule")}
          </Button>
        </form>
      ) : null}
    </div>
  );
}
