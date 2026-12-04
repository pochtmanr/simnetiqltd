import assert from "node:assert/strict";
import test from "node:test";
import { noteScopes } from "@/components/business-os/admin/brain/notes-overview";
import type { NoteMeta } from "@/lib/business-os/workspace/load";

const NOW = Date.parse("2026-12-04T12:00:00Z");
const note = (id: string, key: string, updatedAt: string): NoteMeta => ({ id, title: key, key, folder: "", tags: [], documentId: null, updatedAt });

test("note scopes: recent is the last 7 days; unlinked has no resolved link in or out", () => {
  const notes = [note("a", "alpha", "2026-12-03T00:00:00Z"), note("b", "beta", "2026-11-01T00:00:00Z"), note("c", "gamma", "2026-12-04T00:00:00Z"), note("d", "delta", "2026-12-01T00:00:00Z")];
  const links = [
    { from: "a", toKey: "beta" }, // a ↔ b linked
    { from: "c", toKey: "missing" }, // points at a note that does not exist: still unlinked
    { from: "d", toKey: "delta" }, // a self-link does not count
  ];
  const scopes = noteScopes(notes, links, NOW);
  assert.deepEqual([...scopes.recent].sort(), ["a", "c", "d"]);
  assert.deepEqual([...scopes.unlinked].sort(), ["c", "d"]);
});
