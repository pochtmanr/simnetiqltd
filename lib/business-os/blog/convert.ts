import type { Block, CalloutVariant, FigureContent, Inline } from "@/lib/business-os/blog/types";
import { CALLOUT_VARIANTS } from "@/lib/business-os/blog/types";

/**
 * The editor's document (Tiptap JSON) to the product's blocks and back. Pure, so it is tested
 * without a browser. How the two map:
 *
 *   heading 2            a section: it holds everything up to the next heading 2
 *   heading 3, 4         heading
 *   bold, italic, code   strong, em, code
 *   link mark            link; `term` and `physicist` marks become links to those pages
 *   formula (inline)     formula; equation (block) is a displayed equation
 *   figure               a picture, or one of the product's live figures
 *   blockquote           quote; a last line that starts with a dash names who said it
 *   lists, tables        one run of text per item or cell
 */

export type DocNode = {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
};

type Mark = NonNullable<DocNode["marks"]>[number];

const CITE = /^\s*(?:—|–|--)\s*/;
const str = (value: unknown): string => (typeof value === "string" ? value : "");
const words = (slug: string) => slug.replace(/-/g, " ");

// ---------------------------------------------------------------------------
// Blocks to the editor
// ---------------------------------------------------------------------------

function inlineNodes(inlines: readonly Inline[], marks: Mark[] = []): DocNode[] {
  const text = (value: string, extra: Mark[] = []): DocNode[] =>
    value ? [{ type: "text", text: value, ...(marks.length + extra.length ? { marks: [...marks, ...extra] } : {}) }] : [];
  return inlines.flatMap((inline): DocNode[] => {
    if (typeof inline === "string") return text(inline);
    switch (inline.kind) {
      case "em":
        return inlineNodes(inline.inlines, [...marks, { type: "italic" }]);
      case "strong":
        return inlineNodes(inline.inlines, [...marks, { type: "bold" }]);
      case "code":
        return text(inline.text, [{ type: "code" }]);
      case "formula":
        return [{ type: "formula", attrs: { tex: inline.tex } }];
      case "link":
        return text(inline.text, [{ type: "link", attrs: { href: inline.href } }]);
      case "term":
        return text(inline.text ?? words(inline.slug), [{ type: "term", attrs: { slug: inline.slug } }]);
      case "physicist":
        return text(inline.text ?? words(inline.slug), [{ type: "physicist", attrs: { slug: inline.slug } }]);
    }
  });
}

const paragraph = (inlines: readonly Inline[]): DocNode => {
  const content = inlineNodes(inlines);
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
};

function blockNodes(blocks: readonly Block[]): DocNode[] {
  return blocks.flatMap((block): DocNode[] => {
    switch (block.type) {
      case "section":
        return [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: block.title }] }, ...blockNodes(block.children)];
      case "heading":
        return [{ type: "heading", attrs: { level: block.level }, content: [{ type: "text", text: block.text }] }];
      case "paragraph":
        return [paragraph(block.inlines)];
      case "equation":
        return [{ type: "equation", attrs: { tex: block.tex } }];
      case "figure": {
        const c = block.content;
        return [
          {
            type: "figure",
            attrs:
              c.kind === "image"
                ? { kind: "image", src: c.src, alt: c.alt, credit: c.credit ?? "", width: c.width ?? null, height: c.height ?? null, caption: block.caption ?? "" }
                : { kind: "simulation", component: c.component, props: c.props ?? null, caption: block.caption ?? "" },
          },
        ];
      }
      case "callout": {
        const content = blockNodes(block.children);
        return [{ type: "callout", attrs: { variant: block.variant }, content: content.length ? content : [{ type: "paragraph" }] }];
      }
      case "list":
        return [
          {
            type: block.ordered ? "orderedList" : "bulletList",
            content: block.items.map((item) => ({ type: "listItem", content: [paragraph(item)] })),
          },
        ];
      case "quote":
        return [{ type: "blockquote", content: [paragraph(block.inlines), ...(block.cite ? [paragraph([`— ${block.cite}`])] : [])] }];
      case "table": {
        const row = (cells: readonly Inline[][], cell: "tableHeader" | "tableCell"): DocNode => ({
          type: "tableRow",
          content: cells.map((inlines) => ({ type: cell, content: [paragraph(inlines)] })),
        });
        return [{ type: "table", content: [...(block.header ? [row(block.header, "tableHeader")] : []), ...block.rows.map((cells) => row(cells, "tableCell"))] }];
      }
    }
  });
}

export function blocksToDoc(blocks: readonly Block[]): DocNode {
  const content = blockNodes(blocks);
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

// ---------------------------------------------------------------------------
// The editor to blocks
// ---------------------------------------------------------------------------

/** Joins neighbours that say the same thing twice: two strings, two strongs, two ems. */
function tidy(inlines: Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const inline of inlines) {
    const last = out[out.length - 1];
    if (typeof inline === "string" && typeof last === "string") out[out.length - 1] = last + inline;
    else if (typeof inline !== "string" && typeof last === "object" && (inline.kind === "em" || inline.kind === "strong") && last.kind === inline.kind) {
      out[out.length - 1] = { kind: inline.kind, inlines: tidy([...(last as { inlines: Inline[] }).inlines, ...inline.inlines]) };
    } else out.push(inline);
  }
  return out;
}

function inlinesOf(node: DocNode | undefined): Inline[] {
  const out: Inline[] = [];
  for (const child of node?.content ?? []) {
    if (child.type === "formula") {
      const tex = str(child.attrs?.tex).trim();
      if (tex) out.push({ kind: "formula", tex });
      continue;
    }
    if (child.type === "hardBreak") {
      out.push(" ");
      continue;
    }
    if (child.type !== "text" || !child.text) continue;
    const mark = (type: string) => child.marks?.find((m) => m.type === type);
    const slugOf = (m: Mark | undefined) => str(m?.attrs?.slug);
    let inline: Inline = child.text;
    if (mark("code")) inline = { kind: "code", text: child.text };
    else if (slugOf(mark("term"))) inline = { kind: "term", slug: slugOf(mark("term")), text: child.text };
    else if (slugOf(mark("physicist"))) inline = { kind: "physicist", slug: slugOf(mark("physicist")), text: child.text };
    else if (str(mark("link")?.attrs?.href)) inline = { kind: "link", href: str(mark("link")?.attrs?.href), text: child.text };
    if (mark("italic")) inline = { kind: "em", inlines: [inline] };
    if (mark("bold")) inline = { kind: "strong", inlines: [inline] };
    out.push(inline);
  }
  return tidy(out);
}

const isBlank = (inlines: Inline[]) => inlines.every((inline) => typeof inline === "string" && !inline.trim());

/** The text of a node made of paragraphs (a list item, a table cell, a quote), as one run. */
function runOf(node: DocNode): Inline[] {
  const parts = (node.content ?? []).filter((child) => child.type === "paragraph").map(inlinesOf).filter((inlines) => !isBlank(inlines));
  return tidy(parts.flatMap((inlines, i) => (i === 0 ? inlines : [" ", ...inlines])));
}

/** Every item of a list, items of lists nested inside it included, in reading order. */
function listItems(list: DocNode): Inline[][] {
  return (list.content ?? []).flatMap((item) => {
    const own = runOf(item);
    const nested = (item.content ?? []).filter((child) => child.type === "bulletList" || child.type === "orderedList").flatMap(listItems);
    return [...(isBlank(own) ? [] : [own]), ...nested];
  });
}

const plain = (node: DocNode): string => (node.content ?? []).map((child) => child.text ?? "").join("").trim();

function innerBlocks(nodes: readonly DocNode[]): Block[] {
  return nodes.flatMap((node): Block[] => {
    switch (node.type) {
      case "heading": {
        const text = plain(node);
        // A heading 2 cannot sit inside a callout; there it is a heading 3.
        return text ? [{ type: "heading", level: node.attrs?.level === 4 ? 4 : 3, text }] : [];
      }
      case "paragraph": {
        const inlines = inlinesOf(node);
        return isBlank(inlines) ? [] : [{ type: "paragraph", inlines }];
      }
      case "equation": {
        const tex = str(node.attrs?.tex).trim();
        return tex ? [{ type: "equation", tex }] : [];
      }
      case "figure": {
        const a = node.attrs ?? {};
        const caption = str(a.caption).trim();
        let content: FigureContent | null = null;
        if (a.kind === "simulation" && str(a.component)) {
          const props = a.props && typeof a.props === "object" ? (a.props as Record<string, unknown>) : undefined;
          content = { kind: "simulation", component: str(a.component), ...(props ? { props } : {}) };
        } else if (a.kind === "image" && str(a.src)) {
          const credit = str(a.credit).trim();
          content = {
            kind: "image",
            src: str(a.src),
            alt: str(a.alt).trim(),
            ...(credit ? { credit } : {}),
            ...(typeof a.width === "number" && typeof a.height === "number" ? { width: a.width, height: a.height } : {}),
          };
        }
        return content ? [{ type: "figure", ...(caption ? { caption } : {}), content }] : [];
      }
      case "callout": {
        const variant = CALLOUT_VARIANTS.includes(node.attrs?.variant as CalloutVariant) ? (node.attrs?.variant as CalloutVariant) : "note";
        const children = innerBlocks(node.content ?? []);
        return children.length ? [{ type: "callout", variant, children }] : [];
      }
      case "bulletList":
      case "orderedList": {
        const items = listItems(node);
        return items.length ? [{ type: "list", ordered: node.type === "orderedList", items }] : [];
      }
      case "blockquote": {
        const lines = (node.content ?? []).filter((child) => child.type === "paragraph").map(inlinesOf).filter((inlines) => !isBlank(inlines));
        const last = lines[lines.length - 1];
        const cited = lines.length > 1 && last.length === 1 && typeof last[0] === "string" && CITE.test(last[0]);
        const cite = cited ? (last[0] as string).replace(CITE, "").trim() : "";
        const body = tidy((cited ? lines.slice(0, -1) : lines).flatMap((inlines, i) => (i === 0 ? inlines : [" ", ...inlines])));
        return body.length ? [{ type: "quote", inlines: body, ...(cite ? { cite } : {}) }] : [];
      }
      case "table": {
        const rows = (node.content ?? []).filter((row) => row.type === "tableRow" && row.content?.length);
        const cells = (row: DocNode) => (row.content ?? []).map(runOf);
        const headed = rows.length > 1 && (rows[0].content ?? []).every((cell) => cell.type === "tableHeader");
        const body = (headed ? rows.slice(1) : rows).map(cells);
        return body.length ? [{ type: "table", ...(headed ? { header: cells(rows[0]) } : {}), rows: body }] : [];
      }
      default:
        return [];
    }
  });
}

export function docToBlocks(doc: DocNode): Block[] {
  const out: Block[] = [];
  let section: Extract<Block, { type: "section" }> | null = null;
  let run: DocNode[] = [];
  const flush = () => {
    const blocks = innerBlocks(run);
    run = [];
    if (section) section.children.push(...blocks);
    else out.push(...blocks);
  };
  for (const node of doc.content ?? []) {
    const title = node.type === "heading" && node.attrs?.level === 2 ? plain(node) : "";
    if (!title) {
      // An empty heading 2 starts nothing: what follows stays where it was.
      if (!(node.type === "heading" && node.attrs?.level === 2)) run.push(node);
      continue;
    }
    flush();
    section = { type: "section", index: out.filter((block) => block.type === "section").length + 1, title, children: [] };
    out.push(section);
  }
  flush();
  return out;
}
