import assert from "node:assert/strict";
import test from "node:test";
import { allFolders, folderCounts, leafOf, parentOf } from "@/lib/business-os/files/folders";

const row = (folder: string) => ({ folder });

test("folders: parent and leaf of a path", () => {
  assert.equal(parentOf("A/B/C"), "A/B");
  assert.equal(parentOf("A"), "");
  assert.equal(leafOf("A/B/C"), "C");
  assert.equal(leafOf("A"), "A");
});

test("folders: every folder with its ancestors, plus session folders, sorted", () => {
  assert.deepEqual(allFolders([row("Legal/2026"), row(""), row("Ops")], ["New"]), ["Legal", "Legal/2026", "New", "Ops"]);
});

test("folders: counts roll up into ancestors and the total", () => {
  const counts = folderCounts([row("Legal/2026"), row("Legal"), row("")]);
  assert.equal(counts.get(""), 3);
  assert.equal(counts.get("Legal"), 2);
  assert.equal(counts.get("Legal/2026"), 1);
});
