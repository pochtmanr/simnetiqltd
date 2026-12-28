import "server-only";
import type { IdentityProfile } from "@/lib/business-os/auth/authorize";
import type { AskScope, AskSource } from "@/lib/business-os/ask/types";
import { userDb } from "@/lib/business-os/brain/read";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import { loadAccountSources } from "@/lib/business-os/accounts/load";
import { accountsAskText } from "@/lib/business-os/accounts/summary";
import { loadUsageSources } from "@/lib/business-os/usage/load";
import { payingByProject, usageAskText } from "@/lib/business-os/usage/types";
import { loadBriefs } from "@/lib/business-os/briefs/load";
import { briefsAskText } from "@/lib/business-os/briefs/types";
import { loadRequests } from "@/lib/business-os/requests/load";
import { requestsAskText } from "@/lib/business-os/requests/types";
import { londonDate } from "@/lib/business-os/finance/london";
import { loadRc } from "@/lib/business-os/rc/load";
import { rcAskText } from "@/lib/business-os/rc/report";
import { loadServers } from "@/lib/business-os/servers/load";
import { loadWeb } from "@/lib/business-os/web/load";
import { loadSupportCounts } from "@/lib/business-os/support/load";
import { supportAskText } from "@/lib/business-os/support/types";
import { webAskText } from "@/lib/business-os/web/summary";
import { headlineMetrics, primaryReport } from "@/lib/business-os/workspace/derive";
import { parseWorkspaceQuery, type WorkspaceQuery } from "@/lib/business-os/workspace/filters";
import { periodLabel } from "@/lib/business-os/workspace/format";
import { loadWorkspace } from "@/lib/business-os/workspace/load";

/** Text handed to Claude, and the sources it came from. */
export type AskContext = { blocks: string[]; sources: AskSource[] };

const NOTE_CHARS = 6000;
const FILE_CHARS = 1500;
const HITS = 6;

/**
 * The question's distinctive words joined with "or", for Postgres websearch_to_tsquery.
 * A whole sentence would be read as "every word must appear" and match almost nothing.
 */
export function searchTerms(question: string): string | null {
  const words = [...new Set(question.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}_-]{2,}/gu) ?? [])].slice(0, 10);
  return words.length ? words.join(" or ") : null;
}

async function hits(rpc: "search_notes" | "search_documents", actorId: string, terms: string): Promise<string[]> {
  const result = await readFinanceRpc(rpc, { actor_id: actorId, search_text: terms.slice(0, 200), max_rows: HITS });
  if ("error" in result || !Array.isArray(result.data)) return [];
  return (result.data as { id: string }[]).map((row) => row.id);
}

async function notes(actorId: string, terms: string, context: AskContext) {
  const ids = await hits("search_notes", actorId, terms);
  const db = await userDb();
  if (!ids.length || !db) return;
  const { data } = await db.from("notes").select("id, title, folder, body_md").in("id", ids);
  for (const id of ids) {
    const row = (data ?? []).find((item) => item.id === id);
    if (!row) continue;
    context.sources.push({ kind: "note", title: row.title as string, ref: id });
    context.blocks.push(`<note title="${row.title}" folder="${row.folder || "/"}">\n${String(row.body_md).slice(0, NOTE_CHARS)}\n</note>`);
  }
}

async function files(actorId: string, terms: string, context: AskContext) {
  const ids = await hits("search_documents", actorId, terms);
  const db = await userDb();
  if (!ids.length || !db) return;
  const { data } = await db.from("documents").select("id, title, folder, summary, vendor, document_on").in("id", ids);
  for (const id of ids) {
    const row = (data ?? []).find((item) => item.id === id);
    if (!row) continue;
    context.sources.push({ kind: "file", title: row.title as string, ref: id });
    const facts = [row.vendor ? `vendor: ${row.vendor}` : null, row.document_on ? `dated: ${row.document_on}` : null].filter(Boolean).join(", ");
    context.blocks.push(`<file title="${row.title}" folder="${row.folder || "/"}"${facts ? ` ${facts}` : ""}>\n${String(row.summary ?? "(no summary)").slice(0, FILE_CHARS)}\n</file>`);
  }
}

async function servers(context: AskContext) {
  const data = await loadServers();
  if ("error" in data) return;
  const open = data.incidents.filter((incident) => !incident.resolvedAt);
  const lines = data.servers.map(
    (server) => `- ${server.name} [${server.tags.join(", ") || "untagged"}] ${server.status}${server.cpu !== null ? `, CPU ${server.cpu}%` : ""}${server.memFree !== null ? `, free memory ${server.memFree}%` : ""}`,
  );
  const watch = data.watch;
  const money = watch?.currency
    ? `Cloud spend this month so far: ${watch.monthToDate ?? "unknown"} ${watch.currency}; expected for the month: ${watch.forecast ?? "unknown"}; last month: ${watch.lastMonth ?? "unknown"}.`
    : "";
  context.sources.push({ kind: "servers", title: "Servers" });
  context.blocks.push(`<servers open_incidents="${open.length}">\n${lines.join("\n")}\n${money}\n</servers>`);
}

async function figures(profile: IdentityProfile, context: AskContext) {
  const query: WorkspaceQuery = parseWorkspaceQuery({}, "admin");
  const data = await loadWorkspace(profile, query);
  const { metrics, limit } = headlineMetrics(primaryReport(data).report?.buckets[0]);
  if (!metrics) return;
  const lines = Object.entries(metrics)
    .filter(([, metric]) => metric?.amount !== null && metric?.amount !== undefined)
    .map(([name, metric]) => `- ${name}: ${metric!.amount} ${metric!.currency ?? ""} (${metric!.quality})`);
  const period = periodLabel(query);
  context.sources.push({ kind: "figures", title: period });
  context.blocks.push(`<figures period="${period}"${limit ? ` note="${limit}"` : ""}>\n${lines.join("\n")}\n</figures>`);
}

/** App revenue from RevenueCat: per app the valuation figures and the last 12 months. Part of the money scope. */
async function apps(context: AskContext) {
  const today = londonDate(new Date());
  const rc = await loadRc({ from: `${today.slice(0, 7)}-01`, to: today }, today, { days: false });
  if ("error" in rc) return;
  const text = rcAskText(rc, today);
  if (!text) return;
  context.sources.push({ kind: "apps", title: "RevenueCat" });
  context.blocks.push(`<app_revenue source="RevenueCat">\n${text}\n</app_revenue>`);
}

/** Website traffic pulled from Google Analytics and Search Console, per site. */
async function traffic(context: AskContext) {
  const web = await loadWeb();
  if ("error" in web) return;
  const text = webAskText(web.sites, web.rows);
  if (!text) return;
  context.sources.push({ kind: "traffic", title: "Google Analytics, Search Console" });
  context.blocks.push(`<web_traffic source="Google Analytics, Search Console">\n${text}\n</web_traffic>`);
}

/** Registered accounts per product: totals, sign-ups, plans, plus usage and AI cost. No names or emails. */
async function accounts(context: AskContext) {
  const [sources, usage] = await Promise.all([loadAccountSources(), loadUsageSources()]);
  const accountList = "error" in sources ? null : sources;
  const text = [
    accountList ? accountsAskText(accountList) : "",
    "error" in usage ? "" : usageAskText(usage, new Date().toISOString().slice(0, 10), payingByProject(accountList)),
  ]
    .filter(Boolean)
    .join("\n");
  if (!text) return;
  context.sources.push({ kind: "accounts", title: "Product accounts and usage" });
  context.blocks.push(`<product_accounts source="Each product's user database">\n${text}\n</product_accounts>`);
}

/**
 * Each product's priorities brief and its most pressing open tasks. Read for every question,
 * whatever the scopes, so answers about plans and priorities never depend on matching words.
 */
async function priorities(actorId: string, context: AskContext) {
  const [briefs, requests, support] = await Promise.all([loadBriefs(actorId, null, 8), loadRequests(actorId, null, 5, 0), loadSupportCounts(actorId)]);
  if ("error" in briefs || !briefs.length) return;
  // What readers ask for (content gaps, unread inbox), a few lines per product.
  const asked = "error" in requests || !requests.length ? "" : `\n\n${requestsAskText(requests)}`;
  // Support tickets waiting for a reply, one line per product.
  const waiting = support && supportAskText(support) ? `\n\n${supportAskText(support)}` : "";
  context.sources.push({ kind: "priorities", title: "Product priorities" });
  context.blocks.push(`<product_priorities source="Each product's priorities brief and open tasks in Business OS">\n${briefsAskText(briefs)}${asked}${waiting}\n</product_priorities>`);
}

/** Reads what the chosen scopes allow, matched to the question where there is something to search. */
export async function gatherContext(profile: IdentityProfile, question: string, scopes: AskScope[]): Promise<AskContext> {
  const context: AskContext = { blocks: [], sources: [] };
  const terms = searchTerms(question);
  // Each part fills its own copy so the order of blocks and sources stays fixed whatever finishes first.
  const parts: [AskScope | "priorities", (into: AskContext) => Promise<void>][] = [
    ["priorities", (into) => priorities(profile.userId, into)],
    ["notes", (into) => (terms ? notes(profile.userId, terms, into) : Promise.resolve())],
    ["files", (into) => (terms ? files(profile.userId, terms, into) : Promise.resolve())],
    ["money", (into) => figures(profile, into)],
    ["money", (into) => apps(into)],
    ["servers", (into) => servers(into)],
    ["traffic", (into) => traffic(into)],
    ["accounts", (into) => accounts(into)],
  ];
  const filled = await Promise.all(
    parts
      .filter(([scope]) => scope === "priorities" || scopes.includes(scope))
      .map(async ([scope, fill]) => {
        const into: AskContext = { blocks: [], sources: [] };
        // One unreadable source should not stop the answer; Claude is told only what was read.
        await fill(into).catch((error: unknown) => console.warn(`[ask] could not read ${scope}`, error));
        return into;
      }),
  );
  for (const part of filled) {
    context.blocks.push(...part.blocks);
    context.sources.push(...part.sources);
  }
  return context;
}
