"use client";

import "katex/dist/katex.min.css";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { blogLabel } from "@/components/business-os/admin/blog/labels";
import { BLOG_ENDPOINT } from "@/components/business-os/admin/blog/endpoint";
import { blogExtensions } from "@/components/business-os/admin/blog/extensions";
import { businessPost, explainFinanceError } from "@/components/business-os/business-post";
import { useBosT } from "@/components/business-os/i18n-provider";
import { CheckCircleIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, CircleIcon, ExternalIcon, ImageIcon, PlusIcon, TrashIcon, UploadIcon } from "@/components/business-os/ui/icons";
import { useToast } from "@/components/business-os/ui/overlay";
import { Button, ButtonLink, Field, Input, Notice, Select, StatusPill, Textarea } from "@/components/business-os/ui/primitives";
import { blocksToDoc, docToBlocks } from "@/lib/business-os/blog/convert";
import { CALLOUT_VARIANTS, slugify, type BlogCheck, type BlogCover, type BlogOptions, type BlogPostInput, type BlogSource, type BlogVersion } from "@/lib/business-os/blog/types";

/** How long after the last change a draft is saved. */
const SAVE_AFTER_MS = 2500;
/** Pictures are scaled to this width before upload: enough for a cover, small enough to send. */
const MAX_PICTURE_WIDTH = 2000;

type Meta = Omit<BlogPostInput, "blocks">;
type SaveState = "saved" | "dirty" | "saving" | "failed";
type Tool = "link" | "term" | "physicist" | "figure" | null;

const list = (text: string) => text.split(",").map((part) => part.trim()).filter(Boolean);
const orNull = (text: string | null) => (text && text.trim() ? text.trim() : null);

/** A picture file as a JPEG no wider than the limit, with its size. */
async function readPicture(file: File): Promise<{ contentType: string; data: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_PICTURE_WIDTH / bitmap.width);
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  // JPEG has no transparency; a see-through drawing gets a white page behind it.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
  if (!blob) throw new Error("no picture");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { contentType: "image/jpeg", data: btoa(binary), width, height };
}

function ToolButton({ active, onClick, children, title, disabled }: { active?: boolean; onClick: () => void; children: ReactNode; title?: string; disabled?: boolean }) {
  return (
    <button type="button" className="bos-blog-tool" aria-pressed={active ?? undefined} aria-label={title} title={title} disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={onClick}>
      {children}
    </button>
  );
}

const toolPaths = {
  code: "m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16",
  bullets: "M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1",
  numbers: "M10 7h11m-11 5h11m-11 5h11M3 4l1.5-1v6m-2 0h4M2 15a2 2 0 1 1 3.5 1.3L2 20h5",
  quote: "M10 6H3v7h4q0 3-3 5 6-1 6-8zm11 0h-7v7h4q0 3-3 5 6-1 6-8z",
  table: "M3 4h18v16H3zM3 9h18M3 14h18M9 9v11",
  link: "m10 13 4-4m-6 2-2 2a4 4 0 0 0 6 6l3-3m1-4 2-2a4 4 0 0 0-6-6L9 7",
  callout: "M4 4h16v13H9l-5 4zm8 4v2m0 3v.1",
};

function ToolIcon({ name }: { name: keyof typeof toolPaths }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={toolPaths[name]} />
    </svg>
  );
}

function InspectorSection({ title, children, expanded = false, indicator }: { title: string; children: ReactNode; expanded?: boolean; indicator?: ReactNode }) {
  return (
    <details className="bos-blog-panel" open={expanded}>
      <summary><ChevronRightIcon size={17} />{title}{indicator}</summary>
      <div className="bos-blog-panel__body">{children}</div>
    </details>
  );
}

function Counter({ value, min, max }: { value: number; min?: number; max: number }) {
  const ok = value <= max && (min === undefined || value >= min);
  return (
    <span className="bos-num" style={{ color: value === 0 ? undefined : ok ? "var(--bos-ok)" : "var(--bos-bad)" }}>
      {value}/{max}
    </span>
  );
}

export function PostEditor({
  project,
  options,
  primaryLocale,
  scienceTools,
  id,
  locale,
  version,
  seed,
  canPublish,
  onSaved,
  onSwitch,
  onClose,
}: {
  project: string;
  options: BlogOptions;
  primaryLocale: string;
  scienceTools: boolean;
  id: string;
  locale: string;
  /** The stored row, or null for a post or a language that has not been saved yet. */
  version: BlogVersion | null;
  seed: BlogPostInput;
  canPublish: boolean;
  onSaved: (version: BlogVersion) => void;
  onSwitch: (locale: string) => void;
  onClose: () => void;
}) {
  const t = useBosT();
  const toast = useToast();
  const { blocks: seedBlocks, ...seedMeta } = seed;
  const [meta, setMeta] = useState<Meta>(seedMeta);
  const [tagsText, setTagsText] = useState(seed.tags.join(", "));
  const [relatedText, setRelatedText] = useState({
    topics: seed.related.topics.join(", "),
    terms: seed.related.terms.join(", "),
    physicists: seed.related.physicists.join(", "),
    playgrounds: seed.related.playgrounds.join(", "),
  });
  const [stored, setStored] = useState<BlogVersion | null>(version);
  const [state, setState] = useState<SaveState>(version ? "saved" : "dirty");
  // Project selectors and global navigation leave the document, including during autosave.
  useEffect(() => {
    if (state === "saved") return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tool, setTool] = useState<Tool>(null);
  const [toolText, setToolText] = useState("");
  const [slugTouched, setSlugTouched] = useState(Boolean(version));
  /** Counts every change, so a save knows whether the post moved on while it was being sent. */
  const edits = useRef(0);
  const [pending, setPending] = useState(0);
  const touch = useCallback(() => {
    edits.current += 1;
    setState("dirty");
    setPending((n) => n + 1);
  }, []);
  const pictureInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const rtl = /^(he|ar|fa|ur)(-|$)/i.test(locale);

  const extensions = useMemo(() => blogExtensions(options.imageBase), [options.imageBase]);
  const editor = useEditor({
    extensions,
    content: blocksToDoc(seedBlocks),
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editorProps: { attributes: { class: "bos-blog-prose", dir: rtl ? "rtl" : "ltr", "aria-label": t("sections.blog.body") } },
    onUpdate: touch,
  });

  const explain = useCallback(
    (payload: Record<string, unknown>): string => {
      const code = String(payload.error ?? "");
      if (code === "invalid_post" && Array.isArray(payload.issues)) return t("sections.blog.error.invalid_post", { where: payload.issues.join(", ") });
      if (code === "checks_failed" && Array.isArray(payload.failed)) {
        return t("sections.blog.error.checks_failed", { what: payload.failed.map((check) => t(`sections.blog.check.${String(check)}`, { value: "" }).replace(/\s*\(.*\)\s*$/, "")).join("; ") });
      }
      const path = `sections.blog.error.${code}`;
      const translated = t(path);
      return translated === path ? explainFinanceError(payload) : translated;
    },
    [t],
  );

  const call = useCallback(
    (op: string, body: Record<string, unknown> = {}, confirm?: string) => businessPost(BLOG_ENDPOINT, { project, op, ...body }, confirm ? { confirm } : {}),
    [project],
  );

  /** The post as it stands in the form and the editor. */
  const current = useCallback((): BlogPostInput | null => {
    if (!editor) return null;
    return {
      ...meta,
      title: meta.title.trim(),
      slug: meta.slug.trim(),
      seoTitle: orNull(meta.seoTitle),
      seoDescription: orNull(meta.seoDescription),
      summary: orNull(meta.summary),
      correction: orNull(meta.correction),
      cover: meta.cover ? { ...meta.cover, alt: meta.cover.alt.trim(), ...(meta.cover.credit?.trim() ? { credit: meta.cover.credit.trim() } : { credit: undefined }) } : null,
      tags: list(tagsText).map(slugify).filter(Boolean).slice(0, 5),
      sources: meta.sources.filter((source) => source.title.trim() && source.url.trim()).map((source) => ({ title: source.title.trim(), url: source.url.trim(), ...(source.publisher?.trim() ? { publisher: source.publisher.trim() } : {}) })),
      related: {
        topics: list(relatedText.topics),
        terms: list(relatedText.terms).map(slugify).filter(Boolean),
        physicists: list(relatedText.physicists).map(slugify).filter(Boolean),
        playgrounds: list(relatedText.playgrounds).map(slugify).filter(Boolean),
      },
      blocks: docToBlocks(editor.getJSON()),
    };
  }, [editor, meta, tagsText, relatedText]);

  const saving = useRef(false);
  const latest = useRef(current);
  latest.current = current;

  /** Saves the draft. True when what is on screen is stored. */
  const save = useCallback(async (): Promise<boolean> => {
    if (saving.current) return false;
    const post = latest.current();
    if (!post || !post.title || !post.slug) return false;
    saving.current = true;
    const sentAt = edits.current;
    setState("saving");
    // Saving a published post changes the site, so the confirmation may open; this names it.
    const sent = await call("save", { id, locale, post: JSON.parse(JSON.stringify(post)) }, t("sections.blog.confirm.publish"))
      .catch(() => ({ ok: false, payload: { error: "source_unavailable" } as Record<string, unknown> }));
    saving.current = false;
    if (!sent.ok) {
      setState("failed");
      setProblem(explain(sent.payload));
      return false;
    }
    const saved = (sent.payload.result as { version?: BlogVersion } | undefined)?.version;
    if (!saved) {
      setState("failed");
      setProblem(t("sections.blog.error.source_unavailable"));
      return false;
    }
    setStored(saved);
    onSaved(saved);
    setProblem(null);
    if (edits.current !== sentAt) {
      // Typed on while it was being sent: what is stored is already behind.
      setState("dirty");
      setPending((n) => n + 1);
      return false;
    }
    setState("saved");
    return true;
  }, [call, explain, id, locale, onSaved, t]);

  /** Saves until what is on screen is stored: waits out a save in flight, then sends what changed since. */
  const saveNow = useCallback(async (): Promise<boolean> => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      while (saving.current) await new Promise((resolve) => setTimeout(resolve, 100));
      const before = edits.current;
      if (await save()) return true;
      if (edits.current === before && !saving.current) return false;
    }
    return false;
  }, [save]);

  useEffect(() => {
    if (state !== "dirty") return;
    const timer = setTimeout(() => void save(), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [state, save, pending]);

  const change = (patch: Partial<Meta>) => {
    setMeta((before) => ({ ...before, ...patch }));
    touch();
  };
  const changeTitle = (title: string) => change(slugTouched ? { title } : { title, slug: slugify(title) });

  /** Saves, then runs an action that changes the public site. */
  async function act(op: "publish" | "unpublish" | "delete" | "pin", body: Record<string, unknown>, confirm: string, done: string) {
    setBusy(true);
    setProblem(null);
    if (op !== "delete" && state !== "saved" && !(await saveNow())) {
      setBusy(false);
      return;
    }
    const sent = await call(op, { id, ...body }, confirm);
    setBusy(false);
    if (!sent.ok) return setProblem(explain(sent.payload));
    toast(done);
    if (op === "delete") return onClose();
    const result = sent.payload.result as { version?: BlogVersion; versions?: BlogVersion[] } | undefined;
    const next = result?.version ?? result?.versions?.find((row) => row.locale === locale);
    if (next) {
      setStored(next);
      onSaved(next);
    } else if (op === "pin" && stored) {
      const pinned = { ...stored, pinned: body.pinned === true };
      setStored(pinned);
      onSaved(pinned);
    }
  }

  async function preview() {
    setBusy(true);
    const ready = state === "saved" || (await saveNow());
    const sent = ready ? await call("preview", { id, locale }) : null;
    setBusy(false);
    const url = (sent?.payload.result as { url?: string } | undefined)?.url;
    if (!sent?.ok || !url) return sent ? setProblem(explain(sent.payload)) : undefined;
    window.open(url, "_blank", "noopener");
  }

  async function upload(file: File | undefined): Promise<{ src: string; width: number; height: number } | null> {
    if (!file) return null;
    setBusy(true);
    setProblem(null);
    try {
      const sent = await call("upload", await readPicture(file));
      const result = sent.payload.result as { src?: string; width?: number; height?: number } | undefined;
      if (!sent.ok || !result?.src || !result.width || !result.height) {
        setProblem(explain(sent.payload));
        return null;
      }
      return { src: result.src, width: result.width, height: result.height };
    } catch {
      setProblem(t("sections.blog.error.picture"));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function addPicture(file: File | undefined) {
    const picture = await upload(file);
    if (picture && editor) editor.chain().focus().insertContent({ type: "figure", attrs: { kind: "image", ...picture } }).run();
  }
  async function setCover(file: File | undefined) {
    const picture = await upload(file);
    if (picture) change({ cover: { alt: meta.cover?.alt ?? "", credit: meta.cover?.credit, ...picture } });
  }
  const changeCover = (patch: Partial<BlogCover>) => meta.cover && change({ cover: { ...meta.cover, ...patch } });
  const changeSource = (index: number, patch: Partial<BlogSource>) => change({ sources: meta.sources.map((source, i) => (i === index ? { ...source, ...patch } : source)) });

  function applyTool(editorNow: Editor) {
    const value = toolText.trim();
    if (!value || !tool || tool === "figure") return;
    const chain = editorNow.chain().focus();
    const empty = editorNow.state.selection.empty;
    if (tool === "link") {
      if (empty) chain.insertContent({ type: "text", text: value, marks: [{ type: "link", attrs: { href: value } }] }).run();
      else chain.extendMarkRange("link").setLink({ href: value }).run();
    } else {
      const slug = slugify(value);
      if (!slug) return;
      if (empty) chain.insertContent({ type: "text", text: value, marks: [{ type: tool, attrs: { slug } }] }).run();
      else chain.setMark(tool, { slug }).run();
    }
    setTool(null);
    setToolText("");
  }

  const figures = useMemo(() => {
    if (tool !== "figure") return [];
    const query = toolText.trim().toLowerCase();
    return options.figures.filter((figure) => !query || `${figure.id} ${figure.caption} ${figure.topic ?? ""}`.toLowerCase().includes(query)).slice(0, 8);
  }, [tool, toolText, options.figures]);

  const checks: BlogCheck[] = stored?.checks ?? [];
  const failing = checks.filter((check) => !check.ok).length;
  const published = stored?.status === "published";
  const searchTitle = meta.seoTitle?.trim() || meta.title;
  const openTool = (next: Exclude<Tool, null>, text = "") => {
    setTool(tool === next ? null : next);
    setToolText(text);
  };

  return (
    <div className="bos-blog-editor">
      <div className="bos-blog-editor__bar">
        <Button size="sm" variant="ghost" disabled={busy} onClick={async () => { if (state !== "saved" && !(await saveNow()) && !window.confirm(t("sections.blog.discard"))) return; onClose(); }}>
          <ChevronLeftIcon size={14} />
          {t("sections.blog.back")}
        </Button>
        <div className="bos-blog-langs" role="group" aria-label={t("sections.blog.language")}>
          {options.locales.map((code) => (
            <button key={code} type="button" className="bos-blog-tool" aria-pressed={code === locale} disabled={busy || (code !== primaryLocale && locale === primaryLocale && !stored)} onClick={async () => { if (code === locale) return; if (state !== "saved" && !(await saveNow())) return; onSwitch(code); }}>
              {blogLabel(t, "locale", code)}
            </button>
          ))}
        </div>
        <StatusPill tone={published ? "ok" : "muted"} label={t(published ? "sections.blog.published" : "sections.blog.draft")} />
        <span className="bos-blog-save" data-state={state} role="status">
          {state === "saved" ? <CheckIcon size={17} /> : null}
          {t(`sections.blog.save.${!meta.title.trim() || !meta.slug.trim() ? "needTitle" : state}`)}
        </span>
        <span className="bos-blog-editor__spacer" />
        <Button size="sm" variant={published ? "primary" : "secondary"} disabled={busy || !stored} onClick={preview}>
          {t("sections.blog.preview")}
        </Button>
        {published && stored ? (
          <ButtonLink size="sm" href={stored.url} target="_blank" rel="noopener noreferrer">
            {t("sections.blog.open")}
            <ExternalIcon size={15} />
          </ButtonLink>
        ) : null}
        {canPublish && stored && locale === primaryLocale && published ? (
          <Button size="sm" disabled={busy} onClick={() => act("pin", { pinned: !stored.pinned }, t("sections.blog.confirm.pin"), t(stored.pinned ? "sections.blog.unpinned" : "sections.blog.pinned"))}>
            {t(stored.pinned ? "sections.blog.unpin" : "sections.blog.pin")}
          </Button>
        ) : null}
        {canPublish && stored ? (
          published ? (
            <Button size="sm" variant="danger" disabled={busy} onClick={() => act("unpublish", { locale }, t("sections.blog.confirm.unpublish"), t("sections.blog.unpublished"))}>
              {t("sections.blog.unpublish")}
            </Button>
          ) : (
            <>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => act("delete", locale === primaryLocale ? {} : { locale }, t("sections.blog.confirm.delete"), t("sections.blog.deleted"))}>
                <TrashIcon size={14} />
                {t("sections.blog.delete")}
              </Button>
              <Button size="sm" variant="primary" disabled={busy || failing > 0 || state === "failed"} title={failing > 0 ? t("sections.blog.publishBlocked", { n: failing }) : undefined} onClick={() => act("publish", { locale }, t("sections.blog.confirm.publish"), t("sections.blog.publishedToast"))}>
                {t("sections.blog.publish")}
              </Button>
            </>
          )
        ) : null}
      </div>

      {problem ? <Notice tone="bad">{problem}</Notice> : null}

      <div className="bos-blog-editor__cols">
        <div className="bos-blog-editor__main">
          <div className="bos-blog-headline" dir={rtl ? "rtl" : "ltr"} data-title={meta.title}>
            <textarea
              rows={1}
              aria-label={t("sections.blog.title")}
              placeholder={t("sections.blog.title")}
              maxLength={160}
              value={meta.title}
              onChange={(event) => changeTitle(event.target.value.replace(/[\r\n]+/g, " "))}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  editor?.commands.focus("start");
                }
              }}
            />
          </div>

          {editor ? (
            <div className="bos-blog-toolbar" role="group" aria-label={t("sections.blog.toolbar")}>
              {([2, 3, 4] as const).map((level) => (
                <ToolButton key={level} active={editor.isActive("heading", { level })} title={t(`sections.blog.tool.h${level}`)} onClick={() => editor.chain().focus().toggleHeading({ level }).run()}>
                  H{level}
                </ToolButton>
              ))}
              <ToolButton active={editor.isActive("bold")} title={t("sections.blog.tool.bold")} onClick={() => editor.chain().focus().toggleBold().run()}>
                <strong>B</strong>
              </ToolButton>
              <ToolButton active={editor.isActive("italic")} title={t("sections.blog.tool.italic")} onClick={() => editor.chain().focus().toggleItalic().run()}>
                <em>I</em>
              </ToolButton>
              <ToolButton title={t("sections.blog.tool.code")} active={editor.isActive("code")} onClick={() => editor.chain().focus().toggleCode().run()}>
                <ToolIcon name="code" />
              </ToolButton>
              <span className="bos-blog-toolbar__gap" />
              <ToolButton title={t("sections.blog.tool.bullets")} active={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()}>
                <ToolIcon name="bullets" />
              </ToolButton>
              <ToolButton title={t("sections.blog.tool.numbers")} active={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
                <ToolIcon name="numbers" />
              </ToolButton>
              <ToolButton active={editor.isActive("blockquote")} title={`${t("sections.blog.tool.quote")} — ${t("sections.blog.tool.quoteHint")}`} onClick={() => editor.chain().focus().toggleBlockquote().run()}>
                <ToolIcon name="quote" />
              </ToolButton>
              <ToolButton title={t("sections.blog.tool.callout")} active={editor.isActive("callout")} onClick={() => (editor.isActive("callout") ? editor.chain().focus().lift("callout").run() : editor.chain().focus().wrapIn("callout", { variant: "note" }).run())}>
                <ToolIcon name="callout" />
              </ToolButton>
              <ToolButton title={t("sections.blog.tool.table")} active={editor.isActive("table")} onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run()} disabled={editor.isActive("table")}>
                <ToolIcon name="table" />
              </ToolButton>
              <span className="bos-blog-toolbar__gap" />
              <ToolButton title={t(editor.isActive("link") ? "sections.blog.tool.unlink" : "sections.blog.tool.link")} active={editor.isActive("link") || tool === "link"} onClick={() => (editor.isActive("link") ? editor.chain().focus().extendMarkRange("link").unsetLink().run() : openTool("link"))}>
                <ToolIcon name="link" />
              </ToolButton>
              {scienceTools ? (
                <>
                  {(["term", "physicist"] as const).map((name) => (
                    <ToolButton key={name} active={editor.isActive(name) || tool === name} onClick={() => (editor.isActive(name) ? editor.chain().focus().extendMarkRange(name).unsetMark(name).run() : openTool(name))}>
                      {t(`sections.blog.tool.${name}`)}
                    </ToolButton>
                  ))}
                  <span className="bos-blog-toolbar__gap" />
                  <ToolButton onClick={() => editor.chain().focus().insertContent({ type: "formula", attrs: { tex: "" } }).run()}>{t("sections.blog.tool.formula")}</ToolButton>
                  <ToolButton onClick={() => editor.chain().focus().insertContent({ type: "equation", attrs: { tex: "" } }).run()}>{t("sections.blog.tool.equation")}</ToolButton>
                </>
              ) : null}
              <ToolButton title={t("sections.blog.tool.picture")} disabled={busy} onClick={() => pictureInput.current?.click()}>
                <ImageIcon size={18} />
              </ToolButton>
              {options.figures.length > 0 ? (
                <ToolButton active={tool === "figure"} onClick={() => openTool("figure")}>
                  {t("sections.blog.tool.figure")}
                </ToolButton>
              ) : null}
              <input ref={pictureInput} type="file" accept="image/*" hidden onChange={(event) => { void addPicture(event.target.files?.[0]); event.target.value = ""; }} />
              {editor.isActive("callout") ? (
                <div className="bos-blog-toolrow">
                  <Select size="sm" aria-label={t("sections.blog.tool.callout")} value={String(editor.getAttributes("callout").variant ?? "note")} onChange={(event) => editor.chain().focus().updateAttributes("callout", { variant: event.target.value }).run()}>
                    {CALLOUT_VARIANTS.map((variant) => (
                      <option key={variant} value={variant}>
                        {t(`sections.blog.callout.${variant}`)}
                      </option>
                    ))}
                  </Select>
                </div>
              ) : null}
              {editor.isActive("table") ? (
                <div className="bos-blog-toolrow">
                  <ToolButton onClick={() => editor.chain().focus().addRowAfter().run()}>{t("sections.blog.table.addRow")}</ToolButton>
                  <ToolButton onClick={() => editor.chain().focus().addColumnAfter().run()}>{t("sections.blog.table.addColumn")}</ToolButton>
                  <ToolButton onClick={() => editor.chain().focus().deleteRow().run()}>{t("sections.blog.table.deleteRow")}</ToolButton>
                  <ToolButton onClick={() => editor.chain().focus().deleteColumn().run()}>{t("sections.blog.table.deleteColumn")}</ToolButton>
                  <ToolButton onClick={() => editor.chain().focus().deleteTable().run()}>{t("sections.blog.table.delete")}</ToolButton>
                </div>
              ) : null}
              {tool ? (
                <div className="bos-blog-toolrow">
                  <Input
                    size="sm"
                    autoFocus
                    dir="ltr"
                    aria-label={t(`sections.blog.toolInput.${tool}`)}
                    placeholder={t(`sections.blog.toolInput.${tool}`)}
                    value={toolText}
                    onChange={(event) => setToolText(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") applyTool(editor);
                      if (event.key === "Escape") setTool(null);
                    }}
                  />
                  {tool === "figure" ? null : (
                    <Button size="sm" variant="primary" disabled={!toolText.trim()} onClick={() => applyTool(editor)}>
                      {t("sections.blog.apply")}
                    </Button>
                  )}
                  {tool === "figure" ? (
                    <ul className="bos-blog-figures">
                      {figures.map((figure) => (
                        <li key={figure.id}>
                          <button type="button" onClick={() => { editor.chain().focus().insertContent({ type: "figure", attrs: { kind: "simulation", component: figure.id, caption: "" } }).run(); setTool(null); }}>
                            <strong>{figure.id}</strong>
                            <span className="bos-caption">{figure.topic ? `${figure.topic} · ` : ""}{figure.caption}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          <EditorContent editor={editor} />
        </div>

        <aside className="bos-blog-editor__side">
          <InspectorSection
            title={t("sections.blog.checklist")}
            expanded={version?.status !== "published"}
            indicator={checks.length ? (
              <span className="bos-blog-progress" data-current={state === "saved" ? "" : undefined}>
                <span aria-hidden>{checks.map((check) => <i key={check.id} data-ok={check.ok ? "" : undefined} />)}</span>
                {checks.length - failing}/{checks.length}
              </span>
            ) : null}
          >
            {checks.length === 0 ? <p className="bos-caption">{t("sections.blog.checklistEmpty")}</p> : null}
            <ul className="bos-blog-checks">
              {checks.map((check) => (
                <li key={check.id} data-ok={check.ok ? "" : undefined}>
                  {check.ok ? <CheckCircleIcon size={14} /> : <CircleIcon size={14} />}
                  {t(`sections.blog.check.${check.id}`, { value: check.value ?? 0 })}
                </li>
              ))}
            </ul>
          </InspectorSection>

          <InspectorSection title={t("sections.blog.search")} expanded>
            <Field label={<>{t("sections.blog.seoTitle")} <Counter value={(meta.seoTitle ?? "").length} max={60} /></>} htmlFor="bos-blog-seo-title">
              <Textarea id="bos-blog-seo-title" rows={2} dir={rtl ? "rtl" : "ltr"} maxLength={60} value={meta.seoTitle ?? ""} onChange={(event) => change({ seoTitle: event.target.value.replace(/[\r\n]+/g, " ") })} />
            </Field>
            <Field label={<>{t("sections.blog.seoDescription")} <Counter value={(meta.seoDescription ?? "").length} min={105} max={160} /></>} htmlFor="bos-blog-seo-description">
              <Textarea id="bos-blog-seo-description" rows={3} dir={rtl ? "rtl" : "ltr"} maxLength={160} value={meta.seoDescription ?? ""} onChange={(event) => change({ seoDescription: event.target.value })} />
            </Field>
            <Field label={t("sections.blog.slug")} htmlFor="bos-blog-slug" hint={published ? t("sections.blog.slugHint") : undefined}>
              <Input id="bos-blog-slug" size="sm" dir="ltr" maxLength={80} value={meta.slug} onChange={(event) => { setSlugTouched(true); change({ slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") }); }} />
            </Field>
            <div className="bos-blog-serp" dir={rtl ? "rtl" : "ltr"} aria-label={t("sections.blog.searchPreview")}>
              <span className="bos-blog-serp__url" dir="ltr">{`${options.site.replace(/^https?:\/\//, "")} › blog › ${meta.slug}`}</span>
              <span className="bos-blog-serp__title">{searchTitle || t("sections.blog.title")}</span>
              <span className="bos-blog-serp__text">{meta.seoDescription || meta.summary || ""}</span>
            </div>
          </InspectorSection>

          <InspectorSection title={t("sections.blog.card")}>
            <Field label={<>{t("sections.blog.summary")} <Counter value={(meta.summary ?? "").length} max={320} /></>} htmlFor="bos-blog-summary">
              <Textarea id="bos-blog-summary" rows={3} dir={rtl ? "rtl" : "ltr"} maxLength={320} value={meta.summary ?? ""} onChange={(event) => change({ summary: event.target.value })} />
            </Field>
            <div className="bos-blog-share" style={meta.cover ? { backgroundImage: `url("${options.imageBase}${meta.cover.src}")` } : undefined} aria-label={t("sections.blog.sharePreview")}>
              <span dir={rtl ? "rtl" : "ltr"}>{meta.title || t("sections.blog.title")}</span>
            </div>
            <div className="bos-blog-toolrow">
              <Button size="sm" disabled={busy} onClick={() => coverInput.current?.click()}>
                <UploadIcon size={14} />
                {t(meta.cover ? "sections.blog.coverReplace" : "sections.blog.coverAdd")}
              </Button>
              {meta.cover ? <span className="bos-caption bos-num">{meta.cover.width} × {meta.cover.height}</span> : null}
              <input ref={coverInput} type="file" accept="image/*" hidden onChange={(event) => { void setCover(event.target.files?.[0]); event.target.value = ""; }} />
            </div>
            {meta.cover ? (
              <>
                <Field label={t("sections.blog.alt")} htmlFor="bos-blog-cover-alt" hint={t("sections.blog.altHint")}>
                  <Input id="bos-blog-cover-alt" size="sm" dir={rtl ? "rtl" : "ltr"} maxLength={300} value={meta.cover.alt} onChange={(event) => changeCover({ alt: event.target.value })} />
                </Field>
                <Field label={t("sections.blog.credit")} htmlFor="bos-blog-cover-credit">
                  <Input id="bos-blog-cover-credit" size="sm" maxLength={200} value={meta.cover.credit ?? ""} onChange={(event) => changeCover({ credit: event.target.value })} />
                </Field>
              </>
            ) : null}
          </InspectorSection>

          <InspectorSection title={t("sections.blog.sorting")}>
            <p className="bos-caption">{t("sections.blog.sharedHint")}</p>
            <Field label={t("sections.blog.category")} htmlFor="bos-blog-category">
              <Select id="bos-blog-category" size="sm" value={meta.category} onChange={(event) => change({ category: event.target.value })}>
                {options.categories.map((category) => (
                  <option key={category} value={category}>
                    {blogLabel(t, "categories", category)}
                  </option>
                ))}
              </Select>
            </Field>
            {options.branches.length > 0 ? (
              <Field label={t("sections.blog.branch")} htmlFor="bos-blog-branch">
                <Select id="bos-blog-branch" size="sm" value={meta.branch ?? ""} onChange={(event) => change({ branch: event.target.value || null })}>
                  <option value="">{t("sections.blog.noBranch")}</option>
                  {options.branches.map((branch) => (
                    <option key={branch.slug} value={branch.slug}>
                      {branch.title}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
            <Field label={t("sections.blog.tags")} htmlFor="bos-blog-tags" hint={t("sections.blog.tagsHint")}>
              <Input id="bos-blog-tags" size="sm" dir="ltr" value={tagsText} onChange={(event) => { setTagsText(event.target.value); touch(); }} />
            </Field>
            <Field label={t("sections.blog.author")} htmlFor="bos-blog-author">
              <Select id="bos-blog-author" size="sm" value={meta.author} onChange={(event) => change({ author: event.target.value })}>
                {options.authors.map((author) => (
                  <option key={author.slug} value={author.slug}>
                    {author.name}
                  </option>
                ))}
              </Select>
            </Field>
          </InspectorSection>

          <InspectorSection title={t("sections.blog.sources")}>
            <p className="bos-caption">{t("sections.blog.sourcesHint")}</p>
            {meta.sources.map((source, index) => (
              <div key={index} className="bos-blog-source">
                <Input size="sm" aria-label={t("sections.blog.sourceTitle")} placeholder={t("sections.blog.sourceTitle")} maxLength={300} value={source.title} onChange={(event) => changeSource(index, { title: event.target.value })} />
                <Input size="sm" dir="ltr" type="url" aria-label={t("sections.blog.sourceUrl")} placeholder="https://" maxLength={2000} value={source.url} onChange={(event) => changeSource(index, { url: event.target.value })} />
                <Input size="sm" aria-label={t("sections.blog.sourcePublisher")} placeholder={t("sections.blog.sourcePublisher")} maxLength={120} value={source.publisher ?? ""} onChange={(event) => changeSource(index, { publisher: event.target.value })} />
                <Button size="sm" variant="ghost" iconOnly aria-label={t("sections.blog.remove")} onClick={() => change({ sources: meta.sources.filter((_, i) => i !== index) })}>
                  <TrashIcon size={14} />
                </Button>
              </div>
            ))}
            <Button size="sm" onClick={() => change({ sources: [...meta.sources, { title: "", url: "" }] })}>
              <PlusIcon size={14} />
              {t("sections.blog.sourceAdd")}
            </Button>
          </InspectorSection>

          {scienceTools ? (
            <InspectorSection title={t("sections.blog.related")}>
              <p className="bos-caption">{t("sections.blog.relatedHint")}</p>
              {(["topics", "terms", "physicists", "playgrounds"] as const).map((kind) => (
                <Field key={kind} label={t(`sections.blog.relatedKind.${kind}`)} htmlFor={`bos-blog-related-${kind}`} hint={kind === "topics" ? t("sections.blog.topicsHint") : undefined}>
                  <Input id={`bos-blog-related-${kind}`} size="sm" dir="ltr" value={relatedText[kind]} onChange={(event) => { setRelatedText({ ...relatedText, [kind]: event.target.value }); touch(); }} />
                </Field>
              ))}
            </InspectorSection>
          ) : null}
          <InspectorSection title={t("sections.blog.correction")}>
            <Field label={t("sections.blog.correctionLabel")} htmlFor="bos-blog-correction" hint={t("sections.blog.correctionHint")}>
              <Textarea id="bos-blog-correction" rows={2} dir={rtl ? "rtl" : "ltr"} maxLength={600} value={meta.correction ?? ""} onChange={(event) => change({ correction: event.target.value })} />
            </Field>
          </InspectorSection>
        </aside>
      </div>
    </div>
  );
}
