"use client";

import { useEffect, useState } from "react";
import { authErrorText, authHeaders as csrfHeader, authPost, AuthCard, PasswordInput } from "@/components/business-os/auth/auth-ui";
import { useBosT } from "@/components/business-os/i18n-provider";
import { BosLocaleSwitcher } from "@/components/business-os/locale-switcher";
import { CtaButton } from "@/components/business-os/ui/cta";
import { Field, Input, Notice } from "@/components/business-os/ui/primitives";
import type { BosTranslate } from "@/lib/business-os/t";

function mapAuthError(code: string | undefined, t: BosTranslate): string {
  if (code === undefined || code === "unavailable") return t("auth.errors.loginFailed");
  return authErrorText(code, t);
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
  const [forgot, setForgot] = useState<"off" | "form" | "sent">("off");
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

  async function onForgot(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const sent = await authPost("/api/business-os/auth/password/forgot", { email });
      if (sent.ok) setForgot("sent");
      else setError(authErrorText(sent.payload.error, t));
    } catch {
      setError(t("auth.errors.network"));
    } finally {
      setPending(false);
    }
  }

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
      <form onSubmit={onSubmit} className="bos mx-auto flex w-full max-w-sm flex-col gap-4 px-6 py-16">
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
              className="bos-input"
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
                className="bos-input"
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
                className="bos-input"
              />
            </label>
          </>
        )}
        {error ? <p className="text-sm text-error">{error}</p> : null}
        <button type="submit" disabled={pending} className="bos-btn" data-variant="primary" data-size="lg">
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

  if (forgot !== "off") {
    return (
      <AuthCard
        title={t("auth.forgotTitle")}
        lead={forgot === "sent" ? undefined : t("auth.forgotLead")}
        footer={
          <button type="button" className="admin-login__link" onClick={() => { setForgot("off"); setError(null); }}>
            {t("auth.backToSignIn")}
          </button>
        }
      >
        {forgot === "sent" ? (
          <Notice tone="ok">{t("auth.forgotSent")}</Notice>
        ) : (
          <form onSubmit={onForgot} className="admin-login__form">
            <Field label={t("auth.email")} htmlFor="forgot-email" error={error ?? undefined}>
              <Input id="forgot-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" autoFocus required />
            </Field>
            <CtaButton type="submit" block size="lg" disabled={pending} label={t("auth.sendLink")} hoverLabel={t("auth.sendLinkHover")} />
          </form>
        )}
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title={factorId ? t("auth.authenticatorCode") : t("auth.signInTitle")}
      lead={factorId ? t("auth.codeLead") : t("auth.signInLead")}
      footer={
        factorId ? (
          <button type="button" className="admin-login__link" onClick={() => { setFactorId(null); setCode(""); setError(null); }}>
            {t("auth.useAnotherAccount")}
          </button>
        ) : null
      }
    >
      <form onSubmit={onSubmit} className="admin-login__form">
        {factorId ? (
          <Field label={t("auth.code")} htmlFor="login-code" error={error ?? undefined}>
            <Input
              id="login-code"
              className="admin-login__code"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              autoFocus
              required
            />
          </Field>
        ) : (
          <>
            <Field label={t("auth.email")} htmlFor="login-email">
              <Input id="login-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" autoFocus required />
            </Field>
            <Field label={t("auth.password")} htmlFor="login-password" error={error ?? undefined}>
              <PasswordInput id="login-password" value={password} onChange={setPassword} autoComplete="current-password" invalid={Boolean(error)} />
            </Field>
            <button type="button" className="admin-login__link admin-login__forgot" onClick={() => { setForgot("form"); setError(null); }}>
              {t("auth.forgotPassword")}
            </button>
          </>
        )}
        <CtaButton
          type="submit"
          block
          size="lg"
          disabled={pending}
          label={factorId ? t("auth.verify") : t("auth.signIn")}
          hoverLabel={factorId ? undefined : t("auth.signInHover")}
        />
      </form>
    </AuthCard>
  );
}
