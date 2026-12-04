"use client";

import Link from "next/link";
import { useState } from "react";
import { authErrorText, authPost, AuthCard, PasswordInput } from "@/components/business-os/auth/auth-ui";
import { useBosT } from "@/components/business-os/i18n-provider";
import { CtaButton } from "@/components/business-os/ui/cta";
import { ButtonLink, Field, Input, Notice } from "@/components/business-os/ui/primitives";

export function ResetForm({ token }: { token: string }) {
  const t = useBosT();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (repeat !== password) {
      setError(t("auth.errors.passwordMismatch"));
      return;
    }
    setPending(true);
    try {
      const reset = await authPost("/api/business-os/auth/password/reset", { token, password });
      if (reset.ok) setDone(true);
      else setError(authErrorText(reset.payload.error, t));
    } catch {
      setError(t("auth.errors.network"));
    } finally {
      setPending(false);
    }
  }

  const footer = (
    <Link className="admin-login__link" href="/login">
      {t("auth.backToSignIn")}
    </Link>
  );

  if (!token) {
    return (
      <AuthCard title={t("auth.reset.title")} footer={footer}>
        <Notice tone="warn">{t("auth.reset.missing")}</Notice>
      </AuthCard>
    );
  }

  if (done) {
    return (
      <AuthCard title={t("auth.reset.title")}>
        <Notice tone="ok">{t("auth.reset.done")}</Notice>
        <ButtonLink variant="primary" size="lg" block href="/login">
          {t("auth.signIn")}
        </ButtonLink>
      </AuthCard>
    );
  }

  return (
    <AuthCard title={t("auth.reset.title")} lead={t("auth.reset.lead")} footer={footer}>
      <form onSubmit={onSubmit} className="admin-login__form">
        <Field label={t("auth.newPassword")} htmlFor="reset-password" hint={t("auth.passwordHint")}>
          <PasswordInput id="reset-password" value={password} onChange={setPassword} autoComplete="new-password" autoFocus />
        </Field>
        <Field label={t("auth.confirmPassword")} htmlFor="reset-repeat" error={error ?? undefined}>
          <Input id="reset-repeat" type="password" value={repeat} onChange={(event) => setRepeat(event.target.value)} autoComplete="new-password" required aria-invalid={Boolean(error) || undefined} />
        </Field>
        <CtaButton type="submit" block size="lg" disabled={pending} label={t("auth.reset.save")} hoverLabel={t("auth.reset.saveHover")} />
      </form>
    </AuthCard>
  );
}
