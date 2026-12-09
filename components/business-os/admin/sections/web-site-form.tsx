"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { businessPost } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import { useSheetClose, useToast } from "@/components/business-os/ui/overlay";
import { Button, Checkbox, Field, Input } from "@/components/business-os/ui/primitives";
import { WEB_SITE_SAVE_ERRORS } from "@/lib/business-os/web/types";

/** Owner only: which GA4 property and Search Console site a website reads from. An empty field clears it. */
export function WebSiteForm({
  slug,
  ga4PropertyId,
  gscSiteUrl,
  enabled: initialEnabled,
}: {
  slug: string;
  ga4PropertyId: string | null;
  gscSiteUrl: string | null;
  enabled: boolean;
}) {
  const t = useBosT();
  const id = useId();
  const router = useRouter();
  const toast = useToast();
  const close = useSheetClose();
  const [property, setProperty] = useState(ga4PropertyId ?? "");
  const [site, setSite] = useState(gscSiteUrl ?? "");
  const [enabled, setEnabled] = useState(initialEnabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const result = await businessPost("/api/business-os/providers/web-analytics/sites", {
      slug,
      ga4PropertyId: property.trim(),
      gscSiteUrl: site.trim(),
      enabled,
    });
    setBusy(false);
    if (!result.ok) {
      const code = typeof result.payload.error === "string" ? result.payload.error : "";
      setError((WEB_SITE_SAVE_ERRORS as readonly string[]).includes(code) ? t(`sections.web.formError.${code}`) : code ? code.replaceAll("_", " ") : t("sections.web.saveFailed"));
      return;
    }
    toast(t("sections.web.saved"));
    close();
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label={t("sections.web.property")} htmlFor={`${id}-ga4`} hint={t("sections.web.setupGa4")}>
        <Input id={`${id}-ga4`} inputMode="numeric" autoComplete="off" spellCheck={false} className="bos-mono" placeholder="123456789" value={property} onChange={(event) => setProperty(event.target.value)} />
      </Field>
      <Field label={t("sections.web.gscSite")} htmlFor={`${id}-gsc`} hint={t("sections.web.setupGsc")}>
        <Input id={`${id}-gsc`} autoComplete="off" spellCheck={false} className="bos-mono" placeholder="sc-domain:example.com" value={site} onChange={(event) => setSite(event.target.value)} />
      </Field>
      <Checkbox label={t("sections.web.enabled")} checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
      {error ? (
        <p className="bos-field__error" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" className="w-fit" disabled={busy}>
        {t("sections.web.save")}
      </Button>
    </form>
  );
}
