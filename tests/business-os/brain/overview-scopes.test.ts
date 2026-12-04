import assert from "node:assert/strict";
import test from "node:test";
import { noteScopes } from "@/components/business-os/admin/brain/notes-overview";
import { inScope, isIncomplete } from "@/components/business-os/admin/sections/files-overview";
import { searchTerms } from "@/lib/business-os/ask/context";
import type { DocumentRow, NoteMeta } from "@/lib/business-os/workspace/load";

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

const doc = (patch: Partial<DocumentRow>): DocumentRow => ({
  id: "x", title: "x", folder: "", origin: "central", category: null, vendor: null, tags: [], projectSlug: null, documentOn: null,
  mimeType: null, byteSize: 1, uploadStatus: "stored", summary: null, createdAt: "2026-12-01T00:00:00Z", ...patch,
});

test("file scopes: recent, unfinished uploads (source files never count) and one project or company-wide", () => {
  assert.equal(inScope(doc({}), "recent", NOW), true);
  assert.equal(inScope(doc({ createdAt: "2026-11-20T00:00:00Z" }), "recent", NOW), false);
  assert.equal(isIncomplete(doc({ uploadStatus: "pending" })), true);
  assert.equal(isIncomplete(doc({ uploadStatus: "pending", origin: "source" })), false);
  assert.equal(inScope(doc({ projectSlug: "doppler" }), "project:doppler"), true);
  assert.equal(inScope(doc({ projectSlug: "doppler" }), "project:"), false);
  assert.equal(inScope(doc({}), "project:"), true);
});

test("ask search terms: distinctive words joined with or, short words dropped", () => {
  assert.equal(searchTerms("What did we spend on Azure servers in November?"), "what or did or spend or azure or servers or november");
  assert.equal(searchTerms("Сколько стоят серверы?"), "сколько or стоят or серверы");
  assert.equal(searchTerms("a b ?"), null);
});
