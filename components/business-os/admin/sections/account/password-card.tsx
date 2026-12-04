"use client";

import { useState } from "react";
import { PasswordInput } from "@/components/business-os/auth/auth-ui";
import { businessPost } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import { CtaButton } from "@/components/business-os/ui/cta";
import { LockIcon } from "@/components/business-os/ui/icons";
import { Card, CardHead, Field, Input } from "@/components/business-os/ui/primitives";

export function PasswordCard() {
  const t = useBosT();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState<{ field: "current" | "next" | "repeat"; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setDone(false);
    if (next !== repeat) {
      setError({ field: "repeat", text: t("auth.errors.passwordMismatch") });
      return;
    }
    setPending(true);
    try {
      const changed = await businessPost("/api/business-os/auth/password", { current, next });
      if (changed.ok) {
        setDone(true);
        setCurrent("");
        setNext("");
        setRepeat("");
        return;
      }
      const code = changed.payload.error;
      if (code === "invalid_credentials") setError({ field: "current", text: t("sections.settings.wrongCurrent") });
      else if (code === "password_too_short") setError({ field: "next", text: t("auth.errors.passwordTooShort") });
      else if (code === "password_too_long") setError({ field: "next", text: t("auth.errors.passwordTooLong") });
      else if (code === "rate_limited") setError({ field: "current", text: t("auth.errors.rateLimited") });
      else setError({ field: "repeat", text: t("auth.errors.generic") });
    } catch {
      setError({ field: "repeat", text: t("auth.errors.network") });
    } finally {
      setPending(false);
    }
  }

  const errorFor = (field: "current" | "next" | "repeat") => (error?.field === field ? error.text : undefined);

  return (
    <Card>
      <CardHead
        title={
          <span className="inline-flex items-center gap-2">
            <LockIcon size={16} />
            {t("sections.settings.passwordTitle")}
          </span>
        }
        meta={t("sections.settings.passwordMeta")}
      />
      <form onSubmit={onSubmit} className="bos-account-form" onChange={() => setDone(false)}>
        <Field label={t("sections.settings.currentPassword")} htmlFor="pw-current" error={errorFor("current")}>
          <PasswordInput id="pw-current" value={current} onChange={setCurrent} autoComplete="current-password" invalid={Boolean(errorFor("current"))} />
        </Field>
        <Field label={t("auth.newPassword")} htmlFor="pw-next" error={errorFor("next")} hint={t("auth.passwordHint")}>
          <PasswordInput id="pw-next" value={next} onChange={setNext} autoComplete="new-password" invalid={Boolean(errorFor("next"))} />
        </Field>
        <Field label={t("auth.confirmPassword")} htmlFor="pw-repeat" error={errorFor("repeat")}>
          <Input id="pw-repeat" type="password" value={repeat} onChange={(event) => setRepeat(event.target.value)} autoComplete="new-password" required aria-invalid={Boolean(errorFor("repeat")) || undefined} />
        </Field>
        <div>
          <CtaButton
            type="submit"
            disabled={pending}
            done={done}
            label={t("sections.settings.changePassword")}
            hoverLabel={t("sections.settings.changePasswordHover")}
            doneLabel={t("sections.settings.passwordChanged")}
          />
        </div>
      </form>
    </Card>
  );
}
