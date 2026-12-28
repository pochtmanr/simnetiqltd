// Loads a folder of Markdown notes into Business OS Notes, as Notes › Import vault does.
//
//   node scripts/business-os/import-notes.mjs [folder]            lists what would be sent
//   node scripts/business-os/import-notes.mjs [folder] --write    writes to the database
//
// The folder defaults to content/business-os/vault/physics. A file's folder
// inside it becomes the note's folder (Support/Physics/Saved replies/x.md →
// folder "Support/Physics/Saved replies", title "x"). Notes are upserted by
// title through the `import_notes` RPC: a note with the same title is overwritten.
//
// --write changes the production database: run it only on the owner's word.
// Needs BUSINESS_OS_SUPABASE_URL, BUSINESS_OS_SUPABASE_SECRET_KEY and
// BUSINESS_OS_OWNER_USER_ID (an owner or admin member; the audit names them).
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const args = process.argv.slice(2);
const write = args.includes("--write");
const root = path.resolve(args.find((arg) => !arg.startsWith("--")) ?? "content/business-os/vault/physics");

const TITLE_FORBIDDEN = /[\[\]|#^\\/:]/;
const FOLDER_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,59}$/;
const TAG = /^[a-z0-9][a-z0-9/_-]{0,63}$/;

async function markdownFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await markdownFiles(full)));
    else if (/\.md$/i.test(entry.name)) out.push(full);
  }
  return out.sort();
}

/** Distinct `[[targets]]`, without alias or heading. Mirrors lib/business-os/brain/wikilinks.ts for notes without code blocks. */
function links(body) {
  const seen = new Map();
  for (const match of body.matchAll(/\[\[([^\]\n]+)\]\]/g)) {
    const target = match[1].split("|")[0].split("#")[0].trim().replace(/\.md$/i, "");
    if (!target || target.length > 200) continue;
    const key = target.replace(/\s+/g, " ").toLowerCase();
    if (!seen.has(key)) seen.set(key, target);
  }
  return [...seen.values()];
}

/** Distinct inline `#tags`. */
function tags(body) {
  const found = new Set();
  for (const match of body.replace(/\[\[[^\]\n]+\]\]/g, " ").matchAll(/(^|[\s(])#([\p{L}\p{N}_/-]+)/gu)) {
    const tag = match[2].toLowerCase();
    if (!/^\d+$/.test(tag) && TAG.test(tag)) found.add(tag);
    if (found.size === 32) break;
  }
  return [...found];
}

const notes = [];
const problems = [];
const titles = new Set();
for (const file of await markdownFiles(root)) {
  const relative = path.relative(root, file).split(path.sep);
  const title = relative.pop().replace(/\.md$/i, "").trim().replace(/\s+/g, " ");
  const folder = relative.join("/");
  const body = await readFile(file, "utf8");
  const label = path.relative(root, file);
  if (!title || title.length > 200 || TITLE_FORBIDDEN.test(title)) problems.push(`${label}: the file name cannot be a note title`);
  else if (relative.length > 6 || folder.length > 200 || relative.some((part) => !FOLDER_SEGMENT.test(part) || part.includes("..") || part.endsWith(" ")))
    problems.push(`${label}: the folder is not a valid notes folder`);
  else if (body.length > 200_000) problems.push(`${label}: the note is too large`);
  else if (titles.has(title.toLowerCase())) problems.push(`${label}: a second note with the title "${title}"`);
  else {
    titles.add(title.toLowerCase());
    notes.push({ title, folder, body_md: body, tags: tags(body), links: links(body) });
  }
}

const dangling = notes.flatMap((note) => note.links.filter((link) => !titles.has(link.toLowerCase())).map((link) => `${note.title} → [[${link}]]`));

console.log(`${notes.length} notes in ${root}`);
for (const note of notes) console.log(`  ${note.folder || "(root)"} / ${note.title}`);
if (dangling.length) console.log(`Links to notes that are not in this folder (fine if they exist already):\n  ${dangling.join("\n  ")}`);
if (problems.length) {
  console.error(`Left out:\n  ${problems.join("\n  ")}`);
  process.exitCode = 1;
}

if (!write) {
  console.log("Nothing was written. Add --write to import.");
} else if (problems.length) {
  console.error("Fix the files above first; nothing was written.");
} else {
  const url = process.env.BUSINESS_OS_SUPABASE_URL?.trim();
  const secretKey = process.env.BUSINESS_OS_SUPABASE_SECRET_KEY?.trim();
  const actor = process.env.BUSINESS_OS_OWNER_USER_ID?.trim();
  if (!url || !secretKey || !actor) {
    console.error("Set BUSINESS_OS_SUPABASE_URL, BUSINESS_OS_SUPABASE_SECRET_KEY and BUSINESS_OS_OWNER_USER_ID.");
    process.exit(1);
  }
  const admin = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  let created = 0;
  let updated = 0;
  for (let start = 0; start < notes.length; start += 200) {
    const result = await admin.schema("business_os").rpc("import_notes", { actor_id: actor, notes: notes.slice(start, start + 200) });
    if (result.error) {
      console.error(`Import failed after ${created} created and ${updated} updated: ${result.error.message}`);
      process.exit(1);
    }
    created += Number(result.data?.created ?? 0);
    updated += Number(result.data?.updated ?? 0);
  }
  console.log(`Imported: ${created} created, ${updated} updated.`);
}
