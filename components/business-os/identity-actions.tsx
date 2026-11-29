"use client";

import { useState } from "react";
import { businessPost } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import { ensureStepUp } from "@/components/business-os/step-up";
import { Button } from "@/components/business-os/ui/primitives";

async function csrfHeader(): Promise<HeadersInit> {
  await fetch("/api/business-os/auth/csrf", { credentials: "same-origin" });
  const raw = document.cookie.split("; ").find((row) => row.startsWith("bos_csrf="));
  const token = raw ? decodeURIComponent(raw.slice("bos_csrf=".length)) : "";
  return { "content-type": "application/json", "x-business-os-csrf": token };
}

function telegramInitData(): string {
  const telegram = (window as Window & { Telegram?: { WebApp?: { initData?: string } } }).Telegram;
  return telegram?.WebApp?.initData ?? "";
}

export function IdentityActions({
  role,
  assurance,
  surface,
  telegramConfigured,
  focus = "session",
  projects = [],
  stepUpUntil = null,
}: {
  role: "owner" | "admin" | "read_only";
  assurance: "aal1" | "aal2";
  surface: "admin" | "tg";
  telegramConfigured: boolean;
  focus?: "session" | "integration";
  projects?: { slug: string; name: string }[];
  stepUpUntil?: number | null;
}) {
  const t = useBosT();
  const [message, setMessage] = useState<string | null>(null);
  const [initData, setInitData] = useState("");
  const [provider, setProvider] = useState("");
  const [environment, setEnvironment] = useState("staging");
  const [secretReference, setSecretReference] = useState("");
  const [projectSlug, setProjectSlug] = useState(projects[0]?.slug ?? "");

  async function logout() {
    const headers = await csrfHeader();
    await fetch("/api/business-os/auth/logout", { method: "POST", credentials: "same-origin", headers });
    window.location.assign("/login");
  }

  async function confirm() {
    if (await ensureStepUp(t("identity.trustPrompt"))) window.location.reload();
  }

  async function link() {
    setMessage(null);
    const raw = telegramInitData() || initData;
    if (!raw) {
      setMessage(t("identity.initDataMissing"));
      return;
    }
    const response = await businessPost("/api/business-os/auth/telegram/link", { initData: raw });
    setMessage(response.ok ? t("identity.linked") : typeof response.payload.error === "string" ? response.payload.error : t("identity.linkFailed"));
    if (response.ok) window.location.reload();
  }

  async function saveIntegration(event: React.FormEvent) {
    event.preventDefault();
    setMessage(null);
    const response = await businessPost("/api/business-os/integrations", { projectSlug, provider, environment, secretReference });
    setMessage(response.ok ? t("identity.secretSaved") : typeof response.payload.error === "string" ? response.payload.error : t("identity.saveFailed"));
  }

  const trustDate =
    stepUpUntil &&
    new Date(stepUpUntil).toLocaleDateString([], { day: "numeric", month: "long" });

  return (
    <div className="flex flex-col gap-6">
      {focus === "session" ? (
        <>
          {surface === "admin" ? null : (
            <button type="button" onClick={logout} className="min-h-11 w-fit rounded-md border border-border px-3 py-2 text-sm">
              {t("identity.logout")}
            </button>
          )}
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-medium">{t("identity.confirmTitle")}</h2>
            {assurance === "aal2" ? (
              <p className="text-sm text-text-dim">
                {stepUpUntil ? t("identity.trustedUntil", { date: String(trustDate) }) : t("identity.sessionConfirmed")}
              </p>
            ) : telegramConfigured ? (
              <>
                <p className="text-sm text-text-dim">{t("identity.stepUpExplain")}</p>
                {surface === "admin" ? (
                  <Button variant="primary" className="w-fit" onClick={confirm}>
                    {t("identity.trustBrowser")}
                  </Button>
                ) : (
                  <button type="button" onClick={confirm} className="min-h-11 w-fit rounded-md bg-primary px-3 py-2 text-sm text-white">
                    {t("identity.trustBrowser")}
                  </button>
                )}
              </>
            ) : (
              <p className="text-sm text-text-dim">{t("identity.telegramNotConfigured")}</p>
            )}
          </section>
          {role === "owner" && surface === "tg" ? (
            <section className="flex flex-col gap-3">
              <h2 className="text-sm font-medium">{t("identity.linkTitle")}</h2>
              {telegramConfigured ? (
                <>
                  <textarea
                    value={initData}
                    onChange={(event) => setInitData(event.target.value)}
                    placeholder={t("identity.initDataPlaceholder")}
                    className="min-h-24 rounded-md border border-border bg-surface px-3 py-2 font-mono text-base"
                  />
                  <button type="button" onClick={link} className="min-h-11 w-fit rounded-md bg-primary px-3 py-2 text-sm text-white">
                    {t("identity.linkAccount")}
                  </button>
                </>
              ) : (
                <p className="text-sm text-text-dim">{t("identity.telegramNotConfigured")}</p>
              )}
            </section>
          ) : null}
        </>
      ) : null}
      {focus === "integration" && role === "owner" ? (
        <form onSubmit={saveIntegration} className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">{t("identity.integrationTitle")}</h2>
          <label className="flex flex-col gap-1 text-sm">
            {t("identity.project")}
            <select
              value={projectSlug}
              onChange={(event) => setProjectSlug(event.target.value)}
              className="min-h-11 rounded-md border border-border bg-surface px-3 text-base"
            >
              {projects.map((project) => (
                <option key={project.slug} value={project.slug}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("identity.provider")}
            <input
              value={provider}
              onChange={(event) => setProvider(event.target.value)}
              required
              className="min-h-11 rounded-md border border-border bg-surface px-3 text-base"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("identity.environment")}
            <select
              value={environment}
              onChange={(event) => setEnvironment(event.target.value)}
              className="min-h-11 rounded-md border border-border bg-surface px-3 text-base"
            >
              <option value="local">local</option>
              <option value="staging">staging</option>
              <option value="production">production</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("identity.secretReference")}
            <input
              value={secretReference}
              onChange={(event) => setSecretReference(event.target.value)}
              placeholder="DOPPLER_EXPORT_KEY"
              required
              className="min-h-11 rounded-md border border-border bg-surface px-3 font-mono text-base"
            />
          </label>
          <button type="submit" className="min-h-11 w-fit rounded-md bg-primary px-3 py-2 text-sm text-white">
            {t("identity.saveReference")}
          </button>
        </form>
      ) : null}
      {focus === "integration" && role !== "owner" ? <p className="text-sm text-text-dim">{t("identity.ownerRequired")}</p> : null}
      {message ? <p className="text-sm text-text-dim">{message}</p> : null}
    </div>
  );
}