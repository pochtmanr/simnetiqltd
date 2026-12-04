"use client";

import { useState, type ReactNode } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { BosLocaleSwitcher } from "@/components/business-os/locale-switcher";
import { EyeIcon, EyeOffIcon } from "@/components/business-os/ui/icons";
import { Input } from "@/components/business-os/ui/primitives";
import { Logo } from "@/components/logo";

/** CSRF header for the signed-out auth routes. */
export async function authHeaders(): Promise<HeadersInit> {
  const response = await fetch("/api/business-os/auth/csrf", { credentials: "same-origin" });
  const payload = (await response.json().catch(() => null)) as { csrf?: string } | null;
  const fromBody = typeof payload?.csrf === "string" ? payload.csrf : "";
  const raw = document.cookie.split("; ").find((row) => row.startsWith("bos_csrf="));
  const token = fromBody || (raw ? decodeURIComponent(raw.slice("bos_csrf=".length)) : "");
  if (!token) throw new Error("csrf_missing");
  return { "content-type": "application/json", "x-business-os-csrf": token };
}

export async function authPost(path: string, body: unknown): Promise<{ ok: boolean; status: number; payload: Record<string, unknown> }> {
  const response = await fetch(path, { method: "POST", credentials: "same-origin", headers: await authHeaders(), body: JSON.stringify(body) });
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: response.ok, status: response.status, payload };
}

/** Centered card for sign-in, invite and reset pages: brand, title, lead, then the form. */
export function AuthCard({ title, lead, children, footer }: { title: ReactNode; lead?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const t = useBosT();
  return (
    <div className="bos admin-login">
      <div className="admin-login__corner">
        <BosLocaleSwitcher />
      </div>
      <div className="admin-login__panel">
        <div className="admin-login__brand">
          <Logo width={26} height={26} />
          <span>{t("chrome.brand")}</span>
        </div>
        <div className="admin-login__card bos-card">
          <header className="admin-login__head">
            <h1 className="admin-login__title">{title}</h1>
            {lead ? <p className="admin-login__lead">{lead}</p> : null}
          </header>
          {children}
        </div>
        {footer ? <div className="admin-login__footer">{footer}</div> : null}
      </div>
    </div>
  );
}

/** Password input with a show/hide eye and a Caps Lock warning. */
export function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
  autoFocus,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  autoFocus?: boolean;
  invalid?: boolean;
}) {
  const t = useBosT();
  const [shown, setShown] = useState(false);
  const [caps, setCaps] = useState(false);
  const label = shown ? t("auth.hidePassword") : t("auth.showPassword");
  return (
    <>
      <div className="bos-pass">
        <Input
          id={id}
          type={shown ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyUp={(event) => setCaps(event.getModifierState("CapsLock"))}
          onBlur={() => setCaps(false)}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          aria-invalid={invalid || undefined}
          required
        />
        <button type="button" className="bos-pass__eye" aria-label={label} title={label} aria-pressed={shown} onClick={() => setShown(!shown)}>
          {shown ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
        </button>
      </div>
      {caps ? <p className="bos-field__hint bos-pass__caps">{t("auth.capsLock")}</p> : null}
    </>
  );
}

/** Maps the auth routes' error codes to a sentence. */
export function authErrorText(code: unknown, t: (path: string) => string): string {
  switch (code) {
    case "invalid_credentials":
      return t("auth.errors.invalidCredentials");
    case "business_os_unconfigured":
      return t("auth.errors.unconfigured");
    case "csrf":
      return t("auth.errors.csrf");
    case "rate_limited":
      return t("auth.errors.rateLimited");
    case "password_too_short":
      return t("auth.errors.passwordTooShort");
    case "password_too_long":
      return t("auth.errors.passwordTooLong");
    case "existing_account":
      return t("auth.errors.existingAccount");
    case "invite_invalid":
      return t("auth.errors.inviteInvalid");
    case "link_invalid":
      return t("auth.reset.invalid");
    default:
      return t("auth.errors.generic");
  }
}
