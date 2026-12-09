"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { businessPost } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import { CheckIcon, RepeatIcon } from "@/components/business-os/ui/icons";
import { useToast } from "@/components/business-os/ui/overlay";
import { Button } from "@/components/business-os/ui/primitives";

/**
 * Pulls Google Analytics and Search Console now for every site. Same look and states as the RevenueCat button.
 * The Accounts panel reuses it with its own endpoint and messages.
 */
export function WebSyncButton({ endpoint = "/api/business-os/providers/web-analytics/sync", failed, unconfigured }: { endpoint?: string; failed?: string; unconfigured?: string } = {}) {
  const t = useBosT();
  const router = useRouter();
  const toast = useToast();
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");

  async function run() {
    setState("busy");
    const result = await businessPost(endpoint, {});
    const outcome = String(result.payload.outcome ?? "");
    if (!result.ok || !["ok", "partial", "idle"].includes(outcome)) {
      setState("idle");
      toast(outcome === "google_unconfigured" || outcome === "unconfigured" ? (unconfigured ?? t("sections.web.unconfigured")) : (failed ?? t("sections.web.syncFailed")), "bad");
      return;
    }
    setState("done");
    router.refresh();
    window.setTimeout(() => setState("idle"), 2400);
  }

  return (
    <Button variant="primary" size="sm" className="bos-rcsync gap-1.5" data-state={state === "idle" ? undefined : state} disabled={state === "busy"} onClick={run} aria-live="polite">
      <span className="bos-rcsync__icon" aria-hidden>
        {state === "done" ? <CheckIcon size={16} /> : <RepeatIcon size={16} />}
      </span>
      {state === "busy" ? (
        <span>{t("sections.web.syncing")}</span>
      ) : state === "done" ? (
        <span>{t("sections.web.synced")}</span>
      ) : (
        <>
          <span className="bos-rcsync__main">{t("sections.web.syncNow")}</span>
          <span className="bos-rcsync__alt">{t("sections.rc.syncHover")}</span>
        </>
      )}
    </Button>
  );
}
