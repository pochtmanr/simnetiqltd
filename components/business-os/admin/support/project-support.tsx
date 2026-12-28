import { ChatIcon } from "@/components/business-os/ui/icons";
import { ButtonLink, Card, CardHead } from "@/components/business-os/ui/primitives";
import { SUPPORT_KB_FOLDERS } from "@/lib/business-os/support/kb";
import type { SupportCounts } from "@/lib/business-os/support/types";
import type { BosTranslate } from "@/lib/business-os/t";

/** A product page's Support card: tickets waiting for a reply and how many nobody has opened. Nothing for a product without support. */
export function ProjectSupport({ project, counts, href, t }: { project: string; counts: SupportCounts | null; href: string; t: BosTranslate }) {
  if (!counts || !(project in SUPPORT_KB_FOLDERS)) return null;
  const mine = counts.byProject[project] ?? { open: 0, unread: 0 };
  return (
    <Card>
      <CardHead
        title={
          <span className="flex items-center gap-2">
            <ChatIcon size={16} />
            {t("sections.support.title")}
          </span>
        }
        meta={<span className="bos-caption">{t("sections.support.projectMeta", { open: String(mine.open), unread: String(mine.unread) })}</span>}
        actions={
          <ButtonLink size="sm" href={href}>
            {t("sections.support.openSupport")}
          </ButtonLink>
        }
      />
    </Card>
  );
}
