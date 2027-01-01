import { Later, Settings } from "@/components/business-os/admin/sections/company";
import { Projects } from "@/components/business-os/admin/sections/projects";
import { Ask } from "@/components/business-os/admin/sections/ask";
import { Bank } from "@/components/business-os/admin/sections/bank";
import { Calendar } from "@/components/business-os/admin/calendar/calendar";
import { Audience } from "@/components/business-os/admin/sections/insights";
import { RcSubscriptions } from "@/components/business-os/admin/sections/rc-subscriptions";
import { Notes } from "@/components/business-os/admin/brain/notes";
import { AgentActivityLog } from "@/components/business-os/admin/sections/agent-activity";
import { Tasks } from "@/components/business-os/admin/tasks/tasks";
import { CompanyChecklistScreen } from "@/components/business-os/admin/sections/checklist";
import { Files } from "@/components/business-os/admin/sections/files";
import { Expenses, Sales } from "@/components/business-os/admin/sections/ledger";
import { CashAndPayouts, Statements } from "@/components/business-os/admin/sections/money";
import { Overview } from "@/components/business-os/admin/sections/overview";
import { Sources } from "@/components/business-os/admin/sections/sources";
import { Servers } from "@/components/business-os/admin/sections/servers";
import { ProductWorkspace } from "@/components/business-os/admin/sections/product-workspace";
import { Today } from "@/components/business-os/admin/sections/today";
import { ProjectPage } from "@/components/business-os/admin/sections/project-page";
import type { IdentityProfile } from "@/lib/business-os/auth/authorize";
import { CHECKLIST_FOLDER } from "@/lib/business-os/company/checklist";
import { londonDate } from "@/lib/business-os/finance/london";
import { workspaceHref, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { DOCUMENT_LIMIT, type WorkspaceData } from "@/lib/business-os/workspace/load";

export function AdminSection({
  query,
  data,
  profile,
  canWrite,
  brokerEnabled,
  telegramConfigured,
}: {
  query: WorkspaceQuery;
  data: WorkspaceData;
  profile: IdentityProfile;
  canWrite: boolean;
  brokerEnabled: boolean;
  telegramConfigured: boolean;
}) {
  switch (query.section) {
    case "sales":
      return <Sales query={query} data={data} />;
    case "expenses":
      return <Expenses query={query} data={data} canWrite={canWrite} />;
    case "subscriptions":
      return <RcSubscriptions query={query} data={data} canWrite={canWrite} />;
    case "accounts":
      return <CashAndPayouts query={query} data={data} />;
    case "bank":
      return <Bank query={query} data={data.bank} canWrite={canWrite} isOwner={profile.role === "owner"} notice={data.bankNotice ?? null} />;
    case "reports":
      return <Statements query={query} data={data} />;
    case "traffic":
      return <Audience query={query} data={data} />;
    case "integrations":
      return <Sources query={query} data={data} profile={profile} />;
    case "projects":
      return <Projects query={query} data={data} />;
    case "servers":
      return <Servers data={data.servers} canWrite={canWrite} />;
    case "blog":
    case "support":
      return <ProductWorkspace query={query} data={data} canWrite={canWrite} isOwner={profile.role === "owner"} />;
    case "home":
      return <Today query={query} data={data} />;
    case "project":
      return <ProjectPage query={query} data={data} me={profile.userId} canWrite={canWrite} isOwner={profile.role === "owner"} />;
    case "documents":
      return (
        <Files
          rows={data.documents && "rows" in data.documents ? data.documents.rows : []}
          error={!data.documents ? "not_loaded" : "error" in data.documents ? data.documents.error : null}
          projects={data.projects}
          canWrite={canWrite}
          limit={DOCUMENT_LIMIT}
        />
      );
    case "notes":
      return (
        <Notes
          rows={data.notes && "rows" in data.notes ? data.notes.rows : []}
          links={data.notes && "rows" in data.notes ? data.notes.links : []}
          error={!data.notes ? "not_loaded" : "error" in data.notes ? data.notes.error : null}
          canWrite={canWrite}
        />
      );
    case "timeline":
      return <Calendar query={query} data={data} canWrite={canWrite} />;
    case "records":
      return (
        <CompanyChecklistScreen
          checklist={data.checklist}
          today={londonDate(new Date())}
          canWrite={canWrite}
          filesHref={`${workspaceHref("/admin", query, { section: "documents", metric: null })}&folder=${encodeURIComponent(CHECKLIST_FOLDER)}`}
        />
      );
    case "tasks":
      return <Tasks tasks={data.tasks} projects={data.projects} today={londonDate(new Date())} canWrite={canWrite} me={profile.userId} project={query.project ?? null} />;
    case "agent":
      return <AgentActivityLog activity={data.agentActivity} />;
    case "ask":
      return <Ask data={data.ask} />;
    case "appstore":
      return <Later section={query.section} />;
    case "settings":
      return <Settings profile={profile} brokerEnabled={brokerEnabled} telegramConfigured={telegramConfigured} />;
    default:
      return <Overview query={query} data={data} />;
  }
}
