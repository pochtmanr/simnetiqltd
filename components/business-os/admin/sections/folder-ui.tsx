"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { FolderIcon } from "@/components/business-os/ui/icons";
import { Sheet } from "@/components/business-os/ui/overlay";
import { Button, Field, Input } from "@/components/business-os/ui/primitives";
import { normalizeFolder } from "@/lib/business-os/files/kinds";
import { leafOf } from "@/lib/business-os/files/folders";

export { allFolders, folderCounts, leafOf, parentOf } from "@/lib/business-os/files/folders";

/* Folder pieces shared by Files and Notes: both keep a folder as a plain "A/B" path on each row. */

/** Renders a search snippet, highlighting the terms the database wrapped in << >>. */
export function Snippet({ text }: { text: string }) {
  const parts = text.split(/(<<.*?>>)/g);
  return (
    <span className="bos-caption bos-snippet">
      {parts.map((part, index) => (part.startsWith("<<") && part.endsWith(">>") ? <mark key={index}>{part.slice(2, -2)}</mark> : <span key={index}>{part}</span>))}
    </span>
  );
}

/** The side column: a root entry, then every folder indented by depth. Hidden on phones by CSS. */
export function FolderTree({
  folders,
  current,
  active,
  rootLabel,
  ariaLabel,
  counts,
  onPick,
  color,
  children,
}: {
  folders: string[];
  current: string;
  /** False while a search or scope spans folders, so no entry reads as current. */
  active: boolean;
  rootLabel: string;
  ariaLabel: string;
  counts: Map<string, number>;
  onPick: (folder: string) => void;
  color?: (folder: string) => string;
  /** Extra entries after the folders. */
  children?: ReactNode;
}) {
  return (
    <nav className="bos-files__tree" aria-label={ariaLabel}>
      <button type="button" className="bos-folder" aria-current={active && current === "" ? "true" : undefined} onClick={() => onPick("")}>
        <FolderIcon size={16} />
        <span className="bos-folder__name">{rootLabel}</span>
        <span className="bos-folder__count">{counts.get("") ?? 0}</span>
      </button>
      {folders.map((item) => (
        <button
          key={item}
          type="button"
          className="bos-folder"
          style={{ paddingInlineStart: `${10 + 14 * item.split("/").length}px` }}
          aria-current={active && current === item ? "true" : undefined}
          onClick={() => onPick(item)}
        >
          <FolderIcon size={16} style={color ? { color: color(item) } : undefined} />
          <span className="bos-folder__name">{leafOf(item)}</span>
          <span className="bos-folder__count">{counts.get(item) ?? 0}</span>
        </button>
      ))}
      {children}
    </nav>
  );
}

export function Crumbs({ folder, rootLabel, ariaLabel, onPick }: { folder: string; rootLabel: string; ariaLabel: string; onPick: (folder: string) => void }) {
  const parts = folder ? folder.split("/") : [];
  return (
    <div className="bos-crumbs" aria-label={ariaLabel}>
      <button type="button" aria-current={folder === "" ? "true" : undefined} onClick={() => onPick("")}>
        {rootLabel}
      </button>
      {parts.map((part, index) => {
        const path = parts.slice(0, index + 1).join("/");
        return (
          <span key={path} className="inline-flex items-center gap-1">
            <span className="bos-caption">/</span>
            <button type="button" aria-current={path === folder ? "true" : undefined} onClick={() => onPick(path)}>
              {part}
            </button>
          </span>
        );
      })}
    </div>
  );
}

/** Drive-style tiles for the subfolders of the current folder. */
export function FolderTiles({ folders, title, meta, onPick, color }: { folders: string[]; title: string; meta: (folder: string) => string; onPick: (folder: string) => void; color?: (folder: string) => string }) {
  if (folders.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <p className="bos-label">{title}</p>
      <ul className="bos-ftiles">
        {folders.map((item) => (
          <li key={item}>
            <button type="button" className="bos-ftile" onClick={() => onPick(item)}>
              <span className="bos-ftile__icon" aria-hidden style={color ? { color: color(item), background: `color-mix(in srgb, ${color(item)} 14%, transparent)` } : undefined}>
                <FolderIcon size={26} />
              </span>
              <span className="bos-ftile__name" title={leafOf(item)}>
                {leafOf(item)}
              </span>
              <span className="bos-caption">{meta(item)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Names a folder under `parent`. Folders are paths on rows, so a new one lives only in this session until something goes in. */
export function NewFolderSheet({ open, parent, persistHint, onClose, onCreate }: { open: boolean; parent: string; persistHint: string; onClose: () => void; onCreate: (path: string) => void }) {
  const t = useBosT();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const path = normalizeFolder(parent ? `${parent}/${name}` : name);
    if (!path || !name.trim()) {
      setError(t("sections.files.upload.errors.folder_invalid"));
      return;
    }
    setName("");
    setError(null);
    onCreate(path);
  }
  return (
    <Sheet open={open} onClose={onClose} title={t("sections.files.newFolderTitle")} kind="dialog">
      <form className="bos-form" onSubmit={submit}>
        <Field
          label={t("sections.files.folderNameLabel")}
          htmlFor="folder-name"
          hint={parent ? t("sections.files.folderInsideHint", { parent }) : t("sections.files.folderTopHint")}
          error={error}
        >
          <Input id="folder-name" value={name} onChange={(event) => setName(event.target.value)} autoFocus maxLength={60} />
        </Field>
        <p className="bos-caption">{persistHint}</p>
        <Button type="submit" variant="primary" block>
          {t("sections.files.create")}
        </Button>
      </form>
    </Sheet>
  );
}
