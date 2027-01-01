import { ProductRequestsPanel } from "@/components/business-os/admin/sections/product-requests-panel";
import { WebSyncButton } from "@/components/business-os/admin/sections/web-sync-button";
import { ChatIcon } from "@/components/business-os/ui/icons";
import { Card, CardHead, Notice } from "@/components/business-os/ui/primitives";
import { ACCOUNT_ENDPOINTS } from "@/lib/business-os/accounts/types";
import { loadRequests } from "@/lib/business-os/requests/load";
import type { BosTranslate } from "@/lib/business-os/t";
import { relativeTime } from "@/lib/business-os/workspace/format";

function errorText(code: string, t: BosTranslate): string {
  const path = `sections.accounts.error.${code}`;
  const translated = t(path);
  return translated === path ? t("sections.accounts.error.source_unavailable") : translated;
}

/**
 * A product page's Requests block: content gaps ranked by demand and references, with triage and
 * "Create task", and the visitor inbox. Renders nothing for a product that reports no requests.
 */
export async function ProjectRequests({ project, me, canWrite, t }: { project: string; me: string; canWrite: boolean; t: BosTranslate }) {
  if (!(project in ACCOUNT_ENDPOINTS)) return null;
  const rows = await loadRequests(me, project);
  if ("error" in rows) return <Notice tone="warn">{t("sections.accounts.error.source_unavailable")}</Notice>;
  const source = rows[0];
  if (!source) return <Notice>{t("sections.requests.pending")}</Notice>;
  return (
    <Card>
      <CardHead
        title={
          <span className="flex items-center gap-2">
            <ChatIcon size={16} />
            {t("sections.requests.title")}
          </span>
        }
        meta={<span className="bos-caption">{t("sections.requests.synced", { when: relativeTime(source.lastOkAt, undefined, t) })}</span>}
        actions={canWrite ? <WebSyncButton endpoint="/api/business-os/providers/requests/sync" failed={t("sections.requests.syncFailed")} unconfigured={t("sections.accounts.unconfigured")} /> : null}
      />
      <div className="flex flex-col gap-4 p-4 md:p-5">
        {source.lastError ? <Notice tone="bad">{errorText(source.lastError, t)}</Notice> : null}
        <ProductRequestsPanel project={project} site={new URL(ACCOUNT_ENDPOINTS[project].url).origin} data={source} canWrite={canWrite} />
      </div>
    </Card>
  );
}
