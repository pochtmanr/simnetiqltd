import "server-only";
import { createSecretClient } from "@/lib/business-os/db/client";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import type { SupportAlert } from "@/lib/business-os/support/notify";
import type { PrepareTicket } from "@/lib/business-os/support/prompts";
import { parseSupportQueue, parseSupportTicket, SUPPORT_CHANNELS, type SupportCounts, type SupportQueue, type SupportSort, type SupportTicketDetail, type SupportView } from "@/lib/business-os/support/types";

/** The queue of one product or all, as `actorId` may read it. Before the migration runs this reads as an error. */
export async function loadSupportQueue(
  actorId: string,
  project: string | null = null,
  view: SupportView = "needs_reply",
  maxRows = 200,
  options: { search?: string | null; sort?: SupportSort } = {},
): Promise<SupportQueue | { error: string }> {
  const read = await readFinanceRpc("support_queue", { actor_id: actorId, target_slug: project, view, max_rows: maxRows, search: options.search || null, sort: options.sort ?? "recent" });
  if ("error" in read) return { error: "unavailable" };
  return parseSupportQueue(read.data);
}

/** Ticket counts alone, for the side menu, the Dashboard, MCP and Ask. Null when support is not set up yet. */
export async function loadSupportCounts(actorId: string, project: string | null = null): Promise<SupportCounts | null> {
  const queue = await loadSupportQueue(actorId, project, "needs_reply", 0);
  return "error" in queue ? null : queue.counts;
}

export async function loadSupportTicket(actorId: string, id: string): Promise<SupportTicketDetail | { error: string }> {
  const read = await readFinanceRpc("support_ticket", { actor_id: actorId, ticket_id: id });
  if ("error" in read) return { error: (read.error.message ?? "").includes("support_ticket_missing") ? "support_ticket_missing" : "unavailable" };
  return parseSupportTicket(read.data) ?? { error: "unavailable" };
}

/** What a ticket's detail gives the model: the thread without notes and failed sends. */
export function prepareInput(detail: SupportTicketDetail): PrepareTicket {
  const { ticket } = detail;
  return {
    id: ticket.id,
    project: ticket.project,
    number: ticket.number,
    category: ticket.category,
    locale: ticket.locale,
    source: ticket.source,
    channel: ticket.channel,
    facts: ticket.context.extra,
    plan: ticket.context.plan,
    billingProvider: ticket.context.billingProvider,
    appVersion: ticket.context.appVersion,
    device: ticket.context.device,
    messages: detail.messages.flatMap((message) => (message.direction !== "note" && message.delivery !== "failed" ? [{ id: message.id, direction: message.direction, body: message.body }] : [])),
  };
}

async function rpc(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const result = await createSecretClient().schema("business_os").rpc(name, args);
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

const FIXED_CONTEXT = ["page_url", "app_version", "os_version", "device", "plan", "billing_provider"];
const text = (value: unknown) => (typeof value === "string" && value ? value : null);

/** For the tick: tickets whose latest message has no brief and draft yet, and tickets the owners were not told about. */
export async function supportPending(maxPrepare: number): Promise<{ prepare: PrepareTicket[]; notify: SupportAlert[] }> {
  const data = ((await rpc("support_pending", { max_prepare: maxPrepare })) ?? {}) as { prepare?: unknown; notify?: unknown };
  const rows = (value: unknown) => (Array.isArray(value) ? (value as Record<string, unknown>[]) : []);
  return {
    prepare: rows(data.prepare).flatMap((row): PrepareTicket[] => {
      const id = text(row.id);
      const project = text(row.project);
      if (!id || !project) return [];
      const context = (row.context ?? {}) as Record<string, unknown>;
      return [
        {
          id,
          project,
          number: Number(row.number) || 0,
          category: text(row.category) ?? "other",
          locale: text(row.locale),
          source: text(row.source) ?? "web",
          channel: SUPPORT_CHANNELS.find((item) => item === row.channel) ?? "email",
          facts: Object.entries(context).flatMap(([key, value]): [string, string][] => (!FIXED_CONTEXT.includes(key) && typeof value === "string" && value ? [[key, value]] : [])),
          plan: text(context.plan),
          billingProvider: text(context.billing_provider),
          appVersion: text(context.app_version),
          device: text(context.device),
          messages: rows(row.messages).flatMap((message) => {
            const messageId = text(message.id);
            const body = text(message.body);
            return messageId && body && (message.direction === "in" || message.direction === "out") ? [{ id: messageId, direction: message.direction as "in" | "out", body }] : [];
          }),
        },
      ];
    }),
    notify: rows(data.notify).flatMap((row): SupportAlert[] => {
      const id = text(row.id);
      const project = text(row.project);
      return id && project ? [{ id, project, number: Number(row.number) || 0, category: text(row.category) ?? "other", plan: text(row.plan), preview: text(row.preview), followUp: row.followUp === true }] : [];
    }),
  };
}

export async function markSupportNotified(ids: string[]): Promise<void> {
  await rpc("support_mark_notified", { ticket_ids: ids });
}

/** Telegram chats of the owner and admins, as for server incidents. */
export async function supportRecipients(): Promise<string[]> {
  const bot = process.env.BUSINESS_OS_TELEGRAM_BOT_ID?.trim();
  return bot ? ((await rpc("servers_recipients", { bot })) as string[]) : [];
}
