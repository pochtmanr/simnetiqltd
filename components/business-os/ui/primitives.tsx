import type { AnchorHTMLAttributes, ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, Ref, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import type { BosTranslate } from "@/lib/business-os/t";
import {
  AlertIcon,
  CheckCircleIcon,
  CircleIcon,
  ClockIcon,
  InfoIcon,
  TriangleIcon,
  XCircleIcon,
} from "@/components/business-os/ui/icons";

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

/* ---------- Buttons ---------- */

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";
type ButtonLook = { variant?: Variant; size?: Size; iconOnly?: boolean; block?: boolean };

function look({ variant = "secondary", size = "md", iconOnly, block }: ButtonLook) {
  return {
    "data-variant": variant,
    "data-size": size,
    "data-icon-only": iconOnly ? "" : undefined,
    "data-block": block ? "" : undefined,
  };
}

export function Button({ variant, size, iconOnly, block, className, type = "button", ...props }: ButtonLook & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type={type} className={cx("bos-btn", className)} {...look({ variant, size, iconOnly, block })} {...props} />;
}

export function ButtonLink({ variant, size, iconOnly, block, className, ...props }: ButtonLook & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a className={cx("bos-btn", className)} {...look({ variant, size, iconOnly, block })} {...props} />;
}

/* ---------- Fields ---------- */

export function Field({
  label,
  hint,
  error,
  htmlFor,
  children,
  className,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("bos-field", className)}>
      <label className="bos-field__label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? (
        <p className="bos-field__error" role="alert">
          <AlertIcon size={12} />
          {error}
        </p>
      ) : hint ? (
        <p className="bos-field__hint">{hint}</p>
      ) : null}
    </div>
  );
}

export function Input({ className, size, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "size"> & { size?: "sm" | "md"; ref?: Ref<HTMLInputElement> }) {
  return <input className={cx("bos-input", className)} data-size={size} {...props} />;
}

export function Select({ className, size, ...props }: Omit<SelectHTMLAttributes<HTMLSelectElement>, "size"> & { size?: "sm" | "md" }) {
  return <select className={cx("bos-input", className)} data-size={size} {...props} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx("bos-input", className)} {...props} />;
}

export function Checkbox({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className="bos-check">
      <input type="checkbox" {...props} />
      {label}
    </label>
  );
}

/** Decimal amount with a currency adornment; when `currencies` is set the code is a select inside the control. */
export function MoneyInput({
  id,
  name,
  currency,
  currencyName,
  currencies,
  defaultValue,
  required,
  invalid,
  autoFocus,
}: {
  autoFocus?: boolean;
  id?: string;
  name: string;
  currency?: string;
  currencyName?: string;
  currencies?: readonly string[];
  defaultValue?: string;
  required?: boolean;
  invalid?: boolean;
}) {
  return (
    <div className="bos-affix">
      {currencies ? null : <span className="bos-affix__text">{currency ?? "—"}</span>}
      <input
        id={id}
        name={name}
        className="bos-input bos-money"
        inputMode="decimal"
        autoComplete="off"
        pattern="-?[0-9]+([.,][0-9]{1,4})?"
        placeholder="0.00"
        defaultValue={defaultValue}
        required={required}
        autoFocus={autoFocus}
        aria-invalid={invalid || undefined}
      />
      {currencies ? (
        <select name={currencyName ?? "currency"} defaultValue={currency} className="bos-input" aria-label="Currency">
          {currencies.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  );
}

/* ---------- Status ---------- */

export type Tone = "ok" | "warn" | "bad" | "stale" | "info" | "muted";

const TONE_ICON: Record<Tone, ReactNode> = {
  ok: <CheckCircleIcon />,
  warn: <TriangleIcon />,
  bad: <XCircleIcon />,
  stale: <ClockIcon />,
  info: <InfoIcon />,
  muted: <CircleIcon />,
};

const STATUS: Record<string, { tone: Tone; label: string }> = {
  ok: { tone: "ok", label: "Healthy" },
  degraded: { tone: "warn", label: "Degraded" },
  outage: { tone: "bad", label: "Down" },
  unconfigured: { tone: "muted", label: "Not set up" },
  unavailable: { tone: "muted", label: "Unavailable" },
  verified: { tone: "ok", label: "Verified" },
  unverified: { tone: "warn", label: "Unverified" },
  current: { tone: "ok", label: "Current" },
  stale: { tone: "stale", label: "Stale" },
  retained: { tone: "muted", label: "Retained" },
  committed: { tone: "ok", label: "Committed" },
  leased: { tone: "info", label: "Running" },
  failed: { tone: "bad", label: "Failed" },
  quarantined: { tone: "warn", label: "Quarantined" },
  resync: { tone: "info", label: "Resync" },
  draft: { tone: "info", label: "Draft" },
  posted: { tone: "ok", label: "Posted" },
  reversed: { tone: "muted", label: "Reversed" },
  actual: { tone: "ok", label: "Actual" },
  estimated: { tone: "warn", label: "Estimated" },
  partial: { tone: "warn", label: "Partial" },
  complete: { tone: "ok", label: "Complete" },
  missing: { tone: "muted", label: "Missing" },
  active: { tone: "ok", label: "Active" },
};

export function statusTone(status: string | null | undefined): Tone {
  return (status && STATUS[status]?.tone) || "muted";
}

/** Resolve a status pill label from the dictionary when `t` is provided (server or client). */
export function statusLabel(status: string, t: BosTranslate): string {
  const path = `status.${status}`;
  const translated = t(path);
  if (translated !== path) return translated;
  return STATUS[status]?.label ?? status.replaceAll("_", " ");
}

export function StatusPill({
  status,
  label,
  tone,
  title,
  compact,
  t,
}: {
  status?: string | null;
  label?: ReactNode;
  tone?: Tone;
  title?: string;
  compact?: boolean;
  t?: BosTranslate;
}) {
  const known = status ? STATUS[status] : undefined;
  const resolvedTone = tone ?? known?.tone ?? "muted";
  const autoLabel = status ? (t ? statusLabel(status, t) : known?.label) : undefined;
  const text = label ?? autoLabel ?? (status ? status.replaceAll("_", " ") : t ? t("status.unknown") : "Unknown");
  return (
    <span className="bos-pill" data-tone={resolvedTone} data-compact={compact ? "" : undefined} title={title ?? (compact && typeof text === "string" ? text : undefined)}>
      {TONE_ICON[resolvedTone]}
      <span className="bos-pill__text">{text}</span>
    </span>
  );
}

/* ---------- Chips ---------- */

/** Series colour 1–6 from the chart palette. */
export type ChipTone = 1 | 2 | 3 | 4 | 5 | 6;

/**
 * A small label. `role` is the main fact (tinted, coloured by `tone`);
 * `spec` is a secondary fact (neutral outline). With `onClick` it is a button.
 */
export function Chip({
  variant,
  tone,
  icon,
  children,
  title,
  pressed,
  onClick,
  ariaLabel,
  trailing,
  size = "sm",
}: {
  variant: "role" | "spec";
  tone?: ChipTone;
  icon?: ReactNode;
  children: ReactNode;
  title?: string;
  pressed?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
  trailing?: ReactNode;
  size?: "sm" | "md";
}) {
  const look = { className: "bos-chip", "data-variant": variant, "data-tone": tone ? `s${tone}` : undefined, "data-size": size === "sm" ? "sm" : undefined, title };
  const body = (
    <>
      {icon}
      <span>{children}</span>
      {trailing}
    </>
  );
  return onClick ? (
    <button type="button" {...look} aria-pressed={pressed} aria-label={ariaLabel} onClick={onClick}>
      {body}
    </button>
  ) : (
    <span {...look}>{body}</span>
  );
}

/** Horizontal gauge for a percentage, coloured by the caller's thresholds. */
export function Meter({ label, value, tone, ariaLabel }: { label: string; value: number; tone?: "warn" | "bad"; ariaLabel: string }) {
  const shown = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <span className="bos-meter" data-tone={tone}>
      <span className="bos-meter__label" aria-hidden>
        {label}
      </span>
      <span className="bos-meter__track" role="meter" aria-label={ariaLabel} aria-valuenow={shown} aria-valuemin={0} aria-valuemax={100}>
        <span className="bos-meter__fill" style={{ width: `${shown}%` }} />
      </span>
      <span className="bos-meter__value" aria-hidden>
        {shown}%
      </span>
    </span>
  );
}

/* ---------- Surfaces ---------- */

export type CardTone = "accent" | "ok" | "warn" | "teal" | "violet";

export function Card({ children, className, pad, tone, as: Tag = "section" }: { children: ReactNode; className?: string; pad?: boolean; tone?: CardTone; as?: "section" | "div" | "article" }) {
  return <Tag className={cx("bos-card", pad && "bos-card__pad", className)} data-tone={tone}>{children}</Tag>;
}

export function CardHead({ title, meta, actions }: { title: ReactNode; meta?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="bos-card__head">
      <div className="min-w-0 flex-1">
        <h3 className="bos-h3">{title}</h3>
        {meta ? <p className="bos-caption mt-0.5">{meta}</p> : null}
      </div>
      {actions}
    </header>
  );
}

export function Section({ title, description, actions, children, id }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section className="bos-section" id={id}>
      {title || actions ? (
        <div className="bos-section__head">
          <div className="min-w-0">
            {title ? <h2 className="bos-h2">{title}</h2> : null}
            {description ? <p className="bos-caption mt-0.5">{description}</p> : null}
          </div>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function Notice({ tone = "info", children, action }: { tone?: "info" | "warn" | "bad" | "ok"; children: ReactNode; action?: ReactNode }) {
  const icon = tone === "bad" ? <XCircleIcon /> : tone === "warn" ? <TriangleIcon /> : tone === "ok" ? <CheckCircleIcon /> : <InfoIcon />;
  return (
    <div className="bos-notice" data-tone={tone} role={tone === "bad" ? "alert" : undefined}>
      {icon}
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="bos-empty">
      {icon ? <span className="bos-empty__icon">{icon}</span> : null}
      <strong>{title}</strong>
      {children ? <div className="bos-body max-w-md">{children}</div> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function KeyValues({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="bos-dl">
      {rows.map(([label, value], index) => (
        <div key={index}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("bos-skel", className)} aria-hidden />;
}
