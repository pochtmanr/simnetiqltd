import { randomUUID } from "node:crypto";
import { supportEndpoint, supportProduct } from "@/lib/business-os/support/products";
import { parseSupportCustomer, type SupportCustomer } from "@/lib/business-os/support/types";

/**
 * What Business OS asks a product for beyond its ticket feed: delivering a reply on the
 * product's own channel (its Telegram bot), and what the product knows about a sender.
 * Both use the product's support token.
 */

type Options = { env?: Record<string, string | undefined>; fetcher?: typeof fetch; id?: string };

function target(project: string, part: "reply" | "customer", env: Record<string, string | undefined>): { url: string; token: string } | null {
  const product = supportProduct(project);
  const token = product ? env[product.tokenEnv]?.trim() : null;
  const url = supportEndpoint(project, part);
  return token && url ? { url, token } : null;
}

/**
 * Hands a reply to the product to deliver through its bot. `sent` only when the product says so;
 * the id is returned either way so the attempt can be recorded. The same id is never sent twice
 * by the product, so a repeat after a lost answer is safe.
 */
export async function sendProductReply(input: { project: string; ticketId: string; body: string }, options: Options = {}): Promise<{ delivery: "sent" | "failed"; messageId: string | null }> {
  const to = target(input.project, "reply", options.env ?? process.env);
  if (!to || !supportProduct(input.project)?.telegram) return { delivery: "failed", messageId: null };
  const messageId = options.id ?? randomUUID();
  try {
    const response = await (options.fetcher ?? fetch)(to.url, {
      method: "POST",
      headers: { authorization: `Bearer ${to.token}`, "content-type": "application/json" },
      body: JSON.stringify({ ticket_id: input.ticketId, message_id: messageId, body: input.body }),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const answer = (await response.json().catch(() => null)) as { delivery?: unknown } | null;
    return { delivery: response.ok && answer?.delivery === "sent" ? "sent" : "failed", messageId: `telegram:${messageId}` };
  } catch (error) {
    console.error("[support] reply was not handed to the product", error instanceof Error ? error.message : error);
    return { delivery: "failed", messageId: `telegram:${messageId}` };
  }
}

/** The product's own view of whoever sent a ticket. Null when the product has none, is not set up, or did not answer. */
export async function loadSupportCustomer(project: string, ticketId: string, options: Options = {}): Promise<SupportCustomer | null> {
  const to = target(project, "customer", options.env ?? process.env);
  if (!to || !supportProduct(project)?.customerPanel) return null;
  try {
    const response = await (options.fetcher ?? fetch)(`${to.url}?${new URLSearchParams({ ticket_id: ticketId })}`, {
      headers: { authorization: `Bearer ${to.token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    const body = (await response.json().catch(() => null)) as { project?: unknown } | null;
    if (!body || (body.project !== undefined && body.project !== project)) return null;
    return parseSupportCustomer(body);
  } catch {
    return null;
  }
}
