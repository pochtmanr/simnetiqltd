#!/usr/bin/env node
/**
 * Stdio MCP server for Business OS: files, company profile and checklist, tasks and calendar, website traffic, product accounts.
 * Calls https://<host>/api/business-os/mcp with BUSINESS_OS_MCP_TOKEN (the read or the write token).
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

const BASE = (process.env.BUSINESS_OS_MCP_BASE_URL ?? "https://simnetiq.com").replace(/\/$/, "");
const TOKEN = process.env.BUSINESS_OS_MCP_TOKEN?.trim() ?? "";

type RpcOk = { result: unknown };
type RpcErr = { error: string };

async function rpc(tool: string, args: Record<string, unknown> = {}): Promise<unknown> {
  if (!TOKEN) throw new Error("BUSINESS_OS_MCP_TOKEN is not set");
  const response = await fetch(`${BASE}/api/business-os/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${TOKEN}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ tool, arguments: args }),
  });
  const payload = (await response.json().catch(() => ({}))) as RpcOk & RpcErr;
  if (!response.ok) throw new Error(payload.error || `http_${response.status}`);
  return payload.result;
}

function textResult(value: unknown) {
  return { content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] };
}

async function sha256File(filePath: string): Promise<{ bytes: Buffer; sha256: string; size: number; fileName: string }> {
  const bytes = await readFile(filePath);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { bytes, sha256, size: bytes.byteLength, fileName: path.basename(filePath) };
}

const TOOLS = [
  {
    name: "company_profile_get",
    description: "Company details: the saved profile (number, VAT number, year end, director, UTR) and copy fields for forms.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "documents_list",
    description: "List documents in a folder (empty string = all / root listing of metadata).",
    inputSchema: {
      type: "object",
      properties: {
        folder: { type: "string", description: "Folder path such as Finance/2026. Empty for unfiltered newest." },
        tags: { type: "array", items: { type: "string" }, description: "Only files carrying any of these tags." },
        limit: { type: "number" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "documents_search",
    description: "Full-text search over document titles, folders, vendors and extracted text.",
    inputSchema: {
      type: "object",
      properties: { q: { type: "string" } },
      required: ["q"],
      additionalProperties: false,
    },
  },
  {
    name: "documents_get",
    description: "Get one document by id, including extracted text when present.",
    inputSchema: {
      type: "object",
      properties: { documentId: { type: "string" } },
      required: ["documentId"],
      additionalProperties: false,
    },
  },
  {
    name: "documents_usage",
    description: "Return used bytes, quota (10 GiB), remaining bytes and stored file count.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "documents_upload",
    description: "Upload a local file into Business OS Files. Reads path from disk, registers, PUTs to storage, completes.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Absolute or relative path on the machine running this MCP server." },
        folder: { type: "string" },
        title: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        vendor: { type: "string" },
        category: { type: "string" },
        project: { type: "string" },
        documentOn: { type: "string", description: "The date on the document, YYYY-MM-DD." },
      },
      required: ["path"],
      additionalProperties: false,
    },
  },
  {
    name: "documents_update",
    description: "Update document metadata (title, folder, tags, vendor, category, project, documentOn).",
    inputSchema: {
      type: "object",
      properties: {
        documentId: { type: "string" },
        title: { type: "string" },
        folder: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
        vendor: { type: "string" },
        category: { type: "string" },
        project: { type: "string" },
        documentOn: { type: "string" },
      },
      required: ["documentId"],
      additionalProperties: false,
    },
  },
  {
    name: "documents_delete",
    description: "Delete a document that is not linked to another record.",
    inputSchema: {
      type: "object",
      properties: { documentId: { type: "string" } },
      required: ["documentId"],
      additionalProperties: false,
    },
  },
  {
    name: "documents_file_url",
    description: "Mint a short-lived signed URL to download or preview a stored file.",
    inputSchema: {
      type: "object",
      properties: {
        documentId: { type: "string" },
        preview: { type: "boolean" },
      },
      required: ["documentId"],
      additionalProperties: false,
    },
  },
  {
    name: "company_profile_update",
    description: "Change saved company details. Only the fields sent are changed; an empty string clears one.",
    inputSchema: {
      type: "object",
      properties: {
        legalName: { type: "string" },
        companyNumber: { type: "string" },
        address: { type: "string" },
        directorName: { type: "string" },
        incorporatedOn: { type: "string", description: "YYYY-MM-DD" },
        yearEndMonth: { type: "number", description: "1-12; send with yearEndDay" },
        yearEndDay: { type: "number" },
        vatNumber: { type: "string" },
        vatStagger: { type: "number", description: "1 = quarters ending Mar/Jun/Sep/Dec, 2 = Apr/Jul/Oct/Jan, 3 = May/Aug/Nov/Feb" },
        utr: { type: "string", description: "Corporation Tax Unique Taxpayer Reference" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "checklist_get",
    description:
      "The UK Ltd document checklist: which required documents are on file or missing, and the next statutory deadlines. To mark a document as on file, upload it (or update an existing file) with the row's tag.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "tasks_list",
    description: "Next steps for the team and the agent, open ones first by due date then priority.",
    inputSchema: {
      type: "object",
      properties: {
        includeClosed: { type: "boolean" },
        assignee: { type: "string", enum: ["owner", "agent"], description: "agent: only the agent's tasks; owner: only people's tasks" },
        project: { type: "string", description: "Only this project's tasks (slug)" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "tasks_save",
    description:
      "Create a task, or change the one named by id (only the fields sent are changed). Set status to done to complete it. Completing a repeating task creates the next one and returns it as `next`.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Omit to create." },
        title: { type: "string" },
        notes: { type: "string" },
        dueOn: { type: "string", description: "YYYY-MM-DD, or empty to clear" },
        status: { type: "string", enum: ["open", "doing", "done", "cancelled"] },
        assignee: { type: "string", enum: ["owner", "agent"], description: "agent, or owner meaning the company owner. Use assigneeEmail for another person." },
        assigneeEmail: { type: "string", description: "Give the task to this team member (their sign-in email)" },
        project: { type: "string", description: "Project slug, or empty for the whole company" },
        priority: { type: "string", enum: ["none", "low", "high", "urgent"] },
        checklist: {
          type: "array",
          description: "The whole checklist (replaces it). Up to 50 items.",
          items: {
            type: "object",
            properties: { id: { type: "string", description: "a-z0-9, up to 16; omit for new items" }, text: { type: "string" }, done: { type: "boolean" } },
            required: ["text"],
            additionalProperties: false,
          },
        },
        recurrence: {
          type: ["object", "null"],
          description: "Repeat rule (needs dueOn), or null to stop repeating.",
          properties: { freq: { type: "string", enum: ["daily", "weekly", "monthly", "yearly"] }, interval: { type: "integer", minimum: 1, maximum: 99 } },
          required: ["freq"],
          additionalProperties: false,
        },
        noteId: { type: "string", description: "Link a note (id), or empty to unlink" },
        documentId: { type: "string", description: "Link a file (document id), or empty to unlink" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "tasks_delete",
    description: "Delete a task. Prefer status cancelled when the history matters.",
    inputSchema: { type: "object", properties: { taskId: { type: "string" } }, required: ["taskId"], additionalProperties: false },
  },
  {
    name: "calendar_list",
    description: "Calendar events between two dates (default: today and the next 90 days). Recurring events are returned with their rule.",
    inputSchema: {
      type: "object",
      properties: { from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" } },
      additionalProperties: false,
    },
  },
  {
    name: "calendar_save",
    description:
      "Create a calendar event, or replace the one named by id (send every field again when updating). Use category release for development milestones and advertising for marketing campaigns.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Omit to create." },
        title: { type: "string" },
        category: { type: "string", enum: ["advertising", "bill", "deadline", "meeting", "release"] },
        startsOn: { type: "string", description: "YYYY-MM-DD" },
        endsOn: { type: "string", description: "YYYY-MM-DD; same as startsOn for one day" },
        startTime: { type: "string", description: "HH:MM" },
        endTime: { type: "string", description: "HH:MM" },
        notes: { type: "string" },
        projectSlug: { type: "string" },
        amount: { type: "string", description: "Decimal string, with currency" },
        currency: { type: "string" },
        status: { type: "string", enum: ["planned", "done", "cancelled"] },
      },
      required: ["title", "category", "startsOn", "endsOn"],
      additionalProperties: true,
    },
  },
  {
    name: "calendar_delete",
    description: "Delete a calendar event made on the calendar.",
    inputSchema: { type: "object", properties: { eventId: { type: "string" } }, required: ["eventId"], additionalProperties: false },
  },
  {
    name: "apps_overview",
    description:
      "App revenue from RevenueCat (Doppler VPN subscriptions, SMS Code one-time coin purchases): per app its kind, first sale, freshness and the figures a valuation starts from: last 12 finished months (revenue, proceeds after store fees, refunds, transactions, new customers) with growth on the 12 before, annual run-rate (last 3 months x 4), all-time totals, average monthly growth, MRR and ARR. Store estimates, not the books.",
    inputSchema: {
      type: "object",
      properties: { app: { type: "string", enum: ["doppler", "smscode"], description: "One app; omit for every app" } },
      additionalProperties: false,
    },
  },
  {
    name: "apps_metrics",
    description:
      "RevenueCat figures for a date window, per app and in total, with the window just before for comparison: revenue, proceeds, net of taxes, refunds and refund rate, transactions, average transaction, store fee, new customers, 7-day conversion to paying, 30-day ARPU and ARPPU, and for subscription apps MRR, ARR, active subscriptions, trials, churn, trial conversion and MRR movement. Rates are fractions (0.12 = 12%). Default window: the last finished month.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "YYYY-MM-DD, inclusive" },
        to: { type: "string", description: "YYYY-MM-DD, inclusive" },
        app: { type: "string", enum: ["doppler", "smscode"] },
      },
      additionalProperties: false,
    },
  },
  {
    name: "apps_breakdown",
    description:
      "RevenueCat figures for a date window split by product (with names and average price), country (top 25 per app, the rest as Other) or store (App Store, Google Play, with proceeds), biggest revenue first, with each row's share of revenue. Default window: the last finished month.",
    inputSchema: {
      type: "object",
      properties: {
        dim: { type: "string", enum: ["product", "country", "store"] },
        from: { type: "string", description: "YYYY-MM-DD, inclusive" },
        to: { type: "string", description: "YYYY-MM-DD, inclusive" },
        app: { type: "string", enum: ["doppler", "smscode"] },
      },
      required: ["dim"],
      additionalProperties: false,
    },
  },
  {
    name: "apps_monthly",
    description:
      "RevenueCat month-by-month history since each app's first sale, per app and in total: revenue, proceeds, refunds, transactions, new customers, paying customers, MRR and active subscriptions at month end, trials started, subscriptions ended. The current month is still running.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "YYYY-MM, inclusive" },
        to: { type: "string", description: "YYYY-MM, inclusive" },
        app: { type: "string", enum: ["doppler", "smscode"] },
      },
      additionalProperties: false,
    },
  },
  {
    name: "web_overview",
    description:
      "Website traffic pulled from Google Analytics 4 and Search Console, per site (doppler = dopplervpn.org, smscode = simnetiq.xyz, visapassage, physics, simnetiq = simnetiq.com company site): GA4 active users per 7/30/90-day window and last-28-day sessions, page views and new users; Search Console last-28-day clicks, impressions and CTR; freshness and the last pull error. Users are distinct per window and site: never add them up.",
    inputSchema: {
      type: "object",
      properties: { site: { type: "string", enum: ["doppler", "smscode", "visapassage", "physics", "simnetiq"], description: "One site; omit for every site" } },
      additionalProperties: false,
    },
  },
  {
    name: "web_breakdown",
    description:
      "Top rows of one website breakdown per site, largest first: page (GA4 page views by path), country (GA4 active users), channel (GA4 sessions by default channel group), query (Search Console queries), search_page (Search Console pages) or device (Search Console devices). Search Console rows carry clicks, impressions, CTR and position.",
    inputSchema: {
      type: "object",
      properties: {
        dim: { type: "string", enum: ["page", "country", "channel", "query", "search_page", "device"] },
        site: { type: "string", enum: ["doppler", "smscode", "visapassage", "physics", "simnetiq"] },
      },
      required: ["dim"],
      additionalProperties: false,
    },
  },
  {
    name: "products_overview",
    description:
      "Start here for any question about a product (doppler, smscode, physics, visapassage). Per product: the owner's priorities brief and most pressing open tasks (start from these when advising what to do next), what it is, its websites, where it is hosted and administered, Google Analytics and Search Console traffic, RevenueCat app revenue, registered accounts, usage (AI tutor messages and AI cost, cost per paying account, practice attempts, saves, top topics; 30 days against the 30 before), requests (open content gaps by type, the top few by reader demand, unread inbox messages), and a not_connected list naming every data source that is not set up yet.",
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "One product slug; omit for every product" } },
      additionalProperties: false,
    },
  },
  {
    name: "accounts_overview",
    description:
      "Registered accounts per product, from the product's own user database (physics so far): total registered, new in 7 and 30 days, signed in within 7 and 30 days, paying, split by sign-in provider and by plan, sign-ups per day for 90 days, whether registration is open and by which methods, and when the figures were last pulled.",
    inputSchema: {
      type: "object",
      properties: { project: { type: "string", description: "One product slug; omit for every product" } },
      additionalProperties: false,
    },
  },
  {
    name: "accounts_list",
    description:
      "The accounts of one product, newest first: email, sign-in provider, plan, status, billing provider, created and last sign-in times. Personal data: use it to answer the owner's question, do not copy it elsewhere.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Product slug, e.g. physics" },
        search: { type: "string", description: "Keep accounts whose email, sign-in provider, plan or status contains this text" },
        limit: { type: "number", description: "1 to 1000, default 100" },
      },
      required: ["project"],
      additionalProperties: false,
    },
  },
] as const;

async function uploadFromPath(args: Record<string, unknown>) {
  const filePath = typeof args.path === "string" ? args.path : "";
  if (!filePath) throw new Error("path_required");
  const { bytes, sha256, size, fileName } = await sha256File(filePath);
  const registered = (await rpc("documents_register_upload", {
    fileName,
    size,
    sha256,
    folder: typeof args.folder === "string" ? args.folder : "",
    title: args.title,
    tags: args.tags,
    vendor: args.vendor,
    category: args.category,
    project: args.project,
    documentOn: args.documentOn,
  })) as { documentId: string; uploadUrl: string; mime: string; apikey?: string };

  const put = await fetch(registered.uploadUrl, {
    method: "PUT",
    headers: {
      "content-type": registered.mime,
      ...(registered.apikey ? { apikey: registered.apikey } : {}),
    },
    body: new Uint8Array(bytes),
  });
  if (!put.ok) {
    await rpc("documents_delete", { documentId: registered.documentId }).catch(() => null);
    throw new Error(`upload_put_failed_${put.status}`);
  }

  const completed = await rpc("documents_complete_upload", {
    documentId: registered.documentId,
    fileName,
    sha256,
  });
  return { documentId: registered.documentId, completed };
}

const server = new Server({ name: "business-os", version: "0.2.0" }, { capabilities: { tools: {} } });

const TOOL_NAMES = new Set<string>(TOOLS.map((tool) => tool.name));

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [...TOOLS] }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const name = request.params.name;
  const args = (request.params.arguments ?? {}) as Record<string, unknown>;
  try {
    if (name === "documents_upload") return textResult(await uploadFromPath(args));
    if (!TOOL_NAMES.has(name)) throw new Error(`unknown_tool:${name}`);
    return textResult(await rpc(name, args));
  } catch (error) {
    const message = error instanceof Error ? error.message : "tool_failed";
    return { content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }], isError: true };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
