import type { ReactNode } from "react";
import { AppSettings } from "@/components/business-os/admin/chrome";
import { IdentityActions } from "@/components/business-os/identity-actions";
import { AppIcon, ProjectIcon, RegistryIcon, SparkIcon } from "@/components/business-os/ui/icons";
import { Card, CardHead, EmptyState, KeyValues, Section, StatusPill } from "@/components/business-os/ui/primitives";
import type { IdentityProfile } from "@/lib/business-os/auth/authorize";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { humanize } from "@/lib/business-os/workspace/format";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";

export async function Projects({ data }: { data: WorkspaceData }) {
  const { dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  const exclusions = data.company.report?.exclusions ?? data.byProject.flatMap((project) => project.report?.exclusions ?? []);
  if (data.projects.length === 0) {
    return (
      <Card>
        <EmptyState icon={<ProjectIcon />} title={t("sections.settings.noProjectsTitle")} />
      </Card>
    );
  }
  return (
    <Card className="overflow-hidden">
      <table className="bos-table" aria-label={t("sections.settings.projectsAria")}>
        <thead>
          <tr>
            <th>{t("sections.settings.colProject")}</th>
            <th>{t("sections.settings.colState")}</th>
            <th>{t("sections.settings.colReporting")}</th>
            <th className="hidden md:table-cell">{t("sections.settings.colNote")}</th>
          </tr>
        </thead>
        <tbody>
          {data.projects.map((project) => {
            const exclusion = exclusions.find((item) => item.projectSlug === project.slug);
            return (
              <tr key={project.id}>
                <td>
                  <span className="font-medium">{project.name}</span>
                  <span className="bos-caption block bos-mono">{project.slug}</span>
                </td>
                <td>
                  <StatusPill status={project.state} label={humanize(project.state)} t={t} />
                </td>
                <td>
                  {project.reportingEnabled ? (
                    <StatusPill status="active" label={t("sections.settings.reportingOn")} t={t} />
                  ) : (
                    <StatusPill status="unconfigured" label={t("sections.settings.reportingDisabled")} t={t} />
                  )}
                </td>
                <td className="bos-caption hidden md:table-cell">{exclusion ? humanize(exclusion.reason) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

function laterCopy(section: string, t: BosTranslate): { title: string; icon: ReactNode; body: string } {
  const key = section === "ask" || section === "appstore" || section === "records" ? section : "records";
  return {
    title: t(`sections.settings.later.${key}.title`),
    icon: key === "ask" ? <SparkIcon /> : key === "appstore" ? <AppIcon /> : <RegistryIcon />,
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

  return (
    <div className="bos-settings">
      <Section title={t("sections.settings.account")}>
        <Card pad>
          <KeyValues
            rows={[
              [t("sections.settings.role"), humanize(profile.role)],
              [
                t("sections.settings.signInStrength"),
                profile.assurance === "aal2" ? (
                  <StatusPill
                    key="a"
                    status="verified"
                    label={profile.stepUpUntil ? t("sections.settings.pillTelegramConfirmed") : t("sections.settings.pillTwoFactor")}
                    t={t}
                  />
                ) : (
                  <StatusPill key="a" status="unverified" label={t("sections.settings.pillPasswordOnly")} t={t} />
                ),
              ],
              [
                t("sections.settings.telegram"),
                profile.telegramLinked ? (
                  <StatusPill key="t" status="ok" label={t("sections.settings.pillLinked")} t={t} />
                ) : (
                  <StatusPill key="t" status="unconfigured" label={t("sections.settings.pillNotLinked")} t={t} />
                ),
              ],
              [t("sections.settings.sessionBroker"), brokerEnabled ? t("sections.settings.brokerEnabled") : t("sections.settings.brokerOff")],
            ]}
          />
        </Card>
      </Section>
      <Section title={t("sections.settings.security")}>
        <Card tone={profile.assurance === "aal2" ? "ok" : "warn"}>
          <CardHead title={t("sections.settings.securityTitle")} meta={t("sections.settings.securityMeta")} />
          <div className="p-4 md:p-5">
            <IdentityActions role={profile.role} assurance={profile.assurance} surface="admin" telegramConfigured={telegramConfigured} focus="session" stepUpUntil={profile.stepUpUntil} />
          </div>
        </Card>
      </Section>
      <Section title={t("sections.settings.settings")}>
        <Card pad>
          <AppSettings />
        </Card>
      </Section>
    </div>
  );
}