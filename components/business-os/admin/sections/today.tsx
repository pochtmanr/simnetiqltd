import { hasProjectLogo, ProjectLogo } from "@/components/project-logo";
import { sectionIcon } from "@/components/business-os/admin/nav-icons";
import { ProjectLiveDot, ProjectLiveList } from "@/components/business-os/admin/project-status";
import { isClosed, TaskMeta } from "@/components/business-os/admin/sections/task-meta";
import { CompanyStrip } from "@/components/business-os/admin/sections/company-strip";
import { AttentionCard, HeadlineKpis, SourceFreshness } from "@/components/business-os/admin/sections/overview";
import { KpiCard } from "@/components/business-os/admin/parts";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { AudienceIcon, ChevronRightIcon, ExternalIcon, ServerIcon, TimelineIcon } from "@/components/business-os/ui/icons";
import { Card, CardHead, EmptyState, Notice, Section, StatusPill } from "@/components/business-os/ui/primitives";
import { londonDate } from "@/lib/business-os/finance/london";
import { brandIcon, PROJECT_STACKS, type ProjectStack, type ServerProvider, type StackGroup, type StackLink } from "@/lib/business-os/projects/stack";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { mauFor, sourceStateFor, type SourceState } from "@/lib/business-os/workspace/derive";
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
      <div className="bos-dash__main">
        <div className="bos-dash__slot" data-slot="company">
          <CompanyStrip query={query} checklist={data.checklist} t={t} />
        </div>
        <div className="bos-dash__slot" data-slot="hubs">
          <ProjectList query={query} data={data} t={t} />
        </div>
        <div className="bos-dash__slot" data-slot="kpis">
          <Section title={periodLabel(query)} description={t("sections.today.headlineDesc")}>
            <HeadlineKpis query={query} data={data} users t={t} />
          </Section>
        </div>
      </div>
      <aside className="bos-dash__rail">
        <div className="bos-dash__slot" data-slot="steps">
          <NextSteps tasks={data.tasks} projects={data.projects} href={link("tasks")} t={t} />
        </div>
        <div className="bos-dash__slot" data-slot="attention">
          <AttentionCard query={query} data={data} t={t} />
        </div>
        <div className="bos-dash__slot" data-slot="upnext">
          <UpNext upcoming={data.upcoming} href={link("timeline")} t={t} />
        </div>
        <div className="bos-dash__slot" data-slot="sources">
          <SourceFreshness data={data} href={link("integrations")} t={t} />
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
            <li key={task.id} className="bos-row">
              <span className="bos-row__main">
                <span className="bos-row__title">{task.title}</span>
                <TaskMeta task={task} today={today} projects={projects} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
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
      <span className="bos-caption">{t("sections.today.monthlyUsers")}</span>
    </span>
  );
}

/** Every product at a glance: is it up, is its data flowing, how many people use it. The detail lives on the project's own tab. */
function ProjectList({ query, data, t }: { query: WorkspaceQuery; data: WorkspaceData; t: BosTranslate }) {
  return (
    <Card>
      <CardHead title={t("sections.today.projectsTitle")} meta={t("sections.today.projectsMeta")} />
      <ul className="bos-rows">
        {PROJECT_STACKS.map((stack) => {
          const tracked = data.projects.some((row) => row.slug === stack.slug);
          const source = tracked ? sourceStateFor(data, stack.slug, t) : null;
          return (
            <li key={stack.slug}>
              <a className="bos-row bos-project-row" href={workspaceHref(BASE, query, { section: "project", project: stack.slug, metric: null })}>
                {/* Logos differ in width; one fixed slot keeps the names in a column. */}
                <span className="bos-project-row__logo" aria-hidden>
                  {hasProjectLogo(stack.slug) ? <ProjectLogo project={stack.slug} alt="" size={26} /> : null}
                </span>
                <span className="bos-row__main">
                  <span className="bos-row__title">{stack.name}</span>
                  <span className="bos-project-row__status">
                    {stack.health ? <ProjectLiveDot urls={stack.health} /> : null}
                    {source ? <StatusPill tone={source.tone} label={source.label} compact t={t} /> : null}
                  </span>
                </span>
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

/** One project's own page: its figures link, data source, monthly users, sites, consoles and servers. */
export async function ProjectPage({ query, data }: { query: WorkspaceQuery; data: WorkspaceData }) {
  const { dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);
  const stack = PROJECT_STACKS.find((item) => item.slug === query.project);
  if (!stack) {
    return <Notice tone="warn">{t("sections.today.noProject", { name: query.project ?? "—" })}</Notice>;
  }
  const tracked = data.projects.some((row) => row.slug === stack.slug);
  return (
    <ProjectHub
      stack={stack}
      source={tracked ? sourceStateFor(data, stack.slug, t) : null}
      mau={tracked ? mauFor(data, stack.slug) : null}
      overviewHref={workspaceHref(BASE, query, { section: "overview", project: stack.slug, metric: null })}
      sourcesHref={workspaceHref(BASE, query, { section: "integrations", project: null, metric: null })}
      trafficHref={workspaceHref(BASE, query, { section: "traffic", project: stack.slug, metric: null })}
      t={t}
    />
  );
}

/** One product's sites, consoles and servers, grouped so everything about it is in one place. */
function ProjectHub({
  stack,
  source,
  mau,
  overviewHref,
  sourcesHref,
  trafficHref,
  t,
}: {
  stack: ProjectStack;
  /** Null for a stack with no business_os.projects row: it has nothing to report yet. */
  source: SourceState | null;
  mau: number | null;
  overviewHref: string;
  sourcesHref: string;
  trafficHref: string;
  t: BosTranslate;
}) {
  // Infrastructure on the left; money, sites and consoles on the right, money first.
  const infra = stack.groups.filter((group) => INFRA_GROUPS.has(group.title));
  const other = stack.groups.filter((group) => !INFRA_GROUPS.has(group.title));
  const product = [...other.filter((group) => group.title === FINANCE_GROUP), ...other.filter((group) => group.title !== FINANCE_GROUP)];
  const serverCount = stack.servers?.reduce((sum, host) => sum + host.servers.length, 0) ?? 0;
  return (
    <div className="bos-hub">
      <Card>
        <CardHead
          title={
            <span className="flex items-center gap-2">
              {hasProjectLogo(stack.slug) ? <ProjectLogo project={stack.slug} alt="" size={22} /> : null}
              {stack.name}
              {stack.health ? <ProjectLiveDot urls={stack.health} /> : null}
            </span>
          }
          meta={stack.tagline}
          actions={
            source ? (
              <a className="bos-caption bos-link" href={overviewHref}>
                {t("sections.today.figures")}
              </a>
            ) : null
          }
        />
        {source ? (
          <div className="bos-hub-group">
            <p className="bos-label">{t("sections.today.data")}</p>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <a href={sourcesHref} title={t("sections.today.openSources")}>
                <StatusPill tone={source.tone} label={source.label} t={t} />
              </a>
            </div>
          </div>
        ) : null}
        {stack.health ? (
          <div className="bos-hub-group">
            <p className="bos-label">{t("sections.today.live")}</p>
            <ProjectLiveList urls={stack.health} />
          </div>
        ) : null}
      </Card>
      {source ? (
        <div className="bos-kpis">
          <KpiCard
            label={t("sections.overview.kpiUsers")}
            icon={<AudienceIcon />}
            value={mau === null ? "—" : groupDigits(String(mau))}
            href={trafficHref}
            caption={mau === null ? t("sections.overview.noAnalytics") : t("sections.today.mauTitle")}
          />
        </div>
      ) : null}
      <div className="bos-hub-cols">
        <div className="bos-hub-col">
          {stack.servers ? (
            <Card>
              <CardHead
                title={t("sections.today.servers")}
                meta={t("sections.today.serverProviders", {
                  count: String(serverCount),
                  providers: String(stack.servers.length),
                  providerWord: stack.servers.length === 1 ? t("sections.today.provider") : t("sections.today.providers"),
                })}
              />
              <div className="bos-hub-group">
                <ul className="bos-hub-links" data-wide="">
                  {stack.servers.map((host, index) => (
                    <li key={host.provider ?? `unrecorded-${index}`}>
                      <ServerHost host={host} t={t} />
                    </li>
                  ))}
                </ul>
              </div>
            </Card>
          ) : null}
          {infra.map((group) => (
            <LinkGroupCard key={group.title} group={group} />
          ))}
        </div>
        <div className="bos-hub-col">
          {product.map((group) => (
            <LinkGroupCard key={group.title} group={group} />
          ))}
        </div>
      </div>
    </div>
  );
}

const INFRA_GROUPS = new Set<StackGroup["title"]>(["Hosting", "Backend"]);
const FINANCE_GROUP: StackGroup["title"] = "Stores & billing";

function LinkGroupCard({ group }: { group: StackGroup }) {
  return (
    <Card>
      <CardHead title={group.title} />
      <div className="bos-hub-group">
        <ul className="bos-hub-links">
          {group.links.map((link) => (
            <li key={link.label}>
              <HubLink link={link} />
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

function ServerHost({ host, t }: { host: ServerProvider; t: BosTranslate }) {
  const name = host.provider ?? t("sections.today.providerNotRecorded");
  return (
    <div className="bos-hub-host">
      <p className="bos-hub-link__title">
        {host.logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- tiny static favicon; next/image adds nothing here.
          <img src={host.logo} alt="" width={16} height={16} className="bos-hub-provider-logo" />
        ) : (
          <ServerIcon size={16} />
        )}
        {host.href ? (
          <a className="bos-link bos-hub-link__label" href={host.href} target="_blank" rel="noopener noreferrer" title={name}>
            {name}
          </a>
        ) : (
          <span className={`bos-hub-link__label${host.provider ? "" : " text-[var(--color-text-dim)]"}`} title={name}>
            {name}
          </span>
        )}
        <span className="bos-caption">· {host.servers.length}</span>
      </p>
      {host.note ? (
        <p className="bos-caption truncate" title={host.note}>
          {host.note}
        </p>
      ) : null}
      <ul className="bos-hub-servers" aria-label={`${name} servers`}>
        {host.servers.map((server) => (
          <li key={server.place} className="bos-hub-server" title={server.role}>
            <span aria-hidden>{server.flag}</span>
            <span className="whitespace-nowrap">{server.place}</span>
            {server.role ? <span className="bos-caption">· {server.role}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function HubLink({ link }: { link: StackLink }) {
  const icon = brandIcon(link);
  const tooltip = link.note ? `${link.label} — ${link.note}` : link.label;
  const body = (
    <>
      <span className="bos-hub-link__title">
        {icon ? (
          // eslint-disable-next-line @next/next/no-img-element -- tiny static brand mark; next/image adds nothing here.
          <img src={icon.src} alt="" width={16} height={16} className={`bos-hub-provider-logo${icon.dark ? " bos-hub-brand--dark" : ""}`} />
        ) : null}
        <span className="bos-hub-link__label">{link.label}</span>
        {link.href ? <ExternalIcon size={12} /> : null}
      </span>
      {link.note ? <span className="bos-caption truncate">{link.note}</span> : null}
    </>
  );
  return link.href ? (
    <a className="bos-hub-link" href={link.href} target="_blank" rel="noopener noreferrer" title={tooltip}>
      {body}
    </a>
  ) : (
    <div className="bos-hub-link" title={tooltip}>
      {body}
    </div>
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
