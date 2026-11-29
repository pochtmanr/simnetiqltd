"use client";

import { useEffect, useState } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { BosLocaleSwitcher } from "@/components/business-os/locale-switcher";
import { Logo } from "@/components/logo";
import type { BosTranslate } from "@/lib/business-os/t";

function mapAuthError(code: string | undefined, t: BosTranslate): string {
  switch (code) {
    case "invalid_credentials":
      return t("auth.errors.invalidCredentials");
    case "business_os_unconfigured":
      return t("auth.errors.unconfigured");
    case "csrf":
      return t("auth.errors.csrf");
    case "rate_limited":
      return t("auth.errors.rateLimited");
    default:
      return t("auth.errors.loginFailed");
  }
}

async function csrfHeader(): Promise<HeadersInit> {
  const response = await fetch("/api/business-os/auth/csrf", { credentials: "same-origin" });
  const payload = (await response.json().catch(() => null)) as { csrf?: string } | null;
  const fromBody = typeof payload?.csrf === "string" ? payload.csrf : "";
  const raw = document.cookie.split("; ").find((row) => row.startsWith("bos_csrf="));
  const fromCookie = raw ? decodeURIComponent(raw.slice("bos_csrf=".length)) : "";
  const token = fromBody || fromCookie;
  if (!token) throw new Error("csrf_missing");
  return { "content-type": "application/json", "x-business-os-csrf": token };
}

function telegramInitData(): string {
  const telegram = (window as Window & { Telegram?: { WebApp?: { initData?: string } } }).Telegram;
  return telegram?.WebApp?.initData ?? "";
}

/** Full-screen, text-only wait state shown while a saved session is being restored. */
function AuthWait({ brand, status }: { brand: string; status: string }) {
  return (
    <div className="bos-authwait" role="status">
      <p className="bos-authwait__brand">{brand}</p>
      <p className="bos-authwait__status">{status}</p>
    </div>
  );
}

export function LoginForm({ nextPath, telegram = false }: { nextPath: "/admin" | "/tg"; telegram?: boolean }) {
  const t = useBosT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [factorId, setFactorId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [telegramState, setTelegramState] = useState<"checking" | "denied" | "browser">(telegram ? "checking" : "browser");
  // The access token lasts an hour; the refresh token lasts 14 days. Try it before asking for a password.
  const [resuming, setResuming] = useState(!telegram);

  useEffect(() => {
    if (telegram) return;
    let cancelled = false;
    (async () => {
      try {
        const refreshed = await fetch("/api/business-os/auth/refresh", { method: "POST", credentials: "same-origin", headers: await csrfHeader() });
        if (refreshed.ok && !cancelled) {
          window.location.assign(nextPath);
          return;
        }
      } catch {
        // Fall through to the form.
      }
      if (!cancelled) setResuming(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [nextPath, telegram]);

  useEffect(() => {
    if (!telegram) return;
    let cancelled = false;
    const attempt = async () => {
      for (let i = 0; i < 25; i += 1) {
        const initData = telegramInitData();
        if (!initData) {
          await new Promise((resolve) => setTimeout(resolve, 120));
          continue;
        }
        const headers = await csrfHeader();
        const response = await fetch("/api/business-os/auth/telegram/exchange", {
          method: "POST",
          credentials: "same-origin",
          headers,
          body: JSON.stringify({ initData }),
        });
        if (cancelled) return;
        if (response.ok) {
          window.location.assign(nextPath);
          return;
        }
        setTelegramState("denied");
        return;
      }
      if (!cancelled) setTelegramState("browser");
    };
    void attempt();
    return () => {
      cancelled = true;
    };
  }, [nextPath, telegram]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const headers = await csrfHeader();
      if (!factorId) {
        const refreshed = await fetch("/api/business-os/auth/refresh", {
          method: "POST",
          credentials: "same-origin",
          headers,
        });
        if (refreshed.ok) {
          window.location.assign(nextPath);
          return;
        }
        const login = await fetch("/api/business-os/auth/login", {
          method: "POST",
          credentials: "same-origin",
          headers,
          body: JSON.stringify({ email, password }),
        });
        const payload = (await login.json().catch(() => ({}))) as { status?: string; factorId?: string; error?: string };
        if (payload.status === "mfa_required" && payload.factorId) {
          setFactorId(payload.factorId);
          return;
        }
        if (!login.ok) {
          setError(mapAuthError(payload.error, t));
          return;
        }
        window.location.assign(nextPath);
        return;
      }
      const challenge = await fetch("/api/business-os/auth/mfa/challenge", {
        method: "POST",
        credentials: "same-origin",
        headers,
        body: JSON.stringify({ factorId }),
      });
      const challengePayload = (await challenge.json().catch(() => ({}))) as { challengeId?: string };
      if (!challenge.ok || !challengePayload.challengeId) {
        setError(t("auth.errors.challengeFailed"));
        return;
      }
      const verified = await fetch("/api/business-os/auth/mfa/verify", {
        method: "POST",
        credentials: "same-origin",
        headers,
        body: JSON.stringify({ factorId, challengeId: challengePayload.challengeId, code }),
      });
      if (!verified.ok) {
        setError(t("auth.errors.codeRejected"));
        return;
      }
      window.location.assign(nextPath);
    } catch {
      setError(t("auth.errors.network"));
    } finally {
      setPending(false);
    }
  }

  if (telegram && telegramState === "checking") {
    return (
      <AuthWait brand={t("chrome.brand")} status={t("auth.checkingTelegram")} />
    );
  }

  if (telegram && telegramState === "denied") {
    return (
      <main className="mx-auto flex w-full max-w-sm flex-col gap-3 px-6 py-16">
        <h1 className="text-2xl font-medium">{t("chrome.brand")}</h1>
        <p className="text-sm text-text-dim">{t("auth.telegramDenied")}</p>
      </main>
    );
  }

  if (telegram) {
    return (
      <form onSubmit={onSubmit} className="mx-auto flex w-full max-w-sm flex-col gap-4 px-6 py-16">
        <h1 className="text-2xl font-medium">{t("chrome.brand")}</h1>
        <p className="text-sm text-text-dim">{t("auth.noPublicRegistration")}</p>
        <BosLocaleSwitcher />
        {factorId ? (
          <label className="flex flex-col gap-1 text-sm">
            {t("auth.authenticatorCode")}
            <input
              value={code}
              onChange={(event) => setCode(event.target.value)}
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              className="rounded-md border border-border bg-surface px-3 py-2"
            />
          </label>
        ) : (
          <>
            <label className="flex flex-col gap-1 text-sm">
              {t("auth.email")}
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="username"
                required
                className="rounded-md border border-border bg-surface px-3 py-2"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("auth.password")}
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
                className="rounded-md border border-border bg-surface px-3 py-2"
              />
            </label>
          </>
        )}
        {error ? <p className="text-sm text-error">{error}</p> : null}
        <button type="submit" disabled={pending} className="rounded-md bg-primary px-3 py-2 text-sm text-white">
          {factorId ? t("auth.verify") : t("auth.signIn")}
        </button>
      </form>
    );
  }

  if (resuming) {
    return (
      <AuthWait brand={t("chrome.brand")} status={t("auth.signingBackIn")} />
    );
  }

  return (
    <div className="bos admin-login">
      <div className="admin-login__panel gradient-shell">
        <form onSubmit={onSubmit} className="shell-inner admin-login__inner">
          <div className="flex items-center gap-3">
            <Logo width={28} height={28} />
            <p className="text-label">{t("chrome.brand")}</p>
          </div>
          <h1 className="text-[1.5rem] font-medium tracking-tight text-text">{t("auth.ownerSignIn")}</h1>
          <p className="text-body text-text-dim">{t("auth.privateAccess")}</p>
          <BosLocaleSwitcher />
          {factorId ? (
            <label className="flex flex-col gap-1 text-sm">
              {t("auth.authenticatorCode")}
              <input
                value={code}
                onChange={(event) => setCode(event.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                className="admin-field"
              />
            </label>
          ) : (
            <>
              <label className="flex flex-col gap-1 text-sm">
                {t("auth.email")}
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  autoComplete="username"
                  required
                  className="admin-field"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("auth.password")}
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                  className="admin-field"
                />
              </label>
            </>
          )}
          {error ? <p className="text-sm text-error">{error}</p> : null}
          <button type="submit" disabled={pending} className="btn-primary mt-1 w-full text-sm">
            {factorId ? t("auth.verify") : t("auth.signIn")}
          </button>
        </form>
      </div>
    </div>
  );
}
