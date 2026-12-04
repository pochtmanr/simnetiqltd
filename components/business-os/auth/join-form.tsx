"use client";

import { useState } from "react";
import { authErrorText, authPost, AuthCard, PasswordInput } from "@/components/business-os/auth/auth-ui";
import { useBosLocale, useBosT } from "@/components/business-os/i18n-provider";
import { CtaButton } from "@/components/business-os/ui/cta";
import { ClockIcon } from "@/components/business-os/ui/icons";
import { Field, Input, Notice } from "@/components/business-os/ui/primitives";
import type { InviteRole } from "@/lib/business-os/team/tokens";

export function JoinForm({ token, invite }: { token: string; invite: { role: InviteRole; expiresAt: string; organization: string } | null }) {
  const t = useBosT();
  const locale = useBosLocale();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!invite) {
    return (
      <AuthCard title={t("auth.join.invalidTitle")}>
        <Notice tone="warn">{t("auth.join.invalidBody")}</Notice>
      </AuthCard>
    );
  }

  const role = t(`auth.roles.${invite.role}`);
  const until = new Date(invite.expiresAt).toLocaleDateString(locale, { day: "numeric", month: "long" });

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (repeat && repeat !== password) {
      setError(t("auth.errors.passwordMismatch"));
      return;
    }
    setPending(true);
    try {
      const joined = await authPost("/api/business-os/auth/invite/accept", { token, email, password });
      if (joined.ok && joined.payload.status === "authenticated") {
        window.location.assign("/admin");
        return;
      }
      // Joined, but the existing account has an authenticator: finish on the sign-in page.
      if (joined.ok) {
        window.location.assign("/login?next=/admin");
        return;
      }
      setError(authErrorText(joined.payload.error, t));
    } catch {
      setError(t("auth.errors.network"));
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthCard title={t("auth.join.title")} lead={t("auth.join.lead", { org: invite.organization, role })}>
      <p className="admin-login__meta">
        <ClockIcon size={14} />
        {t("auth.join.expires", { date: until })}
      </p>
      <form onSubmit={onSubmit} className="admin-login__form">
        <Field label={t("auth.email")} htmlFor="join-email">
          <Input id="join-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" autoFocus required />
        </Field>
        <Field label={t("auth.password")} htmlFor="join-password" hint={t("auth.passwordHint")}>
          <PasswordInput id="join-password" value={password} onChange={setPassword} autoComplete="new-password" />
        </Field>
        <Field label={t("auth.confirmPassword")} htmlFor="join-repeat" error={error ?? undefined} hint={t("auth.join.existingHint")}>
          <Input id="join-repeat" type="password" value={repeat} onChange={(event) => setRepeat(event.target.value)} autoComplete="new-password" aria-invalid={Boolean(error) || undefined} />
        </Field>
        <CtaButton type="submit" block size="lg" disabled={pending} label={t("auth.join.submit")} hoverLabel={t("auth.join.submitHover")} />
      </form>
    </AuthCard>
  );
}
