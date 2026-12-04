import "server-only";
import { readFinanceRpc } from "@/lib/business-os/finance/rpc";
import type { AskMessage, AskScope, AskSource, AskThread, AskThreadMeta, AskUsage } from "@/lib/business-os/ask/types";

type Result<T> = { data: T } | { error: string };

/** The database's error codes for Ask, so routes can answer with the right status. */
function code(error: { message?: string }): string {
  const message = error.message ?? "";
  for (const known of ["thread_missing", "question_invalid", "title_invalid", "scope_invalid", "role_invalid"]) {
    if (message.includes(known)) return known;
  }
  return message.includes("membership") ? "forbidden" : "unavailable";
}

async function call<T>(name: string, args: Record<string, unknown>): Promise<Result<T>> {
  const result = await readFinanceRpc(name, args);
  return "error" in result ? { error: code(result.error) } : { data: result.data as T };
}

export const listThreads = (actorId: string) => call<AskThreadMeta[]>("ask_list_threads", { actor_id: actorId });

export const getThread = (actorId: string, threadId: string) => call<AskThread>("ask_get_thread", { actor_id: actorId, p_thread_id: threadId });

export const renameThread = (actorId: string, threadId: string, title: string) => call<null>("ask_rename_thread", { actor_id: actorId, p_thread_id: threadId, p_title: title });

export const deleteThread = (actorId: string, threadId: string) => call<null>("ask_delete_thread", { actor_id: actorId, p_thread_id: threadId });

export function addMessage(
  actorId: string,
  message: { threadId: string | null; role: AskMessage["role"]; body: string; status?: AskMessage["status"]; scopes?: AskScope[]; sources?: AskSource[]; usage?: AskUsage | null; model?: string | null },
) {
  return call<{ threadId: string; messageId: string }>("ask_add_message", {
    actor_id: actorId,
    payload: {
      thread_id: message.threadId,
      role: message.role,
      body: message.body,
      status: message.status ?? "ok",
      scopes: message.scopes ?? [],
      sources: message.sources ?? [],
      usage: message.usage ?? null,
      model: message.model ?? null,
    },
  });
}
