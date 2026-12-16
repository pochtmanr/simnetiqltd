"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useBosI18n, useBosT } from "@/components/business-os/i18n-provider";
import { Sheet } from "@/components/business-os/ui/overlay";
import { KeyValues, Notice, Skeleton } from "@/components/business-os/ui/primitives";
import type { AccountDetail } from "@/lib/business-os/accounts/detail";
import type { AccountRow } from "@/lib/business-os/accounts/types";
import { digitSeparator, formatDate, formatDateTime, formatMoney, groupDigits } from "@/lib/business-os/workspace/format";

type State = { id: string; detail: AccountDetail } | { id: string; error: string } | null;

/**
 * One product account, asked of the product live when the drawer opens; nothing is stored.
 * `actions` is the place for owner actions on the account (grant a plan, reset the quota, delete):
 * it renders in the drawer's footer and gets the loaded detail and `reload`, which asks the product again.
 */
export function AccountDrawer({
  project,
  account,
  onClose,
  actions,
}: {
  project: string;
  account: AccountRow | null;
  onClose: () => void;
  actions?: (detail: AccountDetail, reload: () => void) => ReactNode;
}) {
  const t = useBosT();
  const { locale } = useBosI18n();
  const [state, setState] = useState<State>(null);
  const [version, setVersion] = useState(0);
  const id = account?.id ?? null;

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    fetch(`/api/business-os/accounts/${encodeURIComponent(project)}/${encodeURIComponent(id)}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { result?: AccountDetail; error?: string } | null;
        setState(response.ok && body?.result ? { id, detail: body.result } : { id, error: body?.error ?? "source_unavailable" });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ id, error: "source_unavailable" });
      });
    return () => controller.abort();
  }, [project, id, version]);

  const current = state && state.id === id ? state : null;
  const detail = current && "detail" in current ? current.detail : null;
  const number = (value: number | null) => (value === null ? "—" : groupDigits(String(value), digitSeparator(t)));
  const date = (value: string | null) => formatDate(value, "—", locale);
  const errorPath = current && "error" in current ? `sections.accountDetail.error.${current.error}` : null;
  const errorText = errorPath ? (t(errorPath) === errorPath ? t("sections.accountDetail.error.source_unavailable") : t(errorPath)) : null;

  return (
    <Sheet open={account !== null} onClose={onClose} title={account?.email ?? account?.id ?? ""} footer={detail && actions ? actions(detail, () => setVersion((value) => value + 1)) : undefined}>
      {errorText ? (
        <Notice tone="bad">{errorText}</Notice>
      ) : !detail ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-5 w-3/4" />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <section className="flex flex-col gap-2">
            <p className="bos-label">{t("sections.accountDetail.account")}</p>
            <KeyValues
              rows={[
                [t("sections.accounts.colProvider"), detail.provider ?? "—"],
                [t("sections.accounts.colJoined"), date(detail.createdAt)],
                [t("sections.accounts.colLastSignIn"), formatDateTime(detail.lastSignInAt, "—", locale)],
                [t("sections.accountDetail.lastActivity"), formatDateTime(detail.lastActivityAt, "—", locale)],
              ]}
            />
          </section>
          <section className="flex flex-col gap-2">
            <p className="bos-label">{t("sections.accountDetail.billing")}</p>
            {detail.billing ? (
              <KeyValues
                rows={[
                  [t("sections.accounts.colPlan"), [detail.billing.plan, detail.billing.status, detail.billing.provider].filter(Boolean).join(" · ") || "—"],
                  [t("sections.accountDetail.allowance"), `${number(detail.billing.tokensUsed)} / ${number(detail.billing.tokensAllowance)}`],
                  [t("sections.accountDetail.freeQuestions"), number(detail.billing.freeQuestionsUsed)],
                  [t("sections.accountDetail.cycle"), `${date(detail.billing.cycleStart)} – ${date(detail.billing.cycleEnd)}`],
                  ...(detail.billing.nextChargeAt ? ([[t("sections.accountDetail.nextCharge"), date(detail.billing.nextChargeAt)]] as [string, string][]) : []),
                  ...(detail.billing.appleExpiresAt ? ([[t("sections.accountDetail.appleExpires"), date(detail.billing.appleExpiresAt)]] as [string, string][]) : []),
                  ...(detail.billing.canceledAt ? ([[t("sections.accountDetail.canceled"), date(detail.billing.canceledAt)]] as [string, string][]) : []),
                ]}
              />
            ) : (
              <p className="bos-caption">{t("sections.accountDetail.noBilling")}</p>
            )}
          </section>
          <section className="flex flex-col gap-2">
            <p className="bos-label">{t("sections.accountDetail.usage")}</p>
            <KeyValues
              rows={[
                [t("sections.accountDetail.askMessages"), number(detail.ask30d?.messages ?? null)],
                [t("sections.accountDetail.askTokens"), number(detail.ask30d ? (detail.ask30d.tokensIn ?? 0) + (detail.ask30d.tokensOut ?? 0) : null)],
                [t("sections.accountDetail.askCost"), detail.ask30d?.costUsd == null ? "—" : formatMoney(detail.ask30d.costUsd.toFixed(2), "USD", t)],
                [t("sections.accountDetail.conversations"), number(detail.conversations)],
                [t("sections.accountDetail.attempts"), t("sections.accountDetail.attemptsValue", { n: number(detail.attempts), correct: number(detail.attemptsCorrect) })],
                [t("sections.accountDetail.saves"), number(detail.saves)],
              ]}
            />
          </section>
          <section className="flex flex-col gap-2">
            <p className="bos-label">{t("sections.accountDetail.orders")}</p>
            {detail.orders.length === 0 ? (
              <p className="bos-caption">{t("sections.accountDetail.noOrders")}</p>
            ) : (
              <div className="bos-table-wrap">
                <table className="bos-table" aria-label={t("sections.accountDetail.orders")}>
                  <tbody>
                    {detail.orders.map((order, index) => (
                      <tr key={`${order.createdAt}-${index}`}>
                        <td className="bos-num">{date(order.createdAt)}</td>
                        <td>{order.plan ?? "—"}</td>
                        <td>{order.state ?? "—"}</td>
                        <td data-align="end" className="bos-num">
                          {order.amountCents === null ? "—" : formatMoney((order.amountCents / 100).toFixed(2), order.currency, t)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </Sheet>
  );
}
