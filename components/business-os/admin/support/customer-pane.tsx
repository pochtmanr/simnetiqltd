"use client";

import { useEffect, useState } from "react";
import { businessGet } from "@/components/business-os/business-post";
import { useBosI18n, useBosT } from "@/components/business-os/i18n-provider";
import { AccountActions } from "@/components/business-os/admin/sections/account-actions";
import { AccountDrawer } from "@/components/business-os/admin/sections/account-drawer";
import { STATUS_TONE } from "@/components/business-os/admin/support/queue-pane";
import type { SupportTicketPayload } from "@/components/business-os/admin/support/support";
import { Button, Card, KeyValues, StatusPill } from "@/components/business-os/ui/primitives";
import { ACCOUNT_ENDPOINTS, type AccountRow } from "@/lib/business-os/accounts/types";
import { supportProduct } from "@/lib/business-os/support/products";
import { ticketNumber, type SupportCustomer } from "@/lib/business-os/support/types";
import { formatDate, formatDateTime } from "@/lib/business-os/workspace/format";

/** A page address the user's browser sent: shown as a link only when it is plain http(s). */
function PageLink({ url }: { url: string }) {
  if (!/^https?:\/\//i.test(url)) return <span className="break-all">{url}</span>;
  return (
    <a className="bos-link break-all" href={url} target="_blank" rel="noopener noreferrer">
      {url}
    </a>
  );
}

/** What the ticket's own product says about the sender, asked for when the ticket opens. */
function ProductPanel({ ticketId, product }: { ticketId: string; product: string }) {
  const t = useBosT();
  const [customer, setCustomer] = useState<SupportCustomer | "none" | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void businessGet(`/api/business-os/support/customer?id=${ticketId}`, { cache: "no-store", signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null)
      .then((body: { result?: SupportCustomer | null } | null) => {
        if (!controller.signal.aborted) setCustomer(body?.result?.sections.length ? body.result : "none");
      });
    return () => controller.abort();
  }, [ticketId]);
  if (!customer) return <p className="bos-caption" aria-busy="true">{t("sections.support.customerLoading", { product })}</p>;
  if (customer === "none") return <p className="bos-caption">{t("sections.support.customerNone", { product })}</p>;
  return (
    <>
      {customer.matched === "email" ? <p className="bos-caption" role="note">{t("sections.support.matchedEmail")}</p> : null}
      {customer.sections.map((section) => (
        <Card pad key={section.title}>
          <div className="flex flex-col gap-3">
            <p className="bos-label">{section.title}</p>
            <KeyValues
              rows={section.rows.map((row, index): [string, React.ReactNode] => [
                row.label,
                row.href ? (
                  <a key={index} className="bos-link break-all" href={row.href} target="_blank" rel="noopener noreferrer">
                    {row.value}
                  </a>
                ) : (
                  <span key={index} className="break-words">{row.value}</span>
                ),
              ])}
            />
          </div>
        </Card>
      ))}
    </>
  );
}

/**
 * Who wrote: address, plan, where the message came from, their other tickets, and the account
 * drawer with usage, orders and the owner's account actions.
 */
export function CustomerPane({ detail, isOwner, onOpen }: { detail: SupportTicketPayload; isOwner: boolean; onOpen: (id: string) => void }) {
  const t = useBosT();
  const { locale } = useBosI18n();
  const [drawer, setDrawer] = useState<AccountRow | null>(null);
  const { ticket, account } = detail;
  const context = ticket.context;
  // The drawer asks the product by account id: the stored account, or the id the form sent for a signed-in user.
  const accountId = account?.id ?? ticket.accountId;
  // Without an account id from a signed-in sender, the account was found by the address typed in the
  // form, which anyone can type: shown with a warning, and the owner's account actions are not offered.
  const verified = Boolean(ticket.accountId);
  const row: AccountRow | null = accountId && Object.hasOwn(ACCOUNT_ENDPOINTS, ticket.project)
    ? { id: accountId, email: account?.email ?? ticket.email, provider: account?.provider ?? null, plan: account?.plan ?? context.plan, status: account?.status ?? null, billingProvider: account?.billingProvider ?? context.billingProvider, createdAt: account?.createdAt ?? null, lastSignInAt: account?.lastSignInAt ?? null }
    : null;
  const plan = [account?.plan ?? context.plan, account?.status && account.status !== "active" ? account.status : null, account?.billingProvider ?? context.billingProvider].filter(Boolean).join(" · ");
  const app = [context.appVersion, context.osVersion].filter(Boolean).join(" · ");
  const product = supportProduct(ticket.project);
  // Physics keeps its account drawer; the others describe their sender themselves.
  const hasAccounts = Object.hasOwn(ACCOUNT_ENDPOINTS, ticket.project);

  return (
    <div className="flex flex-col gap-4">
      <Card pad>
        <div className="flex flex-col gap-3">
          <p className="bos-label">{t("sections.support.customer")}</p>
          <KeyValues
            rows={[
              [
                t("sections.support.email"),
                ticket.email ? (
                  <a key="email" className="bos-link break-all" href={`mailto:${ticket.email}`}>
                    {ticket.email}
                  </a>
                ) : (
                  t("sections.support.noEmail")
                ),
              ],
              ...(ticket.name ? ([[t("sections.support.name"), ticket.name]] as [string, string][]) : []),
              ...(hasAccounts || plan ? ([[t("sections.support.plan"), plan || t("sections.support.noPlan")]] as [string, string][]) : []),
              [t("sections.support.sentFrom"), [t(`sections.support.source.${["ios", "android", "telegram"].includes(ticket.source) ? ticket.source : "web"}`), ticket.locale].filter(Boolean).join(" · ")],
              [t("sections.support.sentAt"), formatDateTime(ticket.createdAt, "—", locale)],
              ...(app ? ([[t("sections.support.app"), app]] as [string, string][]) : []),
              ...(context.device ? ([[t("sections.support.device"), context.device]] as [string, string][]) : []),
              ...(context.pageUrl ? ([[t("sections.support.page"), <PageLink key="page" url={context.pageUrl} />]] as [string, React.ReactNode][]) : []),
            ]}
          />
          {row ? (
            <div>
              <Button size="sm" onClick={() => setDrawer(row)}>
                {t("sections.support.openAccount")}
              </Button>
            </div>
          ) : hasAccounts ? (
            <p className="bos-caption">{t("sections.support.noAccount")}</p>
          ) : null}
        </div>
      </Card>

      {context.extra.length > 0 ? (
        <Card pad>
          <div className="flex flex-col gap-3">
            <p className="bos-label">{t("sections.support.ticketFacts")}</p>
            <KeyValues rows={context.extra.map(([key, value]): [string, string] => [key.replace(/_/g, " ").replace(/^./, (letter) => letter.toUpperCase()), value])} />
          </div>
        </Card>
      ) : null}

      {product?.customerPanel ? <ProductPanel ticketId={ticket.id} product={product.name} /> : null}

      <Card pad>
        <div className="flex flex-col gap-2">
          <p className="bos-label">{t(ticket.email ? "sections.support.otherTickets" : "sections.support.otherTicketsSender")}</p>
          {detail.others.length === 0 ? (
            <p className="bos-caption">{t("sections.support.noOthers")}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {detail.others.map((other) => (
                <li key={other.id}>
                  <button type="button" className="flex w-full flex-col gap-1 text-left" onClick={() => onOpen(other.id)}>
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="bos-link bos-num text-sm">{ticketNumber(ticket.project, other.number)}</span>
                      <StatusPill tone={STATUS_TONE[other.status]} label={t(`sections.support.status.${other.status}`)} compact />
                      <span className="bos-caption">{formatDate(other.createdAt, "—", locale)}</span>
                    </span>
                    {other.preview ? <span className="bos-caption line-clamp-2 break-words">{other.preview}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      {row && !verified ? <p className="bos-caption" role="note">{t("sections.support.unverified")}</p> : null}

      <AccountDrawer
        project={ticket.project}
        account={drawer}
        onClose={() => setDrawer(null)}
        actions={isOwner && verified ? (accountDetail, reload) => <AccountActions project={ticket.project} detail={accountDetail} onChanged={reload} onDeleted={() => setDrawer(null)} /> : undefined}
      />
    </div>
  );
}
