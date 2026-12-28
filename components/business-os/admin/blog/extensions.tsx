"use client";

import { Mark, Node, mergeAttributes } from "@tiptap/core";
import { TableKit } from "@tiptap/extension-table";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import katex from "katex";
import { useState } from "react";
import { useBosT } from "@/components/business-os/i18n-provider";
import { TrashIcon } from "@/components/business-os/ui/icons";
import { Button, Input, Textarea } from "@/components/business-os/ui/primitives";

/**
 * What the post editor can hold, and nothing else: each node and mark here has a place in the
 * product's block format (lib/business-os/blog/convert.ts). Anything pasted that has no place,
 * such as colours, fonts or scripts, is dropped by the editor's schema.
 */

function tex(source: string, display: boolean): string {
  return katex.renderToString(source || "\\square", { throwOnError: false, displayMode: display });
}

/** A formula in the text, or a displayed equation. Click it to edit its TeX. */
function MathView({ node, updateAttributes, deleteNode, selected }: ReactNodeViewProps) {
  const t = useBosT();
  const display = node.type.name === "equation";
  const [editing, setEditing] = useState(!node.attrs.tex);
  const source = String(node.attrs.tex ?? "");
  return (
    <NodeViewWrapper as={display ? "div" : "span"} className={display ? "bos-blog-equation" : "bos-blog-formula"} data-selected={selected ? "" : undefined}>
      <button
        type="button"
        className="bos-blog-math"
        contentEditable={false}
        aria-label={`${t("sections.blog.tex")} ${source}`}
        onClick={() => setEditing(true)}
        dangerouslySetInnerHTML={{ __html: tex(source, display) }}
      />
      {editing ? (
        <Input
          size="sm"
          className="bos-blog-tex"
          dir="ltr"
          autoFocus
          aria-label={t("sections.blog.tex")}
          placeholder="E = mc^2"
          value={source}
          onChange={(event) => updateAttributes({ tex: event.target.value })}
          onBlur={() => (source.trim() ? setEditing(false) : deleteNode())}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
          }}
        />
      ) : null}
    </NodeViewWrapper>
  );
}

/** A picture or one of the product's live figures, with the words that go with it. */
function FigureView({ node, updateAttributes, deleteNode, extension, selected }: ReactNodeViewProps) {
  const t = useBosT();
  const a = node.attrs;
  const image = a.kind === "image";
  return (
    <NodeViewWrapper className="bos-blog-figure" data-selected={selected ? "" : undefined} contentEditable={false}>
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element -- a preview of a file in the product's own storage
        <img src={`${String(extension.options.imageBase)}${String(a.src)}`} alt="" width={a.width ?? undefined} height={a.height ?? undefined} />
      ) : (
        <div className="bos-blog-figure__live">
          <span className="bos-caption">{t("sections.blog.liveFigure")}</span>
          <strong>{String(a.component)}</strong>
        </div>
      )}
      <div className="bos-blog-figure__fields">
        {image ? (
          <>
            <Input size="sm" aria-label={t("sections.blog.alt")} placeholder={t("sections.blog.altHint")} maxLength={300} value={String(a.alt ?? "")} onChange={(event) => updateAttributes({ alt: event.target.value })} />
            <Input size="sm" aria-label={t("sections.blog.credit")} placeholder={t("sections.blog.credit")} maxLength={200} value={String(a.credit ?? "")} onChange={(event) => updateAttributes({ credit: event.target.value })} />
          </>
        ) : null}
        <Textarea rows={2} aria-label={t("sections.blog.caption")} placeholder={t("sections.blog.caption")} maxLength={600} value={String(a.caption ?? "")} onChange={(event) => updateAttributes({ caption: event.target.value })} />
        <Button size="sm" variant="ghost" onClick={deleteNode}>
          <TrashIcon size={14} />
          {t("sections.blog.remove")}
        </Button>
      </div>
    </NodeViewWrapper>
  );
}

const Formula = Node.create({
  name: "formula",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ tex: { default: "" } }),
  parseHTML: () => [{ tag: "span[data-formula]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-formula": "" })],
  addNodeView: () => ReactNodeViewRenderer(MathView, { as: "span" }),
});

const Equation = Node.create({
  name: "equation",
  group: "block",
  atom: true,
  addAttributes: () => ({ tex: { default: "" } }),
  parseHTML: () => [{ tag: "div[data-equation]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-equation": "" })],
  addNodeView: () => ReactNodeViewRenderer(MathView),
});

const Figure = Node.create<{ imageBase: string }>({
  name: "figure",
  group: "block",
  atom: true,
  draggable: true,
  addOptions: () => ({ imageBase: "" }),
  addAttributes: () => ({
    kind: { default: "image" },
    src: { default: "" },
    alt: { default: "" },
    credit: { default: "" },
    width: { default: null },
    height: { default: null },
    component: { default: "" },
    props: { default: null },
    caption: { default: "" },
  }),
  parseHTML: () => [{ tag: "div[data-figure]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-figure": "" })],
  addNodeView: () => ReactNodeViewRenderer(FigureView),
});

const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes: () => ({
    variant: {
      default: "note",
      parseHTML: (element) => element.getAttribute("data-callout") || "note",
      renderHTML: (attributes) => ({ "data-callout": attributes.variant }),
    },
  }),
  parseHTML: () => [{ tag: "div[data-callout]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { class: "bos-blog-callout" }), 0],
});

/** A link to a page of the product's dictionary (`term`) or to one of its physicists. */
const pageMark = (name: "term" | "physicist") =>
  Mark.create({
    name,
    inclusive: false,
    excludes: "link term physicist",
    addAttributes: () => ({
      slug: {
        default: "",
        parseHTML: (element) => element.getAttribute(`data-${name}`) || "",
        renderHTML: (attributes) => ({ [`data-${name}`]: attributes.slug, title: attributes.slug }),
      },
    }),
    parseHTML: () => [{ tag: `span[data-${name}]` }],
    renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { class: "bos-blog-page-link" }), 0],
  });

export function blogExtensions(imageBase: string) {
  return [
    StarterKit.configure({
      heading: { levels: [2, 3, 4] },
      link: { openOnClick: false, autolink: false, HTMLAttributes: { rel: null, target: null } },
      codeBlock: false,
      horizontalRule: false,
      strike: false,
      underline: false,
    }),
    TableKit.configure({ table: { resizable: false } }),
    Formula,
    Equation,
    Figure.configure({ imageBase }),
    Callout,
    pageMark("term"),
    pageMark("physicist"),
  ];
}
