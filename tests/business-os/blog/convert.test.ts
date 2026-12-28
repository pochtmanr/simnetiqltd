import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createVerifier } from "@/contracts/business-os/v1/hmac-sign.mjs";
import { blogConfigured, callBlog, hasBlog } from "@/lib/business-os/blog/client";
import { blocksToDoc, docToBlocks, type DocNode } from "@/lib/business-os/blog/convert";
import { slugify, type Block, type BlogPostInput } from "@/lib/business-os/blog/types";

const here = dirname(fileURLToPath(import.meta.url));
/** A post as the editor sends it. Physics keeps a copy and tests that its endpoint accepts it. */
const FIXTURE = JSON.parse(readFileSync(join(here, "../../../contracts/physics-blog/v1/editor-post.json"), "utf8")) as BlogPostInput;

const text = (value: string, ...marks: string[]): DocNode => ({ type: "text", text: value, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const p = (...content: DocNode[]): DocNode => ({ type: "paragraph", content });
const h = (level: number, value: string): DocNode => ({ type: "heading", attrs: { level }, content: [text(value)] });

test("the contract post survives the editor unchanged", () => {
  assert.deepEqual(docToBlocks(blocksToDoc(FIXTURE.blocks)), FIXTURE.blocks);
});

test("a heading 2 opens a section that holds what follows", () => {
  const blocks = docToBlocks({ type: "doc", content: [p(text("Lead.")), h(2, "First"), p(text("One.")), h(3, "Detail"), h(2, "Second"), p(text("Two."))] });
  assert.deepEqual(blocks, [
    { type: "paragraph", inlines: ["Lead."] },
    { type: "section", index: 1, title: "First", children: [{ type: "paragraph", inlines: ["One."] }, { type: "heading", level: 3, text: "Detail" }] },
    { type: "section", index: 2, title: "Second", children: [{ type: "paragraph", inlines: ["Two."] }] },
  ] satisfies Block[]);
});

test("empty paragraphs, headings, formulas and figures are left out", () => {
  const doc: DocNode = {
    type: "doc",
    content: [
      { type: "paragraph" },
      p(text("   ")),
      { type: "heading", attrs: { level: 2 } },
      p(text("Kept.")),
      { type: "equation", attrs: { tex: "  " } },
      { type: "figure", attrs: { kind: "image", src: "" } },
      { type: "callout", attrs: { variant: "note" }, content: [{ type: "paragraph" }] },
    ],
  };
  assert.deepEqual(docToBlocks(doc), [{ type: "paragraph", inlines: ["Kept."] }]);
});

test("marks become nested inlines, and neighbours are joined", () => {
  const link: DocNode = { type: "text", text: "the paper", marks: [{ type: "bold" }, { type: "link", attrs: { href: "https://arxiv.org/abs/1" } }] };
  const term: DocNode = { type: "text", text: "entropy", marks: [{ type: "term", attrs: { slug: "entropy" } }] };
  const blocks = docToBlocks({ type: "doc", content: [p(text("See "), text("this and ", "bold"), link, text(" on "), term, { type: "formula", attrs: { tex: "S" } })] });
  assert.deepEqual(blocks, [
    {
      type: "paragraph",
      inlines: [
        "See ",
        { kind: "strong", inlines: ["this and ", { kind: "link", href: "https://arxiv.org/abs/1", text: "the paper" }] },
        " on ",
        { kind: "term", slug: "entropy", text: "entropy" },
        { kind: "formula", tex: "S" },
      ],
    },
  ] satisfies Block[]);
});

test("a quote's last line with a dash names who said it", () => {
  const quote = (...lines: string[]): DocNode => ({ type: "doc", content: [{ type: "blockquote", content: lines.map((line) => p(text(line))) }] });
  assert.deepEqual(docToBlocks(quote("It moves.", "— Galileo")), [{ type: "quote", inlines: ["It moves."], cite: "Galileo" }]);
  assert.deepEqual(docToBlocks(quote("It moves.", "And yet.")), [{ type: "quote", inlines: ["It moves. And yet."] }]);
  assert.deepEqual(docToBlocks(quote("— alone")), [{ type: "quote", inlines: ["— alone"] }]);
});

test("nested lists are flattened and a heading 2 in a callout becomes a heading 3", () => {
  const item = (value: string, ...more: DocNode[]): DocNode => ({ type: "listItem", content: [p(text(value)), ...more] });
  const doc: DocNode = {
    type: "doc",
    content: [
      { type: "bulletList", content: [item("one", { type: "bulletList", content: [item("one a")] }), item("two")] },
      { type: "callout", attrs: { variant: "warning" }, content: [h(2, "Careful"), p(text("Hot."))] },
    ],
  };
  assert.deepEqual(docToBlocks(doc), [
    { type: "list", ordered: false, items: [["one"], ["one a"], ["two"]] },
    { type: "callout", variant: "warning", children: [{ type: "heading", level: 3, text: "Careful" }, { type: "paragraph", inlines: ["Hot."] }] },
  ] satisfies Block[]);
});

test("slugify makes an address from a title", () => {
  assert.equal(slugify("  Light Bends Twice: a New Result!  "), "light-bends-twice-a-new-result");
  assert.equal(slugify("Schrödinger’s cat"), "schrodinger-s-cat");
  assert.ok(slugify("a".repeat(200)).length <= 80);
});

test("the Physics editor is discoverable before setup and never mixes key pairs", () => {
  const fallback = { ACTIONS_PHYSICS_KEY_ID: "action-id", ACTIONS_PHYSICS_SECRET: "action-secret" };
  assert.equal(hasBlog("physics"), true);
  assert.equal(hasBlog("doppler"), false);
  assert.equal(hasBlog("constructor"), false);
  assert.equal(blogConfigured("physics", { ...fallback, BLOG_PHYSICS_KEY_ID: "blog-id" }), false);
  assert.equal(blogConfigured("physics", { ...fallback, BLOG_PHYSICS_SECRET: "blog-secret" }), false);
  assert.equal(blogConfigured("physics", { BLOG_PHYSICS_KEY_ID: "blog-id", BLOG_PHYSICS_SECRET: "blog-secret" }), true);
});

test("callBlog signs the exact body and maps the product's refusals", async () => {
  const SECRET = "test-secret-do-not-use-in-production";
  const env = { ACTIONS_PHYSICS_KEY_ID: "bos_physics_test_actions", ACTIONS_PHYSICS_SECRET: SECRET };
  const now = Date.parse("2026-12-28T12:00:00.000Z");
  assert.equal(blogConfigured("physics", env), true);
  assert.equal(blogConfigured("physics", {}), false);
  assert.equal(blogConfigured("doppler", env), false);
  assert.deepEqual(await callBlog("physics", { op: "list" }, { env: {} }), { error: "unconfigured", status: 503 });

  const verifier = createVerifier({ keys: [{ keyId: env.ACTIONS_PHYSICS_KEY_ID, secret: SECRET, projectId: "physics", environment: "test", status: "active" }], now: () => now / 1000 });
  let seen = "";
  const reply = (status: number, payload: unknown) => async (url: string | URL | Request, init?: RequestInit) => {
    seen = String(url);
    const headers = init?.headers as Record<string, string>;
    const verdict = verifier.verify({
      keyId: headers["X-BOS-Key-Id"], timestamp: headers["X-BOS-Timestamp"], nonce: headers["X-BOS-Nonce"], signature: headers["X-BOS-Signature"],
      method: "POST", path: "/api/business-os/blog", query: [], body: Buffer.from(String(init?.body)), projectId: "physics", environment: "test",
    });
    assert.equal(verdict, "ok");
    return new Response(JSON.stringify(payload), { status });
  };
  const call = (status: number, payload: unknown, extra: Record<string, string> = {}) =>
    callBlog("physics", { op: "save", id: "x" }, { env: { ...env, ...extra }, now, fetcher: reply(status, payload) as typeof fetch });

  assert.deepEqual(await call(200, { ok: true, version: { id: "x" } }), { result: { ok: true, version: { id: "x" } } });
  assert.equal(seen, "https://physics.it.com/api/business-os/blog");
  assert.deepEqual(await call(400, { ok: false, error: "INVALID_POST", issues: ["title"] }), { error: "invalid_post", status: 400, detail: { issues: ["title"] } });
  assert.deepEqual(await call(422, { ok: false, error: "CHECKS_FAILED", failed: ["words"] }), { error: "checks_failed", status: 409, detail: { failed: ["words"] } });
  assert.deepEqual(await call(401, { ok: false, error: "invalid_signature" }), { error: "unauthorized", status: 502 });
  assert.deepEqual(await call(500, { ok: false, error: "DB_ERR" }), { error: "source_unavailable", status: 502 });
  await call(200, { ok: true }, { BLOG_PHYSICS_ORIGIN: "http://localhost:3000" });
  assert.equal(seen, "http://localhost:3000/api/business-os/blog");
});
