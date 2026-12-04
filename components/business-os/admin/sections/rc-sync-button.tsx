"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { businessPost } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import { CheckIcon, RepeatIcon } from "@/components/business-os/ui/icons";
import { useToast } from "@/components/business-os/ui/overlay";
import { Button } from "@/components/business-os/ui/primitives";

/** Pulls RevenueCat now. Hover promises fresh numbers; the icon spins while it runs and turns into a check when done. */
export function RcSyncButton() {
  const t = useBosT();
  const router = useRouter();
  const toast = useToast();
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");

  async function run() {
    setState("busy");
    const result = await businessPost("/api/business-os/providers/revenuecat/sync", {});
    const outcome = String(result.payload.outcome ?? "");
    if (!result.ok || (outcome !== "ok" && outcome !== "partial")) {
      setState("idle");
      toast(outcome === "revenuecat_unconfigured" ? t("sections.rc.unconfiguredTitle") : t("sections.rc.syncFailed"), "bad");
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
        <span>{t("sections.rc.syncing")}</span>
      ) : state === "done" ? (
        <span>{t("sections.rc.synced")}</span>
      ) : (
        <>
          <span className="bos-rcsync__main">{t("sections.rc.syncNow")}</span>
          <span className="bos-rcsync__alt">{t("sections.rc.syncHover")}</span>
        </>
      )}
    </Button>
  );
}
