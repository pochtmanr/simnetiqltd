"use client";

import { useCallback, useEffect, useState } from "react";
import { businessGet, businessPost } from "@/components/business-os/business-post";
import { useBosLocale, useBosT } from "@/components/business-os/i18n-provider";
import { CtaButton } from "@/components/business-os/ui/cta";
import { ClockIcon, CopyIcon, LockIcon, MoreIcon, PlusIcon, TrashIcon, UserIcon } from "@/components/business-os/ui/icons";
import { Popover, Sheet, useSheetClose } from "@/components/business-os/ui/overlay";
import { Button, Card, CardHead, Field, Input, Notice, Skeleton } from "@/components/business-os/ui/primitives";

type Member = { id: string; userId: string; email: string; role: "owner" | "admin" | "read_only"; joinedAt: string; lastSignInAt: string | null };
type Invite = { id: string; role: "admin" | "read_only"; createdAt: string; expiresAt: string };
type Team = { members: Member[]; invites: Invite[] };

/** Shows the copyable link with a Copy button that turns into a check. */
function CopyLink({ url, label }: { url: string; label: string }) {
  const t = useBosT();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the field stays selected so the person can copy by hand.
    }
  }
  return (
    <div className="bos-copylink">
      <Input readOnly value={url} aria-label={label} onFocus={(event) => event.currentTarget.select()} />
      <CtaButton label={label} hoverLabel={label} doneLabel={t("common.copied")} done={copied} icon={<CopyIcon size={16} />} onClick={copy} />
    </div>
  );
}

function MemberMenu({ onReset, onRemove }: { onReset: () => void; onRemove: () => void }) {
  const t = useBosT();
  const close = useSheetClose();
  return (
    <div className="flex min-w-52 flex-col" role="menu">
      <button
        type="button"
        role="menuitem"
        className="bos-menu-item"
        onClick={() => {
          close();
          onReset();
        }}
      >
        <LockIcon size={16} />
        {t("sections.settings.team.resetLink")}
      </button>
      <button
        type="button"
        role="menuitem"
        className="bos-menu-item bos-menu-item--bad"
        onClick={() => {
          close();
          onRemove();
        }}
      >
        <TrashIcon size={16} />
        {t("sections.settings.team.remove")}
      </button>
    </div>
  );
}

export function TeamCard({ currentUserId, isOwner }: { currentUserId: string; isOwner: boolean }) {
  const t = useBosT();
  const locale = useBosLocale();
  const confirm = t("sections.settings.team.confirmLabel");
  const [team, setTeam] = useState<Team | null>(null);
  const [failed, setFailed] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [role, setRole] = useState<"admin" | "read_only">("admin");
  const [created, setCreated] = useState<string | null>(null);
  const [resetFor, setResetFor] = useState<{ email: string; url: string } | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await businessGet("/api/business-os/team");
      if (!response.ok) throw new Error("load");
      setTeam((await response.json()) as Team);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const date = (value: string) => new Date(value).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });

  async function run(path: string, body: unknown): Promise<Record<string, unknown> | null> {
    setBusy(true);
    setError(null);
    try {
      const result = await businessPost(path, body, { confirm });
      if (!result.ok) {
        setError(t("sections.settings.team.failed"));
        return null;
      }
      return result.payload;
    } catch {
      setError(t("sections.settings.team.failed"));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function createInvite() {
    const payload = await run("/api/business-os/team/invites", { role });
    if (payload && typeof payload.url === "string") {
      setCreated(payload.url);
      void load();
    }
  }

  async function cancelInvite(id: string) {
    if (await run("/api/business-os/team/invites/revoke", { inviteId: id })) void load();
  }

  async function makeResetLink(member: Member) {
    const payload = await run("/api/business-os/team/reset-link", { membershipId: member.id });
    if (payload && typeof payload.url === "string") setResetFor({ email: member.email, url: payload.url });
  }

  async function removeMember() {
    if (!removing || !reason.trim()) return;
    if (await run("/api/business-os/auth/membership/revoke", { membershipId: removing.id, reason: reason.trim() })) {
      setRemoving(null);
      setReason("");
      void load();
    }
  }

  function closeInvite() {
    setInviteOpen(false);
    setCreated(null);
    setRole("admin");
    setError(null);
  }

  return (
    <Card>
      <CardHead
        title={
          <span className="inline-flex items-center gap-2">
            <UserIcon size={16} />
            {t("sections.settings.team.title")}
            {team ? <span className="bos-chip__count">{team.members.length}</span> : null}
          </span>
        }
        meta={t("sections.settings.team.meta")}
        actions={
          isOwner ? (
            <Button variant="primary" size="sm" onClick={() => setInviteOpen(true)}>
              <PlusIcon size={14} />
              {t("sections.settings.team.invite")}
            </Button>
          ) : null
        }
      />

      {failed ? (
        <div className="p-4">
          <Notice tone="bad" action={<Button size="sm" onClick={() => void load()}>{t("common.retry")}</Button>}>
            {t("sections.settings.team.loadFailed")}
          </Notice>
        </div>
      ) : !team ? (
        <div className="flex flex-col gap-2 p-4" aria-label={t("sections.settings.team.loading")}>
          <Skeleton className="h-11" />
          <Skeleton className="h-11" />
        </div>
      ) : (
        <>
          <ul className="bos-team">
            {team.members.map((member) => {
              const you = member.userId === currentUserId;
              return (
                <li key={member.id} className="bos-team__row">
                  <span className="bos-avatar" aria-hidden>
                    {member.email.charAt(0).toUpperCase()}
                  </span>
                  <span className="bos-team__who">
                    <span className="bos-team__email">
                      {member.email}
                      {you ? <span className="bos-team__you">{t("sections.settings.team.you")}</span> : null}
                    </span>
                    <span className="bos-caption">
                      {member.lastSignInAt ? t("sections.settings.team.lastSeen", { date: date(member.lastSignInAt) }) : t("sections.settings.team.neverSignedIn")}
                    </span>
                  </span>
                  <span className="bos-team__role" data-role={member.role}>
                    {t(`auth.roles.${member.role}`)}
                  </span>
                  {isOwner && !you && member.role !== "owner" ? (
                    <Popover
                      title={t("sections.settings.team.actions", { email: member.email })}
                      ariaLabel={t("sections.settings.team.actions", { email: member.email })}
                      label={<MoreIcon size={16} />}
                      variant="ghost"
                      size="sm"
                      iconOnly
                      align="end"
                    >
                      <MemberMenu onReset={() => void makeResetLink(member)} onRemove={() => setRemoving(member)} />
                    </Popover>
                  ) : (
                    <span className="bos-team__spacer" aria-hidden />
                  )}
                </li>
              );
            })}
          </ul>

          {isOwner && team.invites.length > 0 ? (
            <div className="bos-team__pending">
              <p className="bos-team__label">{t("sections.settings.team.pending")}</p>
              <ul className="bos-team">
                {team.invites.map((invite) => (
                  <li key={invite.id} className="bos-team__row">
                    <span className="bos-avatar bos-avatar--ghost" aria-hidden>
                      <ClockIcon size={16} />
                    </span>
                    <span className="bos-team__who">
                      <span className="bos-team__email">{t("sections.settings.team.pendingRow", { role: t(`auth.roles.${invite.role}`) })}</span>
                      <span className="bos-caption">{t("sections.settings.team.expires", { date: date(invite.expiresAt) })}</span>
                    </span>
                    <Button size="sm" variant="ghost" disabled={busy} aria-label={t("sections.settings.team.cancelInviteAria")} onClick={() => void cancelInvite(invite.id)}>
                      {t("sections.settings.team.cancelInvite")}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {!isOwner ? <p className="bos-caption px-4 pb-4">{t("sections.settings.team.ownerOnly")}</p> : null}
          {error && !inviteOpen && !removing ? (
            <div className="px-4 pb-4">
              <Notice tone="bad">{error}</Notice>
            </div>
          ) : null}
        </>
      )}

      <Sheet open={inviteOpen} onClose={closeInvite} title={t("sections.settings.team.inviteTitle")} kind="dialog">
        <div className="bos-account-form">
          <p className="bos-caption">{t("sections.settings.team.inviteLead")}</p>
          {created ? (
            <>
              <Notice tone="ok">{t("sections.settings.team.linkReady")}</Notice>
              <CopyLink url={created} label={t("sections.settings.team.copyLink")} />
              <div>
                <Button variant="ghost" onClick={() => setCreated(null)}>
                  {t("sections.settings.team.another")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="bos-roles" role="radiogroup" aria-label={t("sections.settings.team.role")}>
                {(["admin", "read_only"] as const).map((value) => (
                  <label key={value} className="bos-role" data-checked={role === value ? "" : undefined}>
                    <input type="radio" name="invite-role" value={value} checked={role === value} onChange={() => setRole(value)} />
                    <span className="bos-role__name">{t(`auth.roles.${value}`)}</span>
                    <span className="bos-caption">{t(value === "admin" ? "auth.roles.adminHint" : "auth.roles.readOnlyHint")}</span>
                  </label>
                ))}
              </div>
              {error ? <Notice tone="bad">{error}</Notice> : null}
              <div>
                <CtaButton
                  disabled={busy}
                  label={t("sections.settings.team.create")}
                  hoverLabel={t("sections.settings.team.createHover")}
                  onClick={() => void createInvite()}
                />
              </div>
            </>
          )}
        </div>
      </Sheet>

      <Sheet open={resetFor !== null} onClose={() => setResetFor(null)} title={t("sections.settings.team.resetLinkTitle", { email: resetFor?.email ?? "" })} kind="dialog">
        <div className="bos-account-form">
          <p className="bos-caption">{t("sections.settings.team.resetLinkLead")}</p>
          {resetFor ? <CopyLink url={resetFor.url} label={t("sections.settings.team.copyLink")} /> : null}
        </div>
      </Sheet>

      <Sheet
        open={removing !== null}
        onClose={() => {
          setRemoving(null);
          setReason("");
          setError(null);
        }}
        title={t("sections.settings.team.removeTitle", { email: removing?.email ?? "" })}
        kind="dialog"
        footer={
          <Button variant="danger" disabled={busy || !reason.trim()} onClick={() => void removeMember()}>
            {t("sections.settings.team.remove")}
          </Button>
        }
      >
        <div className="bos-account-form">
          <p className="bos-caption">{t("sections.settings.team.removeLead")}</p>
          <Field label={t("sections.settings.team.reason")} htmlFor="remove-reason" error={error ?? undefined}>
            <Input id="remove-reason" value={reason} onChange={(event) => setReason(event.target.value)} placeholder={t("sections.settings.team.reasonPlaceholder")} autoFocus maxLength={200} />
          </Field>
        </div>
      </Sheet>
    </Card>
  );
}
