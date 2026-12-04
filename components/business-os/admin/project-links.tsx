import { ExternalIcon } from "@/components/business-os/ui/icons";
import { brandIcon, type StackLink } from "@/lib/business-os/projects/stack";

/** One console or site link with its brand mark and note, shared by the project page and the Projects list. */
export function HubLink({ link }: { link: StackLink }) {
  const icon = brandIcon(link);
  const tooltip = link.note ? `${link.label} — ${link.note}` : link.label;
  const body = (
    <>
      <span className="bos-hub-link__title">
        {icon ? (
          // eslint-disable-next-line @next/next/no-img-element -- tiny static brand mark; next/image adds nothing here.
          <img src={icon.src} alt="" width={16} height={16} className={`bos-hub-provider-logo${icon.dark ? " bos-hub-brand--dark" : ""}`} />
        ) : null}
        <span className="bos-hub-link__label">{link.label}</span>
        {link.href ? <ExternalIcon size={12} /> : null}
      </span>
      {link.note ? <span className="bos-caption truncate">{link.note}</span> : null}
    </>
  );
  return link.href ? (
    <a className="bos-hub-link" href={link.href} target="_blank" rel="noopener noreferrer" title={tooltip}>
      {body}
    </a>
  ) : (
    <div className="bos-hub-link" title={tooltip}>
      {body}
    </div>
  );
}
