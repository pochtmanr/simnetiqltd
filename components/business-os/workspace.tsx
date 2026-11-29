import { AdminWorkspace } from "@/components/business-os/admin/shell";
import { IdentityActions } from "@/components/business-os/identity-actions";
import { WorkspaceSection } from "@/components/business-os/sections";
import { StepUpProvider } from "@/components/business-os/step-up";
import { TelegramFrame } from "@/components/business-os/telegram-frame";
import { ToastProvider } from "@/components/business-os/ui/overlay";
import type { IdentityProfile } from "@/lib/business-os/auth/authorize";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { BASES, GRAINS, telegramBack, workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import type { WorkspaceData } from "@/lib/business-os/workspace/load";

const TG_SECTIONS = ["overview", "money", "add", "documents", "more"] as const;

export async function BusinessWorkspace({
  surface,
  base,
  query,
  data,
  profile,
  brokerEnabled,
  telegramConfigured,
}: {
  surface: "admin" | "tg";
  base: "/admin" | "/tg";
  query: WorkspaceQuery;
  data: WorkspaceData;
  profile: IdentityProfile;
  brokerEnabled: boolean;
  telegramConfigured: boolean;
}) {
  const { dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);

  if (surface === "admin") {
    return (
      <TelegramFrame backHref={null}>
        <AdminWorkspace query={query} data={data} profile={profile} brokerEnabled={brokerEnabled} telegramConfigured={telegramConfigured} />
      </TelegramFrame>
    );
  }

  const backHref = telegramBack(query);

  return (
    <TelegramFrame backHref={backHref}>
      <div className="bos flex min-h-full w-full flex-col gap-5 pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
        <ToastProvider>
          <StepUpProvider>
            <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-bg px-4 pb-[env(safe-area-inset-bottom)]">
              <div className="mx-auto grid w-full max-w-lg grid-cols-5">
                {TG_SECTIONS.map((section) => (
                  <a
                    key={section}
                    href={workspaceHref(base, query, { section, metric: null })}
                    aria-current={query.section === section ? "page" : undefined}
                    className={`min-h-11 px-2 py-2 text-center text-xs font-semibold ${query.section === section ? "text-primary" : "text-text-dim"}`}
                  >
                    {t(`tg.tabs.${section}`)}
                  </a>
                ))}
              </div>
            </nav>
            <div className="flex min-w-0 flex-1 flex-col gap-5 px-4 pt-4">
              <header>
                <p className="text-xs font-semibold tracking-wider text-text-dim uppercase">{t("chrome.brand")}</p>
                <h1 className="font-display text-2xl font-bold">{periodTitle(query)}</h1>
              </header>
              <FilterBar base={base} query={query} projects={data.projects} t={t} />
              <WorkspaceSection surface={surface} base={base} query={query} data={data} canWrite={profile.role !== "read_only"} />
              {query.section === "settings" ? (
                <>
                  <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
                    <dt className="text-text-dim">{t("tg.role")}</dt>
                    <dd>{profile.role}</dd>
                    <dt className="text-text-dim">{t("tg.assurance")}</dt>
                    <dd>{profile.assurance}</dd>
                    <dt className="text-text-dim">{t("sections.settings.telegram")}</dt>
                    <dd>{profile.telegramLinked ? t("tg.linked") : t("tg.notLinked")}</dd>
                    <dt className="text-text-dim">{t("tg.sessionBroker")}</dt>
                    <dd>{brokerEnabled ? t("tg.brokerEnabled") : t("tg.brokerOff")}</dd>
                  </dl>
                  <IdentityActions role={profile.role} assurance={profile.assurance} surface={surface} telegramConfigured={telegramConfigured} focus="session" stepUpUntil={profile.stepUpUntil} />
                </>
              ) : null}
              {query.section === "integrations" ? (
                <IdentityActions role={profile.role} assurance={profile.assurance} surface={surface} telegramConfigured={telegramConfigured} focus="integration" projects={data.projects} />
              ) : null}
            </div>
          </StepUpProvider>
        </ToastProvider>
      </div>
    </TelegramFrame>
  );
}

function periodTitle(query: WorkspaceQuery): string {
  if (query.grain === "year") return query.anchor.slice(0, 4);
  if (query.grain === "month") {
    const year = Number(query.anchor.slice(0, 4));
    const month = Number(query.anchor.slice(5, 7));
    const day = Number(query.anchor.slice(8, 10));
    return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "Europe/London" }).format(new Date(Date.UTC(year, month - 1, day, 12)));
  }
  const format = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/London",
  });
  return `${format.format(new Date(query.from))} to ${format.format(new Date(query.to))}`;
}

function filterSummary(query: WorkspaceQuery, projects: { slug: string; name: string }[], t: BosTranslate): string {
  const grain = query.grain === "month" ? t("tg.month") : query.grain === "year" ? t("tg.year") : t("tg.custom");
  const project = query.project ? (projects.find((item) => item.slug === query.project)?.name ?? query.project) : t("chrome.allProjects");
  return `${grain} · ${query.basis.replaceAll("_", " ")} · ${query.anchor} · ${project}`;
}

function FilterBar({
  base,
  query,
  projects,
  t,
}: {
  base: "/admin" | "/tg";
  query: WorkspaceQuery;
  projects: { slug: string; name: string }[];
  t: BosTranslate;
}) {
  const fieldClass = "min-h-11 rounded-xl border border-border bg-bg px-3 text-base";
  const fields = (
    <>
      <input type="hidden" name="section" value={query.section} />
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("tg.filters.grain")}</span>
        <select name="grain" defaultValue={query.grain} className={fieldClass}>
          {GRAINS.map((grain) => (
            <option key={grain} value={grain}>
              {grain}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("tg.filters.basis")}</span>
        <select name="basis" defaultValue={query.basis} className={fieldClass}>
          {BASES.map((basis) => (
            <option key={basis} value={basis}>
              {basis}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("tg.filters.anchor")}</span>
        <input name="anchor" type="date" defaultValue={query.anchor} className={fieldClass} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("tg.filters.project")}</span>
        <select name="project" defaultValue={query.project ?? ""} className={fieldClass}>
          <option value="">{t("tg.filters.allProjects")}</option>
          {projects.map((project) => (
            <option key={project.slug} value={project.slug}>
              {project.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("tg.filters.from")}</span>
        <input name="from" defaultValue={query.from} className={fieldClass} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("tg.filters.to")}</span>
        <input name="to" defaultValue={query.to} className={fieldClass} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("tg.filters.currency")}</span>
        <input name="currency" defaultValue={query.currency ?? ""} maxLength={3} className={fieldClass} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("tg.filters.source")}</span>
        <input name="source" defaultValue={query.source ?? ""} className={fieldClass} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t("tg.filters.status")}</span>
        <input name="status" defaultValue={query.status ?? ""} className={fieldClass} />
      </label>
      <p className="text-xs text-text-dim">{t("tg.filters.windowHint", { from: query.from, to: query.to })}</p>
      <div>
        <button type="submit" className="min-h-11 w-fit rounded-xl bg-primary px-4 text-sm font-semibold text-white">
          {t("chrome.applyFilters")}
        </button>
      </div>
    </>
  );
  return (
    <details className="rounded-2xl border border-border bg-surface">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-3 text-sm [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1 truncate font-semibold">{filterSummary(query, projects, t)}</span>
        <span className="font-semibold text-primary">{t("chrome.filters")}</span>
      </summary>
      <form action={base} className="grid gap-3 border-t border-border p-3">
        {fields}
      </form>
    </details>
  );
}
