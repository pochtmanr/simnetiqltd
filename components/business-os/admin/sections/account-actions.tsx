"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { businessPost, explainFinanceError } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import { useToast } from "@/components/business-os/ui/overlay";
import { Button, Field, Input, Notice, Select } from "@/components/business-os/ui/primitives";
import type { AccountDetail } from "@/lib/business-os/accounts/detail";

type Mode = "grant" | "reset" | "delete" | null;

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Owner actions in the account drawer's footer: grant a plan until a date, reset the free
 * quota, delete the account (the email typed back). Each asks for Telegram confirmation.
 */
export function AccountActions({ project, detail, onChanged, onDeleted }: { project: string; detail: AccountDetail; onChanged: () => void; onDeleted: () => void }) {
  const t = useBosT();
  const toast = useToast();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [plan, setPlan] = useState<"starter" | "pro">("pro");
  const today = new Date();
  const limit = new Date(today);
  limit.setUTCFullYear(limit.getUTCFullYear() + 1);
  const monthAhead = new Date(today);
  monthAhead.setUTCMonth(monthAhead.getUTCMonth() + 1);
  const [until, setUntil] = useState(isoDay(monthAhead));
  const [typed, setTyped] = useState("");

  const open = (next: Mode) => {
    setMode(next);
    setProblem(null);
    setTyped("");
  };

  function explain(payload: Record<string, unknown>): string {
    const path = `sections.accountActions.error.${String(payload.error ?? "")}`;
    const translated = t(path);
    return translated === path ? explainFinanceError(payload) : translated;
  }

  async function run(body: Record<string, unknown>, done: string) {
    setBusy(true);
    setProblem(null);
    const sent = await businessPost(`/api/business-os/accounts/${encodeURIComponent(project)}/${encodeURIComponent(detail.id)}/actions`, body);
    setBusy(false);
    if (!sent.ok) {
      setProblem(explain(sent.payload));
      return;
    }
    toast(done);
    setMode(null);
    if (body.action === "delete_account") {
      onDeleted();
      router.refresh();
    } else {
      onChanged();
    }
  }

  const email = detail.email ?? "";
  const confirmed = email !== "" && typed.trim().toLowerCase() === email.toLowerCase();

  return (
    <div className="flex w-full flex-col gap-3">
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      {mode === "grant" ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-3">
            <Field label={t("sections.accountActions.plan")} htmlFor="bos-grant-plan">
              <Select id="bos-grant-plan" size="sm" value={plan} onChange={(event) => setPlan(event.target.value === "starter" ? "starter" : "pro")}>
                <option value="starter">Starter</option>
                <option value="pro">Pro</option>
              </Select>
            </Field>
            <Field label={t("sections.accountActions.until")} htmlFor="bos-grant-until" hint={t("sections.accountActions.untilHint")}>
              <Input id="bos-grant-until" size="sm" type="date" min={isoDay(today)} max={isoDay(limit)} value={until} onChange={(event) => setUntil(event.target.value)} />
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" disabled={busy || !until} onClick={() => run({ action: "grant_plan", plan, until }, t("sections.accountActions.granted"))}>
              {t("sections.accountActions.grantConfirm")}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => open(null)}>
              {t("sections.accountActions.cancel")}
            </Button>
          </div>
        </div>
      ) : mode === "reset" ? (
        <div className="flex flex-col gap-3">
          <p className="bos-caption">{t("sections.accountActions.resetText")}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" disabled={busy} onClick={() => run({ action: "reset_free_quota" }, t("sections.accountActions.reset"))}>
              {t("sections.accountActions.resetConfirm")}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => open(null)}>
              {t("sections.accountActions.cancel")}
            </Button>
          </div>
        </div>
      ) : mode === "delete" ? (
        <div className="flex flex-col gap-3">
          <Notice tone="warn">{t("sections.accountActions.deleteText")}</Notice>
          <Field label={t("sections.accountActions.deleteType", { email })} htmlFor="bos-delete-email">
            <Input id="bos-delete-email" size="sm" type="email" autoComplete="off" value={typed} onChange={(event) => setTyped(event.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="danger" disabled={busy || !confirmed} onClick={() => run({ action: "delete_account", confirmEmail: typed.trim() }, t("sections.accountActions.deleted"))}>
              {t("sections.accountActions.deleteConfirm")}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => open(null)}>
              {t("sections.accountActions.cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => open("grant")}>
            {t("sections.accountActions.grant")}
          </Button>
          <Button size="sm" onClick={() => open("reset")}>
            {t("sections.accountActions.resetQuota")}
          </Button>
          <Button size="sm" variant="danger" disabled={!email} onClick={() => open("delete")}>
            {t("sections.accountActions.delete")}
          </Button>
        </div>
      )}
    </div>
  );
}
