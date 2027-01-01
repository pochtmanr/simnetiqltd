import assert from "node:assert/strict";
import { createElement } from "react";
import test from "node:test";
import { BlogPanel } from "@/components/business-os/admin/blog/blog-panel";
import { blogSettings } from "@/lib/business-os/blog/client";
import type { BlogListRow } from "@/lib/business-os/blog/types";
import { bosStaticMarkup } from "../bos-render";

test("the public editor settings omit credentials and moderation is opt-in", () => {
  assert.deepEqual(blogSettings("physics", {}), { primaryLocale: "en", scienceTools: true, moderation: false });
  assert.equal(blogSettings("physics", { BLOG_MODERATION_ENABLED: "1" })?.moderation, true);
  assert.equal(blogSettings("constructor", { BLOG_MODERATION_ENABLED: "1" }), null);
  assert.equal(blogSettings("visapassage", {}), null);
});

test("the register uses each blog's primary language and handles new categories", async () => {
  const post: BlogListRow = {
    id: "shared", locale: "en", slug: "one", status: "draft", title: "English title", category: "visa-updates",
    branch: null, pinned: false, word_count: 81, published_at: null, updated_at: null,
  };
  const page = await bosStaticMarkup(createElement(BlogPanel, {
    project: "example", posts: [post, { ...post, locale: "fr", title: "Titre principal", status: "published" }],
    primaryLocale: "fr", scienceTools: false, canWrite: true, canPublish: true,
  }));
  assert.match(page, /Titre principal/);
  assert.match(page, /visa updates/);
  assert.doesNotMatch(page, /English title|sections.blog.categories/);
  assert.match(page, /EN · Draft/);
  assert.match(page, /FR · Published/);
  assert.equal(page.match(/class="bos-blog-story"/g)?.length, 1);
});
