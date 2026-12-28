import assert from "node:assert/strict";
import test from "node:test";
import { savedReplies, selectKb, type KbNote } from "@/lib/business-os/support/kb";

const note = (title: string, folder: string, body: string, updatedAt: string): KbNote => ({ title, folder, body, updatedAt });
const NOTES = [
  note("Plans", "Support/Physics", "Free, Starter, Pro.", "2026-12-20T00:00:00Z"),
  note("Cancel on the web", "Support/Physics", "Open Billing.", "2026-12-27T00:00:00Z"),
  note("Thanks", "Support/Physics/Saved replies", "Thank you for writing.", "2026-12-25T00:00:00Z"),
  note("Empty", "Support/Physics", "   ", "2026-12-28T00:00:00Z"),
  note("Deploy", "Projects/Physics", "pm2 restart", "2026-12-28T00:00:00Z"),
  note("Lookalike", "Support/PhysicsOld", "Old.", "2026-12-28T00:00:00Z"),
];

test("the knowledge base is the support folder and below, newest first, without empty notes", () => {
  const kb = selectKb(NOTES, "Support/Physics");
  assert.deepEqual(kb.notes.map((item) => item.title), ["Cancel on the web", "Thanks", "Plans"]);
  assert.deepEqual(kb.omitted, []);
});

test("whole notes are kept until the cap; what does not fit is named, and a smaller older note can still fit", () => {
  const long = note("Long", "Support/Physics", "x".repeat(500), "2026-12-26T00:00:00Z");
  const kb = selectKb([...NOTES, long], "Support/Physics", 120);
  assert.deepEqual(kb.notes.map((item) => item.title), ["Cancel on the web", "Thanks", "Plans"]);
  assert.deepEqual(kb.omitted, ["Long"]);
  assert.ok(kb.notes.reduce((sum, item) => sum + item.title.length + item.body.length, 0) <= 120);
  assert.deepEqual(selectKb(NOTES, "Support/Physics", 10), { notes: [], omitted: ["Cancel on the web", "Thanks", "Plans"] });
});

test("an empty knowledge base and a product without a folder give nothing", () => {
  assert.deepEqual(selectKb([], "Support/Physics"), { notes: [], omitted: [] });
  assert.deepEqual(savedReplies(NOTES, "doppler"), []);
});

test("saved replies are the notes of the Saved replies subfolder", () => {
  assert.deepEqual(savedReplies(NOTES, "physics"), [{ title: "Thanks", body: "Thank you for writing." }]);
});
