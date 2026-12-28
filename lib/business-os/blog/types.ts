/**
 * A blog post as a product's blog endpoint takes it (physics: `POST /api/business-os/blog`,
 * checked there by `lib/blog/validate.ts`). The body is the product's own block format, the same
 * one its topic pages use, so a post can hold live figures, formulas and links to its dictionary.
 */

export type Inline =
  | string
  | { kind: "em"; inlines: Inline[] }
  | { kind: "strong"; inlines: Inline[] }
  | { kind: "code"; text: string }
  | { kind: "formula"; tex: string }
  | { kind: "link"; href: string; text: string }
  | { kind: "term"; slug: string; text?: string }
  | { kind: "physicist"; slug: string; text?: string };

export type FigureContent =
  | { kind: "image"; src: string; alt: string; credit?: string; width?: number; height?: number }
  | { kind: "simulation"; component: string; props?: Record<string, unknown> };

export const CALLOUT_VARIANTS = ["note", "info", "intuition", "math", "warning"] as const;
export type CalloutVariant = (typeof CALLOUT_VARIANTS)[number];

export type Block =
  | { type: "section"; index: number; title: string; children: Block[] }
  | { type: "heading"; level: 3 | 4; text: string }
  | { type: "paragraph"; inlines: Inline[] }
  | { type: "equation"; id?: string; tex: string; prose?: string }
  | { type: "figure"; caption?: string; content: FigureContent }
  | { type: "callout"; variant: CalloutVariant; children: Block[] }
  | { type: "list"; ordered: boolean; items: Inline[][] }
  | { type: "quote"; inlines: Inline[]; cite?: string }
  | { type: "table"; header?: Inline[][]; rows: Inline[][][] };

export type BlogCover = { src: string; alt: string; credit?: string; width: number; height: number };
export type BlogSource = { title: string; url: string; publisher?: string };
export type BlogRelated = { topics: string[]; terms: string[]; physicists: string[]; playgrounds: string[] };

export type BlogPostInput = {
  slug: string;
  title: string;
  seoTitle: string | null;
  seoDescription: string | null;
  summary: string | null;
  blocks: Block[];
  cover: BlogCover | null;
  category: string;
  branch: string | null;
  tags: string[];
  sources: BlogSource[];
  related: BlogRelated;
  author: string;
  correction: string | null;
};

export type BlogCheck = { id: string; ok: boolean; value?: number };

/** One language of a post, as the product returns it to the editor. */
export type BlogVersion = {
  id: string;
  locale: string;
  status: "draft" | "published";
  pinned: boolean;
  wordCount: number;
  publishedAt: string | null;
  updatedAt: string | null;
  url: string;
  post: BlogPostInput;
  checks: BlogCheck[];
};

export type BlogListRow = {
  id: string;
  locale: string;
  slug: string;
  status: "draft" | "published";
  title: string;
  category: string;
  branch: string | null;
  pinned: boolean;
  word_count: number;
  published_at: string | null;
  updated_at: string | null;
};

/** What the editor offers to pick from; the product is the source, so the lists never drift. */
export type BlogOptions = {
  categories: string[];
  authors: { slug: string; name: string }[];
  branches: { slug: string; title: string }[];
  locales: string[];
  imageBase: string;
  site: string;
  figures: { id: string; caption: string; topic: string | null }[];
};

/** The operations of the product's endpoint. Public operations require a confirmed browser. */
export const BLOG_OPS = ["options", "list", "get", "save", "upload", "preview", "commentQueue", "moderateComment", "publish", "unpublish", "pin", "delete"] as const;
export type BlogOp = (typeof BLOG_OPS)[number];
export const BLOG_PUBLIC_OPS: ReadonlySet<string> = new Set(["moderateComment", "publish", "unpublish", "pin", "delete"]);

export function emptyPost(title: string, slug: string, author: string, category: string): BlogPostInput {
  return {
    slug,
    title,
    seoTitle: null,
    seoDescription: null,
    summary: null,
    blocks: [],
    cover: null,
    category,
    branch: null,
    tags: [],
    sources: [],
    related: { topics: [], terms: [], physicists: [], playgrounds: [] },
    author,
    correction: null,
  };
}

/** A title as a lowercase address: letters, digits and single hyphens, at most 80 characters. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
}
