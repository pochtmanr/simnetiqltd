import { AppsKpis } from "@/components/business-os/admin/sections/apps-kpis";
import { hasProjectLogo, ProjectLogo } from "@/components/project-logo";
import { sectionIcon } from "@/components/business-os/admin/nav-icons";
import { ProjectLiveDot } from "@/components/business-os/admin/project-status";
import { TaskMeta } from "@/components/business-os/admin/sections/task-meta";
import { isClosed } from "@/lib/business-os/tasks/types";
import { AttentionCard, HeadlineKpis } from "@/components/business-os/admin/sections/overview";
import { OpsKpis } from "@/components/business-os/admin/sections/ops-kpis";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { ChevronRightIcon, GoogleAnalyticsIcon, TimelineIcon, UserIcon } from "@/components/business-os/ui/icons";
import { Card, CardHead, EmptyState, Notice, Section, StatusPill } from "@/components/business-os/ui/primitives";
import { londonDate } from "@/lib/business-os/finance/london";
import { PROJECT_STACKS } from "@/lib/business-os/projects/stack";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { mauFor, sourceStateFor } from "@/lib/business-os/workspace/derive";
import { formatDate, groupDigits, periodLabel } from "@/lib/business-os/workspace/format";
import type { ProjectRow, UpcomingRow, WorkspaceData } from "@/lib/business-os/workspace/load";

const BASE = "/admin" as const;

const KIND_KEYS: Record<string, string> = {
  finance_due: "sections.today.kinds.finance_due",
  recurring_expectation: "sections.today.kinds.recurring_expectation",
  service_renewal: "sections.today.kinds.service_renewal",
  service_due: "sections.today.kinds.service_due",
  manual: "sections.today.kinds.manual",
};

/** Kinds that still need action once their date has passed; past manual events are simply over. */
const ACTIONABLE = new Set(["finance_due", "recurring_expectation", "service_renewal", "service_due"]);

export async function Today({ query, data }: { query: WorkspaceQuery; data: WorkspaceData }) {
  const { dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  const link = (section: string) => workspaceHref(BASE, query, { section, metric: null });
  return (
    // Two columns on wide screens. On narrow ones the wrappers dissolve and CSS `order` restores the single-column reading order.
    <div className="bos-dash">
      {/* How the month is going, then the products. The rail is what needs you. Company details live in the Company panel. */}
      <div className="bos-dash__main">
        <div className="bos-dash__slot flex flex-col gap-6" data-slot="kpis">
          <Section title={periodLabel(query)} description={t("sections.today.headlineDesc")} actions={<SectionLink href={link("overview")}>{t("sections.today.openOverview")}</SectionLink>}>
            <HeadlineKpis query={query} data={data} users salesOnly t={t} />
          </Section>
          <Section title={t("sections.today.ops.title")} description={t("sections.today.ops.desc")} actions={<SectionLink href={link("servers")}>{t("sections.today.openServers")}</SectionLink>}>
            <OpsKpis query={query} data={data} t={t} />
          </Section>
          <Section title={t("sections.rc.appsTitle")} description={t("sections.rc.appsDesc")} actions={<SectionLink href={link("subscriptions")}>{t("sections.today.openRevenueCat")}</SectionLink>}>
            <AppsKpis query={query} data={data} t={t} />
          </Section>
        </div>
        <div className="bos-dash__slot" data-slot="hubs">
          <ProjectList query={query} data={data} t={t} />
        </div>
      </div>
      <aside className="bos-dash__rail">
        <div className="bos-dash__slot" data-slot="attention">
          <AttentionCard query={query} data={data} t={t} />
        </div>
        <div className="bos-dash__slot" data-slot="steps">
          <NextSteps tasks={data.tasks} projects={data.projects} href={link("tasks")} t={t} />
        </div>
        <div className="bos-dash__slot" data-slot="upnext">
          <UpNext upcoming={data.upcoming} href={link("timeline")} t={t} />
        </div>
      </aside>
    </div>
  );
}

function NextSteps({ tasks, projects, href, t }: { tasks: WorkspaceData["tasks"]; projects: ProjectRow[]; href: string; t: BosTranslate }) {
  if (!tasks || "error" in tasks) return null;
  const today = londonDate(new Date());
  const open = tasks.rows.filter((task) => !isClosed(task));
  return (
    <Card tone="accent">
      <CardHead title={<IconTitle section="tasks">{t("sections.today.tasks")}</IconTitle>} meta={t("sections.today.openMeta", { n: String(open.length) })} actions={<a className="bos-caption bos-link" href={href}>{t("sections.today.allTasks")}</a>} />
      {open.length === 0 ? (
        <EmptyState icon={<TimelineIcon />} title={t("sections.today.nothingOpen")}>
          {t("sections.today.nothingOpenBody")}
        </EmptyState>
      ) : (
        <ul className="bos-rows">
          {open.slice(0, 5).map((task) => (
            <li key={task.id}>
              <a className="bos-row" href={`${href}&task=${task.id}`}>
                <span className="bos-row__main">
                  <span className="bos-row__title">{task.title}</span>
                  <TaskMeta task={task} today={today} projects={projects} />
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The link at the right of a Dashboard row's heading, to the tab the row summarises. */
function SectionLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a className="bos-caption bos-link bos-section-link" href={href}>
      {children}
      <ChevronRightIcon size={12} />
    </a>
  );
}

/** A card title led by its section's side-menu icon, so the card and the menu entry read as the same place. */
function IconTitle({ section, children }: { section: string; children: React.ReactNode }) {
  return (
    <span className="bos-icon-title">
      {sectionIcon(section, 16)}
      {children}
    </span>
  );
}

function Mau({ value, t }: { value: number | null; t: BosTranslate }) {
  return (
    <span className="bos-project-row__stat" title={t("sections.today.mauTitle")}>
      <span className="bos-num">{value === null ? "—" : groupDigits(String(value))}</span>
      <span className="bos-caption inline-flex items-center gap-1">
        <GoogleAnalyticsIcon size={12} />
        {t("sections.today.monthlyUsers")}
      </span>
    </span>
  );
}

/** Every product at a glance: is it up, is its data flowing, how many people use it. The detail lives on the project's own tab. */
function Registered({ value, t }: { value: number; t: BosTranslate }) {
  return (
    <span className="bos-project-row__stat max-sm:hidden" title={t("sections.accounts.registered")}>
      <span className="bos-num">{groupDigits(String(value))}</span>
      <span className="bos-caption inline-flex items-center gap-1">
        <UserIcon size={12} />
        {t("sections.accounts.registeredShort")}
      </span>
    </span>
  );
}

function ProjectList({ query, data, t }: { query: WorkspaceQuery; data: WorkspaceData; t: BosTranslate }) {
  return (
    <Card>
      <CardHead
        title={<IconTitle section="projects">{t("sections.today.projectsTitle")}</IconTitle>}
        meta={t("sections.today.projectsMeta")}
        actions={<a className="bos-caption bos-link" href={workspaceHref(BASE, query, { section: "projects", metric: null })}>{t("sections.projects.allProjects")}</a>}
      />
      <ul className="bos-rows">
        {PROJECT_STACKS.map((stack) => {
          const tracked = data.projects.some((row) => row.slug === stack.slug);
          const source = tracked ? sourceStateFor(data, stack.slug, t) : null;
          const registered = data.accounts?.find((item) => item.projectSlug === stack.slug)?.summary?.registered;
          return (
            <li key={stack.slug}>
              <a className="bos-row bos-project-row" href={workspaceHref(BASE, query, { section: "project", project: stack.slug, metric: null })}>
                {/* Logos differ in width; one fixed slot keeps the names in a column. */}
                <span className="bos-project-row__logo" aria-hidden>
                  {hasProjectLogo(stack.slug) ? <ProjectLogo project={stack.slug} alt="" size={20} /> : <span className="bos-project-row__initial">{stack.name.slice(0, 1)}</span>}
                </span>
                <span className="bos-row__main">
                  <span className="bos-row__title">{stack.name}</span>
                  <span className="bos-project-row__status">
                    {stack.health ? <ProjectLiveDot urls={stack.health} /> : null}
                    {/* On phones the sync pill crowds the monthly-users figure; the project page still shows it. */}
                    {source ? <span className="bos-project-row__sync"><StatusPill tone={source.tone} label={source.label} compact t={t} /></span> : <span className="bos-caption">{t("sections.projects.notTracked")}</span>}
                  </span>
                </span>
                {registered !== undefined ? <Registered value={registered} t={t} /> : null}
                {tracked ? <Mau value={mauFor(data, stack.slug)} t={t} /> : null}
                <ChevronRightIcon size={16} className="bos-row__chev" />
              </a>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function UpNext({ upcoming, href, t }: { upcoming: WorkspaceData["upcoming"]; href: string; t: BosTranslate }) {
  const today = londonDate(new Date());
  if (!upcoming || "error" in upcoming) {
    return (
      <Card>
        <CardHead title={<IconTitle section="timeline">{t("sections.today.calendar")}</IconTitle>} />
        <div className="p-4">
          <Notice>{t("sections.today.timelineUnavailable")}</Notice>
        </div>
      </Card>
    );
  }
  const overdue = upcoming.rows.filter((row) => row.occursOn < today && ACTIONABLE.has(row.kind));
  const ahead = upcoming.rows.filter((row) => row.occursOn >= today);
  return (
    <Card tone="teal">
      <CardHead title={<IconTitle section="timeline">{t("sections.today.calendar")}</IconTitle>} meta={t("sections.today.next14")} actions={<a className="bos-caption bos-link" href={href}>{t("sections.today.openCalendar")}</a>} />
      {overdue.length + ahead.length === 0 ? (
        <EmptyState icon={<TimelineIcon />} title={t("sections.today.nothingDue")}>
          {t("sections.today.nothingDueBody")}
        </EmptyState>
      ) : (
        <ul className="bos-rows">
          {overdue.map((row) => (
            <UpNextRow key={`${row.kind}-${row.sourceId}-${row.occursOn}`} row={row} overdue t={t} />
          ))}
          {ahead.map((row) => (
            <UpNextRow key={`${row.kind}-${row.sourceId}-${row.occursOn}`} row={row} today={row.occursOn === today} t={t} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function UpNextRow({ row, overdue = false, today = false, t }: { row: UpcomingRow; overdue?: boolean; today?: boolean; t: BosTranslate }) {
  const kindKey = KIND_KEYS[row.kind];
  const kind = kindKey ? t(kindKey) : row.kind;
  const meta = `${kind}${row.projectSlug ? ` · ${row.projectSlug}` : ""} · ${formatDate(`${row.occursOn}T12:00:00Z`)}`;
  return (
    <li className="bos-row">
      <span className="bos-row__main">
        <span className="bos-row__title">{row.title}</span>
        <span className="bos-caption">{meta}</span>
      </span>
      {overdue ? <StatusPill tone="bad" label={t("sections.today.overdue")} t={t} /> : today ? <StatusPill tone="warn" label={t("sections.today.dueToday")} t={t} /> : null}
    </li>
  );
}
