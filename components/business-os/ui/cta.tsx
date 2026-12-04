import type { ButtonHTMLAttributes, ReactNode } from "react";
import { CheckIcon, SendIcon } from "@/components/business-os/ui/icons";
import { Button, cx } from "@/components/business-os/ui/primitives";

/**
 * The page's main action, in the same "win that takes off" style as New entry (`.bos-fly`
 * in admin.css): on hover the label turns into a small win and the icon flies off and back.
 * Once `done`, it shows a check and `doneLabel`.
 */
export function CtaButton({
  label,
  hoverLabel,
  doneLabel,
  done = false,
  icon = <SendIcon size={16} />,
  block,
  size,
  className,
  ...button
}: {
  label: string;
  hoverLabel?: string;
  doneLabel?: string;
  done?: boolean;
  icon?: ReactNode;
  block?: boolean;
  size?: "sm" | "md" | "lg";
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">) {
  const shown = done && doneLabel ? doneLabel : label;
  const win = done ? undefined : hoverLabel;
  return (
    <Button variant="primary" size={size} block={block} className={cx("bos-fly", className)} data-done={done ? "" : undefined} {...button}>
      <span className="bos-fly__icon" aria-hidden>
        {done ? <CheckIcon size={16} /> : icon}
      </span>
      <span className="bos-fly__labels">
        <span className="bos-fly__label">{shown}</span>
        {win ? (
          <span className="bos-fly__label bos-fly__label--win" aria-hidden>
            {win}
          </span>
        ) : null}
      </span>
    </Button>
  );
}
