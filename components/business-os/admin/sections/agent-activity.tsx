import { SparkIcon } from "@/components/business-os/ui/icons";
import { Card, CardHead, EmptyState, Notice, StatusPill } from "@/components/business-os/ui/primitives";
import { loadBosI18n } from "@/lib/business-os/dictionaries";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import type { AgentActivity } from "@/lib/business-os/tasks/load";
import { formatDateTime } from "@/lib/business-os/workspace/format";

const OUTCOME_KEYS: Record<string, { tone: "ok" | "warn" | "bad"; key: string }> = {
  ok: { tone: "ok", key: "sections.agent.outcome.ok" },
  refused: { tone: "warn", key: "sections.agent.outcome.refused" },
  failed: { tone: "bad", key: "sections.agent.outcome.failed" },
};

/** Every call the agent made over MCP. Arguments are summarised; file contents and long text are never stored. */
export async function AgentActivityLog({ activity }: { activity: AgentActivity | undefined }) {
  const { dictionary } = await loadBosI18n();
  const t: BosTranslate = (path, vars) => bosT(dictionary, path, vars);

  if (!activity || "error" in activity) return <Notice tone="bad">{t("sections.agent.loadError")}</Notice>;
  return (
    <Card className="bos-feed">
      <CardHead title={t("sections.agent.title")} meta={t("sections.agent.meta")} />
      {activity.rows.length === 0 ? (
        <EmptyState icon={<SparkIcon />} title={t("sections.agent.emptyTitle")}>
          {t("sections.agent.emptyBody")}
        </EmptyState>
      ) : (
        <ul className="bos-rows">
          {activity.rows.map((row) => (
            <li key={row.id} className="bos-row">
              <span className="bos-row__main">
                <span className="bos-row__title font-mono">{row.tool}</span>
                <span className="bos-caption break-words">
                  {[row.summary, row.errorCode ? `${t("sections.agent.errorPrefix")} ${row.errorCode}` : null].filter(Boolean).join(" · ") || t("sections.agent.noArguments")}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span className="bos-caption">{formatDateTime(row.createdAt)}</span>
                <span className="flex gap-1">
                  <StatusPill tone="muted" label={row.tokenKind === "write" ? t("sections.agent.writeToken") : t("sections.agent.readToken")} t={t} />
                  <StatusPill
                    tone={OUTCOME_KEYS[row.outcome]?.tone ?? "bad"}
                    label={OUTCOME_KEYS[row.outcome] ? t(OUTCOME_KEYS[row.outcome].key) : row.outcome}
                    t={t}
                  />
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}