"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { businessPost } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import { Markdown } from "@/components/business-os/ui/markdown";
import { useToast } from "@/components/business-os/ui/overlay";
import { Button, Card, CardHead, Textarea } from "@/components/business-os/ui/primitives";
import { BRIEF_MAX_CHARS } from "@/lib/business-os/briefs/types";

/** A product's priorities brief: shown as markdown, edited in place by writers. Ask and the MCP tools always read it. */
export function ProjectBriefCard({ project, briefMd, updatedAt, canWrite }: { project: string; briefMd: string; updatedAt: string | null; canWrite: boolean }) {
  const t = useBosT();
  const id = useId();
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(briefMd);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (draft.length > BRIEF_MAX_CHARS) {
      setError(t("sections.projects.brief.tooLong"));
      return;
    }
    setBusy(true);
    setError(null);
    const result = await businessPost("/api/business-os/projects/brief", { project, briefMd: draft });
    setBusy(false);
    if (!result.ok) {
      setError(result.payload.error === "brief_too_long" ? t("sections.projects.brief.tooLong") : t("sections.projects.brief.saveFailed"));
      return;
    }
    toast(t("sections.projects.brief.saved"));
    setEditing(false);
    router.refresh();
  }

  const meta = updatedAt ? t("sections.projects.brief.updated", { date: updatedAt.slice(0, 10) }) : t("sections.projects.brief.meta");
  return (
    <Card className="bos-project-brief">
      <CardHead
        title={t("sections.projects.brief.title")}
        meta={meta}
        actions={
          canWrite && !editing ? (
            <Button size="sm" onClick={() => (setDraft(briefMd), setEditing(true))}>
              {t("sections.projects.brief.edit")}
            </Button>
          ) : null
        }
      />
      <div className="px-4 pb-4 md:px-5">
        {editing ? (
          <div className="flex flex-col gap-3">
            <Textarea
              id={`${id}-brief`}
              aria-label={t("sections.projects.brief.title")}
              rows={14}
              className="bos-mono"
              placeholder={t("sections.projects.brief.placeholder")}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
            {error ? (
              <p className="bos-field__error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="flex gap-2">
              <Button variant="primary" size="sm" disabled={busy} onClick={save}>
                {t("sections.projects.brief.save")}
              </Button>
              <Button size="sm" disabled={busy} onClick={() => (setEditing(false), setError(null))}>
                {t("sections.projects.brief.cancel")}
              </Button>
            </div>
          </div>
        ) : briefMd ? (
          <Markdown size="sm">{briefMd}</Markdown>
        ) : (
          <p className="bos-caption">{t("sections.projects.brief.empty")}</p>
        )}
      </div>
    </Card>
  );
}
