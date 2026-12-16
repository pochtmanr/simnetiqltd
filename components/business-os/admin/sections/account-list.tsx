"use client";

import { useMemo, useState } from "react";
import { useBosI18n, useBosT } from "@/components/business-os/i18n-provider";
import { AccountActions } from "@/components/business-os/admin/sections/account-actions";
import { AccountDrawer } from "@/components/business-os/admin/sections/account-drawer";
import { Input } from "@/components/business-os/ui/primitives";
import type { AccountRow } from "@/lib/business-os/accounts/types";
import { formatDate } from "@/lib/business-os/workspace/format";

/** Rows shown before "Show more"; a product can have thousands of accounts. */
const PAGE = 50;

/** One product's accounts, newest first, filtered as you type by email, sign-in provider, plan or status. A row opens the account drawer. */
export function AccountList({ project, rows, isOwner = false }: { project: string; rows: AccountRow[]; isOwner?: boolean }) {
  const t = useBosT();
  const { locale } = useBosI18n();
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<AccountRow | null>(null);
  const matched = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((row) => [row.email, row.provider, row.plan, row.status].some((value) => value?.toLowerCase().includes(needle)));
  }, [rows, search]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Input
          size="sm"
          type="search"
          className="max-w-xs"
          value={search}
          placeholder={t("sections.accounts.search")}
          aria-label={t("sections.accounts.search")}
          onChange={(event) => {
            setSearch(event.target.value);
            setShown(PAGE);
          }}
        />
        <span className="bos-caption">{t("sections.accounts.shown", { shown: String(Math.min(shown, matched.length)), total: String(matched.length) })}</span>
      </div>
      {matched.length === 0 ? (
        <p className="bos-caption">{t("sections.accounts.noMatch")}</p>
      ) : (
        <div className="bos-table-wrap">
          <table className="bos-table" aria-label={t("sections.accounts.listTitle")}>
            <thead>
              <tr>
                <th>{t("sections.accounts.colEmail")}</th>
                <th>{t("sections.accounts.colProvider")}</th>
                <th>{t("sections.accounts.colPlan")}</th>
                <th data-align="end">{t("sections.accounts.colJoined")}</th>
                <th data-align="end">{t("sections.accounts.colLastSignIn")}</th>
              </tr>
            </thead>
            <tbody>
              {matched.slice(0, shown).map((row) => (
                <tr key={row.id}>
                  <td className="font-medium break-all">
                    <button type="button" className="bos-link text-left" onClick={() => setOpen(row)}>
                      {row.email ?? row.id}
                    </button>
                  </td>
                  <td>{row.provider ?? "—"}</td>
                  <td>
                    {row.plan ?? "—"}
                    {row.status && row.status !== "active" ? <span className="bos-caption"> · {row.status}</span> : null}
                    {row.billingProvider ? <span className="bos-caption"> · {row.billingProvider}</span> : null}
                  </td>
                  <td data-align="end" className="bos-num">{formatDate(row.createdAt, "—", locale)}</td>
                  <td data-align="end" className="bos-num">{formatDate(row.lastSignInAt, "—", locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {matched.length > shown ? (
        <div>
          <button type="button" className="bos-link text-sm" onClick={() => setShown(shown + PAGE * 4)}>
            {t("sections.accounts.showMore")}
          </button>
        </div>
      ) : null}
      <AccountDrawer
        project={project}
        account={open}
        onClose={() => setOpen(null)}
        actions={isOwner ? (detail, reload) => <AccountActions project={project} detail={detail} onChanged={reload} onDeleted={() => setOpen(null)} /> : undefined}
      />
    </div>
  );
}
