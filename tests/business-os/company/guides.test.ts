import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { prepareNote } from "@/lib/business-os/brain/prepare";
import { noteKey, parseLinks, titleProblem } from "@/lib/business-os/brain/wikilinks";
import { CHECKLIST, CHECKLIST_TAGS } from "@/lib/business-os/company/checklist";
import { allGuides, GUIDE_FOLDER, GUIDE_TRANSLATION_DIRS, guideNoteBody, guideNoteTitle, GUIDES_DIR, planGuideSync, readGuide, readLocalizedGuide, type Guide } from "@/lib/business-os/company/guides";

const HEADINGS = ["What it is", "Why you need it", "The law", "How to get or produce it", "Deadlines and penalties", "Keep it current", "Official links"];
const OFFICIAL = ["legislation.gov.uk", "gov.uk", "service.gov.uk", "ico.org.uk"];

function guideFiles(): string[] {
  try {
    return readdirSync(GUIDES_DIR);
  } catch {
    return [];
  }
}

test("every checklist tag has a guide, and no guide is left without a checklist row", () => {
  assert.deepEqual(guideFiles().sort(), CHECKLIST_TAGS.map((tag) => `${tag}.md`).sort());
});

test("each guide follows the agreed shape", async () => {
  const guides = await allGuides();
  assert.equal(guides.length, CHECKLIST.length);
  for (const { tag, markdown } of guides) {
    const lines = markdown.split(/\r?\n/);
    assert.deepEqual(lines.filter((line) => /^## /.test(line)).map((line) => line.slice(3).trim()), HEADINGS, `${tag}: headings`);
    assert.ok(!lines.some((line) => /^# /.test(line)), `${tag}: no H1`);
    assert.ok(!markdown.startsWith("---"), `${tag}: no front matter`);

    const hosts = [...markdown.matchAll(/https:\/\/([a-z0-9.-]+)/gi)].map((match) => match[1].toLowerCase().replace(/\.$/, ""));
    assert.ok(hosts.some((host) => OFFICIAL.some((official) => host === official || host.endsWith(`.${official}`))), `${tag}: an official link`);

    const last = lines.filter((line) => line.trim()).at(-1) ?? "";
    const reviewed = /^Last reviewed: (\d{4}-\d{2}-\d{2})\. Not legal advice\.$/.exec(last);
    assert.ok(reviewed, `${tag}: last line is "${last}"`);
    assert.equal(new Date(`${reviewed[1]}T00:00:00Z`).toISOString().slice(0, 10), reviewed[1], `${tag}: review date`);
  }
});

const HEADINGS_RU = ["Что это", "Зачем нужно", "Закон", "Как получить или подготовить", "Сроки и штрафы", "Как поддерживать актуальность", "Официальные ссылки"];
const links = (markdown: string) => [...markdown.matchAll(/\]\((https:[^)\s]+)\)/g)].map((match) => match[1]);

test("every guide has a Russian translation with the same links, the agreed headings and a review line", async () => {
  const dir = GUIDE_TRANSLATION_DIRS.ru!;
  assert.deepEqual(readdirSync(dir).sort(), CHECKLIST_TAGS.map((tag) => `${tag}.md`).sort());
  for (const english of await allGuides()) {
    const russian = await readGuide(english.tag, dir);
    assert.ok(russian, `${english.tag}: translated`);
    const lines = russian.markdown.split(/\r?\n/);
    assert.deepEqual(lines.filter((line) => /^## /.test(line)).map((line) => line.slice(3).trim()), HEADINGS_RU, `${english.tag}: headings`);
    assert.deepEqual(links(russian.markdown), links(english.markdown), `${english.tag}: links`);
    const date = /Last reviewed: (\d{4}-\d{2}-\d{2})\./.exec(english.markdown)?.[1];
    assert.equal(lines.filter((line) => line.trim()).at(-1), `Последняя проверка: ${date}. Не является юридической консультацией.`, `${english.tag}: review line`);
  }
});

test("a localized guide falls back to English when no translation exists", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "guides-ru-"));
  writeFileSync(path.join(dir, "req-articles.md"), "## Что это\n\nУстав.\n");
  assert.equal((await readLocalizedGuide("req-articles", "ru", { ru: dir }))?.markdown, "## Что это\n\nУстав.\n");
  assert.equal((await readLocalizedGuide("req-memorandum", "ru", { ru: dir }))?.markdown, (await readGuide("req-memorandum"))?.markdown);
  assert.equal((await readLocalizedGuide("req-articles", "en", { ru: dir }))?.markdown, (await readGuide("req-articles"))?.markdown);
});

test("guide note titles are valid, unique note titles in a valid folder", () => {
  const titles = CHECKLIST.map(guideNoteTitle);
  assert.equal(new Set(titles.map(noteKey)).size, titles.length);
  for (const title of titles) {
    assert.equal(titleProblem(title), null, title);
    const prepared = prepareNote({ title, folder: GUIDE_FOLDER, body: "" });
    assert.deepEqual(prepared, { title, folder: GUIDE_FOLDER, body_md: "", tags: [], links: [] });
  }
});

test("a guide is read only for a checklist tag", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "guides-"));
  writeFileSync(path.join(dir, "req-articles.md"), "## What it is\n\nThe rule book.\n");
  writeFileSync(path.join(dir, "secret.md"), "no");
  assert.deepEqual(await readGuide("req-articles", dir), {
    tag: "req-articles",
    title: "Articles of association",
    noteTitle: "Guide - Articles of association",
    markdown: "## What it is\n\nThe rule book.\n",
  });
  assert.equal(await readGuide("req-memorandum", dir), null); // not written yet
  assert.equal(await readGuide("secret", dir), null);
  assert.equal(await readGuide("../guides-x/req-articles", dir), null);
  assert.deepEqual((await allGuides(dir)).map((guide) => guide.tag), ["req-articles"]);
});

const guide = (markdown: string): Guide => ({ tag: "req-articles", title: "Articles of association", noteTitle: "Guide - Articles of association", markdown });
const KEY = noteKey("Guide - Articles of association");

test("a synced note carries the guide, its grouping tags, and a marker that parses as neither tag nor link", () => {
  const body = guideNoteBody(guide("## What it is\n\nThe rule book. See https://www.gov.uk/x#part\n"));
  assert.match(body, /^## What it is\n\nThe rule book\. See https:\/\/www\.gov\.uk\/x#part\n\n#legal #company-checklist\n\n<!-- company-guide tag=req-articles sha256=[0-9a-f]{64} -->\n$/);
  const prepared = prepareNote({ title: "Guide - Articles of association", folder: GUIDE_FOLDER, body });
  assert.ok(!("error" in prepared));
  assert.deepEqual(prepared.tags, ["legal", "company-checklist"]);
  assert.deepEqual(parseLinks(body), []);
});

test("sync creates a missing note and leaves an identical one alone", () => {
  const first = guide("## What it is\n\nOne.\n");
  const body = guideNoteBody(first);
  assert.deepEqual(planGuideSync([first], new Map()), { write: [{ title: first.noteTitle, body }], created: 1, updated: 0, unchanged: 0, skipped: [] });
  assert.deepEqual(planGuideSync([first], new Map([[KEY, body]])), { write: [], created: 0, updated: 0, unchanged: 1, skipped: [] });
});

test("sync updates a note nobody edited when the guide changed", () => {
  const stored = guideNoteBody(guide("## What it is\n\nOne.\n"));
  const next = guide("## What it is\n\nTwo.\n");
  assert.deepEqual(planGuideSync([next], new Map([[KEY, stored]])), { write: [{ title: next.noteTitle, body: guideNoteBody(next) }], created: 0, updated: 1, unchanged: 0, skipped: [] });
});

test("sync skips a note the owner edited, one whose marker was removed, and one that was never a guide", () => {
  const stored = guideNoteBody(guide("## What it is\n\nOne.\n"));
  const next = guide("## What it is\n\nTwo.\n");
  const skipped = { write: [], created: 0, updated: 0, unchanged: 0, skipped: [next.noteTitle] };
  assert.deepEqual(planGuideSync([next], new Map([[KEY, stored.replace("One.", "One. My own note.")]])), skipped);
  assert.deepEqual(planGuideSync([next], new Map([[KEY, stored.replace(/<!--.*-->\n$/, "")]])), skipped);
  assert.deepEqual(planGuideSync([next], new Map([[KEY, "My own page with the same name."]])), skipped);
  // A marker copied from another guide does not vouch for this one.
  assert.deepEqual(planGuideSync([next], new Map([[KEY, guideNoteBody({ tag: "req-memorandum", markdown: "## What it is\n\nOne.\n" })]])), skipped);
});
