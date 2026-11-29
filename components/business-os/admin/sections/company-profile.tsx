"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useBosLocale, useBosT } from "@/components/business-os/i18n-provider";
import { businessPost, explainFinanceError } from "@/components/business-os/business-post";
import { Sheet, useToast } from "@/components/business-os/ui/overlay";
import { Button, Card, CardHead, Field, Input, KeyValues, Notice, Select } from "@/components/business-os/ui/primitives";
import type { CompanyProfileRow } from "@/lib/business-os/company/profile";
import { formatDate } from "@/lib/business-os/workspace/format";

/** The company's legal details. Filing dates and the agent's company tool read from here. */
export function CompanyProfileCard({ profile, canWrite }: { profile: CompanyProfileRow | null; canWrite: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const t = useBosT();
  const locale = useBosLocale();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!profile) return null;
  const missing = t("company.profile.notEntered");
  const monthName = (n: number) => t(`company.profile.months.${n}`);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body = Object.fromEntries(
      ["legalName", "companyNumber", "address", "directorName", "incorporatedOn", "yearEndMonth", "yearEndDay", "vatNumber", "vatStagger", "utr"].map((key) => [key, String(data.get(key) ?? "")]),
    );
    setBusy(true);
    setProblem(null);
    const saved = await businessPost("/api/business-os/company/profile", body, { confirm: "Change the company profile" });
    setBusy(false);
    if (!saved.ok) {
      setProblem(saved.payload.error === "invalid_body" ? t("company.profile.invalidBody") : explainFinanceError(saved.payload));
      return;
    }
    setOpen(false);
    toast(t("company.profile.saved"));
    router.refresh();
  }

  return (
    <Card>
      <CardHead
        title={t("company.profile.cardTitle")}
        meta={t("company.profile.cardMeta")}
        actions={
          canWrite ? (
            <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
              {t("company.profile.edit")}
            </Button>
          ) : null
        }
      />
      <div className="px-4 pb-4">
        <KeyValues
          rows={[
            [t("company.profile.labels.legalName"), profile.legalName],
            [t("company.profile.labels.companyNumber"), profile.companyNumber ?? missing],
            [t("company.profile.labels.director"), profile.directorName ?? missing],
            [t("company.profile.labels.incorporated"), profile.incorporatedOn ? formatDate(profile.incorporatedOn, undefined, locale) : missing],
            [
              t("company.profile.labels.yearEnd"),
              profile.yearEndMonth && profile.yearEndDay ? `${profile.yearEndDay} ${monthName(profile.yearEndMonth)}` : missing,
            ],
            [t("company.profile.labels.vatNumber"), profile.vatNumber ?? missing],
            [t("company.profile.labels.vatQuarters"), profile.vatStagger ? t(`company.profile.stagger.${profile.vatStagger}`) : missing],
            [t("company.profile.labels.utr"), profile.utr ?? missing],
            [t("company.profile.labels.registeredOffice"), profile.address ?? missing],
          ]}
        />
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title={t("company.profile.cardTitle")}>
        <form className="bos-form" onSubmit={save}>
          {problem ? <Notice tone="bad">{problem}</Notice> : null}
          <Field label={t("company.profile.form.legalName")} htmlFor="cp-name">
            <Input id="cp-name" name="legalName" defaultValue={profile.legalName} required maxLength={200} />
          </Field>
          <div className="bos-form__grid">
            <Field label={t("company.profile.form.companyNumber")} htmlFor="cp-number">
              <Input id="cp-number" name="companyNumber" defaultValue={profile.companyNumber ?? ""} maxLength={20} />
            </Field>
            <Field label={t("company.profile.form.director")} htmlFor="cp-director">
              <Input id="cp-director" name="directorName" defaultValue={profile.directorName ?? ""} maxLength={200} />
            </Field>
          </div>
          <Field label={t("company.profile.form.registeredOffice")} htmlFor="cp-address">
            <Input id="cp-address" name="address" defaultValue={profile.address ?? ""} maxLength={300} />
          </Field>
          <div className="bos-form__grid">
            <Field label={t("company.profile.form.incorporatedOn")} htmlFor="cp-inc">
              <Input id="cp-inc" name="incorporatedOn" type="date" defaultValue={profile.incorporatedOn ?? ""} />
            </Field>
            <Field label={t("company.profile.form.yearEnd")} htmlFor="cp-ye-day" hint={t("company.profile.form.yearEndHint")}>
              <span className="flex gap-2">
                <Input id="cp-ye-day" name="yearEndDay" type="number" min={1} max={31} defaultValue={profile.yearEndDay ?? ""} aria-label={t("company.profile.form.yearEndDay")} className="w-20" />
                <Select name="yearEndMonth" defaultValue={profile.yearEndMonth ?? ""} aria-label={t("company.profile.form.yearEndMonth")}>
                  <option value="">{t("company.profile.form.month")}</option>
                  {Array.from({ length: 12 }, (_, index) => index + 1).map((month) => (
                    <option key={month} value={month}>
                      {monthName(month)}
                    </option>
                  ))}
                </Select>
              </span>
            </Field>
          </div>
          <div className="bos-form__grid">
            <Field label={t("company.profile.form.vatNumber")} htmlFor="cp-vat" hint={t("company.profile.form.vatHint")}>
              <Input id="cp-vat" name="vatNumber" defaultValue={profile.vatNumber ?? ""} maxLength={20} />
            </Field>
            <Field label={t("company.profile.form.vatQuarters")} htmlFor="cp-stagger" hint={t("company.profile.form.vatQuartersHint")}>
              <Select id="cp-stagger" name="vatStagger" defaultValue={profile.vatStagger ?? ""}>
                <option value="">{missing}</option>
                {[1, 2, 3].map((value) => (
                  <option key={value} value={value}>
                    {t(`company.profile.stagger.${value}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label={t("company.profile.form.utr")} htmlFor="cp-utr" hint={t("company.profile.form.utrHint")}>
            <Input id="cp-utr" name="utr" defaultValue={profile.utr ?? ""} maxLength={20} inputMode="numeric" />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? t("company.profile.saving") : t("company.profile.save")}
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t("company.profile.cancel")}
            </Button>
          </div>
        </form>
      </Sheet>
    </Card>
  );
}
