"use client";

import { useState } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { CopyControl } from "@/components/business-os/ui/copy-control";
import { Card, CardHead, Button } from "@/components/business-os/ui/primitives";
import { Logo } from "@/components/logo";
import { companyCopyFields, type CompanyCopyField } from "@/lib/business-os/company/profile";

function groupFields(fields: CompanyCopyField[]): [string, CompanyCopyField[]][] {
  const map = new Map<string, CompanyCopyField[]>();
  for (const field of fields) {
    const list = map.get(field.group) ?? [];
    list.push(field);
    map.set(field.group, list);
  }
  return [...map.entries()];
}

const COMPANY_FIELD_GROUPS = groupFields(companyCopyFields());

function FieldRow({ field, t }: { field: CompanyCopyField; t: ReturnType<typeof useBosT> }) {
  return (
    <div className="bos-company-row">
      <span className="min-w-0 flex-1">
        <span className="bos-caption block">{field.label}</span>
        <span className="select-text break-all text-sm font-medium">{field.value}</span>
      </span>
      <CopyControl value={field.value} label={t("company.infoCard.copy", { label: field.label })} />
    </div>
  );
}

/** Doppler-style company facts with per-field copy, for form fill-ins. */
export function CompanyInfoCard() {
  const t = useBosT();
  const [open, setOpen] = useState(true);

  return (
    <Card className="bos-company-card">
      <CardHead
        title={
          <span className="bos-icon-title">
            <Logo width={18} height={18} className="!text-[color:var(--bos-accent)]" />
            {t("company.infoCard.title")}
          </span>
        }
        actions={
          <Button type="button" variant="ghost" size="sm" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
            {open ? t("company.infoCard.hide") : t("company.infoCard.show")}
          </Button>
        }
      />
      {open ? (
        <div className="bos-company-body">
          <p className="bos-caption mb-3">{t("company.infoCard.caption")}</p>
          {COMPANY_FIELD_GROUPS.map(([group, rows]) => (
            <section key={group} className="bos-company-group">
              <p className="bos-label">{group}</p>
              <div className="bos-company-list">
                {rows.map((field) => (
                  <FieldRow key={field.id} field={field} t={t} />
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : null}
    </Card>
  );
}
