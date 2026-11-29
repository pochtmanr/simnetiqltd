"use client";

import { useId, useState } from "react";
import { businessPost } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import type { BosTranslate } from "@/lib/business-os/t";
import { Button, Field, Input } from "@/components/business-os/ui/primitives";

const ERROR_KEYS: Record<string, string> = {
  source_secret_missing: "sections.sources.connectForm.errors.source_secret_missing",
  source_unavailable: "sections.sources.connectForm.errors.source_unavailable",
  project_mismatch: "sections.sources.connectForm.errors.project_mismatch",
  dataset_invalid: "sections.sources.connectForm.errors.dataset_invalid",
  step_up_required: "sections.sources.connectForm.errors.step_up_required",
  forbidden: "sections.sources.connectForm.errors.forbidden",
  invalid_body: "sections.sources.connectForm.errors.invalid_body",
};

function explain(payload: Record<string, unknown>, t: BosTranslate): string {
  const code = typeof payload.error === "string" ? payload.error : "";
  const key = ERROR_KEYS[code];
  if (key) return t(key);
  return code ? code.replaceAll("_", " ") : t("sections.sources.connectForm.errors.generic");
}

/** The first pull covers the last year; after that the sync follows the current month. */
function backfillWindow(): { initialFrom: string; initialTo: string } {
  const to = new Date();
  to.setUTCHours(24, 0, 0, 0);
  const from = new Date(to.getTime() - 365 * 86_400_000);
  const instant = (date: Date) => date.toISOString().replace(".000Z", "Z");
  return { initialFrom: instant(from), initialTo: instant(to) };
}

/**
 * Registers a project's export API as a source and switches it on. With an
 * existing connection it only re-reads what the product offers, because
 * registering again would switch the connection off.
 */
export function SourceConnect({
  projectSlug,
  baseUrl: defaultBaseUrl,
  secretReference,
  connectionId,
}: {
  projectSlug: string;
  baseUrl: string;
  secretReference: string;
  connectionId: string | null;
}) {
  const t = useBosT();
  const id = useId();
  const [baseUrl, setBaseUrl] = useState(defaultBaseUrl);
  const [keyId, setKeyId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    let target = connectionId;
    if (!target) {
      const registered = await businessPost("/api/business-os/sync/connections", {
        projectSlug,
        environment: "production",
        baseUrl: baseUrl.trim().replace(/\/+$/, ""),
        keyId: keyId.trim(),
        secretReference,
      });
      if (!registered.ok || typeof registered.payload.id !== "string") {
        setError(explain(registered.payload, t));
        setBusy(false);
        return;
      }
      target = registered.payload.id;
    }
    const enabled = await businessPost("/api/business-os/sync/connections/enable", { connectionId: target, ...backfillWindow() });
    if (!enabled.ok) {
      setError(explain(enabled.payload, t));
      setBusy(false);
      if (!connectionId) window.location.reload();
      return;
    }
    window.location.reload();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {connectionId ? (
        <p className="bos-body">{t("sections.sources.connectForm.refreshExplain")}</p>
      ) : (
        <>
          <Field label={t("sections.sources.connectForm.exportUrl")} htmlFor={`${id}-url`} hint={t("sections.sources.connectForm.exportUrlHint")}>
            <Input id={`${id}-url`} type="url" required value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} />
          </Field>
          <Field label={t("sections.sources.connectForm.keyId")} htmlFor={`${id}-key`} hint={t("sections.sources.connectForm.keyIdHint")}>
            <Input id={`${id}-key`} required autoComplete="off" spellCheck={false} className="bos-mono" value={keyId} onChange={(event) => setKeyId(event.target.value)} />
          </Field>
          <p className="bos-caption">
            {t("sections.sources.connectForm.secretOnServer")} <span className="bos-mono">{secretReference}</span>.
          </p>
        </>
      )}
      {error ? (
        <p className="bos-field__error" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" className="w-fit" disabled={busy}>
        {busy ? t("sections.sources.connectForm.working") : connectionId ? t("sections.sources.refreshDatasets") : t("sections.sources.connectBtn")}
      </Button>
    </form>
  );
}