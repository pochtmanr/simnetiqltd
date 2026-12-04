import type { ReactNode } from "react";
import { AppSettings } from "@/components/business-os/admin/chrome";
import { IdentityActions } from "@/components/business-os/identity-actions";
import { PasswordCard } from "@/components/business-os/admin/sections/account/password-card";
import { TeamCard } from "@/components/business-os/admin/sections/account/team-card";
import { AppIcon, ChevronDownIcon, InfoIcon, LockIcon, RegistryIcon, ServerIcon, SettingsIcon } from "@/components/business-os/ui/icons";
import { Card, CardHead, EmptyState, Section, StatusPill } from "@/components/business-os/ui/primitives";
import type { IdentityProfile } from "@/lib/business-os/auth/authorize";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { humanize } from "@/lib/business-os/workspace/format";

function laterCopy(section: string, t: BosTranslate): { title: string; icon: ReactNode; body: string } {
  const key = section === "appstore" || section === "records" ? section : "records";
  return {
    title: t(`sections.settings.later.${key}.title`),
    icon: key === "appstore" ? <AppIcon /> : <RegistryIcon />,
    body: t(`sections.settings.later.${key}.body`),
  };
}

export async function Later({ section }: { section: string }) {
  const { dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  const item = laterCopy(section, t);
  return (
    <Card>
      <EmptyState icon={item.icon} title={item.title}>
        <p>{item.body}</p>
        <p className="mt-2">{t("sections.settings.laterNotAvailable")}</p>
      </EmptyState>
    </Card>
  );
}

export async function Settings({
  profile,
  brokerEnabled,
  telegramConfigured,
}: {
  profile: IdentityProfile;
  brokerEnabled: boolean;
  telegramConfigured: boolean;
}) {
  const { dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);

  const who = profile.email || humanize(profile.organizationSlug) || t("sections.settings.account");
  const signInRows: [ReactNode, string, ReactNode][] = [
    [
      <LockIcon key="i" size={16} />,
      t("sections.settings.signInStrength"),
      profile.assurance === "aal2" ? (
        <StatusPill status="verified" label={profile.stepUpUntil ? t("sections.settings.pillTelegramConfirmed") : t("sections.settings.pillTwoFactor")} t={t} />
      ) : (
        <StatusPill status="unverified" label={t("sections.settings.pillPasswordOnly")} t={t} />
      ),
    ],
    [
      <AppIcon key="i" size={16} />,
      t("sections.settings.telegram"),
      profile.telegramLinked ? (
        <StatusPill status="ok" label={t("sections.settings.pillLinked")} t={t} />
      ) : (
        <StatusPill status="unconfigured" label={t("sections.settings.pillNotLinked")} t={t} />
      ),
    ],
  ];
  const detailRows: [ReactNode, string, ReactNode][] = [
    [<RegistryIcon key="i" size={16} />, t("sections.settings.account"), humanize(profile.organizationSlug)],
    [<ServerIcon key="i" size={16} />, t("sections.settings.sessionBroker"), brokerEnabled ? t("sections.settings.brokerEnabled") : t("sections.settings.brokerOff")],
  ];

  return (
    <div className="bos-account">
      <Card className="bos-profile">
        <span className="bos-avatar bos-avatar--lg" aria-hidden>
          {who.charAt(0).toUpperCase()}
        </span>
        <span className="bos-profile__who">
          <span className="bos-caption">{t("sections.settings.signedInAs")}</span>
          <span className="bos-profile__name">{who}</span>
        </span>
        <span className="bos-team__role" data-role={profile.role}>
          {t(`auth.roles.${profile.role}`)}
        </span>
      </Card>

      <div className="bos-account__cols">
        <Section id="security" title={t("sections.settings.security")}>
          <div className="bos-account__stack">
            <PasswordCard />
            <Card>
              <CardHead title={t("sections.settings.signInTitle")} />
              <SettingRows rows={signInRows} />
              <div className="bos-account__trust">
                <p className="bos-caption">{t("sections.settings.securityMeta")}</p>
                <IdentityActions role={profile.role} assurance={profile.assurance} surface="admin" telegramConfigured={telegramConfigured} focus="session" stepUpUntil={profile.stepUpUntil} />
              </div>
            </Card>
          </div>
        </Section>
        <Section id="team" title={t("sections.settings.team.title")}>
          <TeamCard currentUserId={profile.userId} isOwner={profile.role === "owner"} />
        </Section>
      </div>

      <div className="bos-accs">
        <details className="bos-acc bos-card">
          <summary className="bos-acc__head">
            <SettingsIcon size={16} />
            <span className="bos-h3">{t("sections.settings.preferences")}</span>
            <ChevronDownIcon size={16} className="bos-acc__chev" />
          </summary>
          <div className="p-4 md:p-5">
            <AppSettings />
          </div>
        </details>
        <details className="bos-acc bos-card">
          <summary className="bos-acc__head">
            <InfoIcon size={16} />
            <span className="bos-h3">{t("sections.settings.details")}</span>
            <ChevronDownIcon size={16} className="bos-acc__chev" />
          </summary>
          <SettingRows rows={detailRows} />
        </details>
      </div>
    </div>
  );
}

function SettingRows({ rows }: { rows: [ReactNode, string, ReactNode][] }) {
  return (
    <ul className="bos-setting-list">
      {rows.map(([icon, label, value]) => (
        <li key={label} className="bos-setting-row">
          <span className="bos-setting-row__icon" aria-hidden>
            {icon}
          </span>
          <span className="bos-setting-row__label">{label}</span>
          <span className="bos-setting-row__value">{value}</span>
        </li>
      ))}
    </ul>
  );
}
