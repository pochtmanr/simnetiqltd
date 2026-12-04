"use client";

import { useId, useState, type ReactNode } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { ChevronDownIcon } from "@/components/business-os/ui/icons";
import { useMediaQuery } from "@/components/business-os/ui/overlay";
import { Card, CardHead } from "@/components/business-os/ui/primitives";

/** Where an untouched card starts open: from tablet width, or only on wide screens where it sits in a side rail. Matches the CSS in admin.css. */
const OPEN_FROM = { tablet: "(min-width: 768px)", wide: "(min-width: 1800px)" } as const;

/**
 * A card whose body starts folded on small screens and open on roomy ones; the arrow flips it either way.
 * Until the reader taps, CSS decides (state "auto"), so a phone never flashes the open body on load.
 */
export function FoldCard({
  title,
  meta,
  actions,
  className,
  openFrom = "tablet",
  children,
}: {
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
  openFrom?: keyof typeof OPEN_FROM;
  children: ReactNode;
}) {
  const t = useBosT();
  const roomy = useMediaQuery(OPEN_FROM[openFrom]);
  const bodyId = useId();
  const [choice, setChoice] = useState<boolean | null>(null);
  const open = choice ?? roomy;
  return (
    <Card className={["bos-fold", className].filter(Boolean).join(" ")}>
      <div className="bos-fold__state" data-open-from={openFrom} data-state={choice === null ? "auto" : choice ? "open" : "closed"}>
        <CardHead
          title={title}
          meta={meta}
          actions={
            <span className="flex shrink-0 items-center gap-1">
              {actions}
              <button
                type="button"
                className="bos-side-icon-btn bos-fold__toggle"
                aria-expanded={open}
                aria-controls={bodyId}
                aria-label={open ? t("common.collapse") : t("common.expand")}
                title={open ? t("common.collapse") : t("common.expand")}
                onClick={() => setChoice(!open)}
              >
                <ChevronDownIcon size={18} />
              </button>
            </span>
          }
        />
        <div id={bodyId} className="bos-fold__body">
          {children}
        </div>
      </div>
    </Card>
  );
}
