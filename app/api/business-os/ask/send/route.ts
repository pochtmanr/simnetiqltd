import { NextRequest, NextResponse } from "next/server";
import { gateWrite, jsonError } from "@/lib/business-os/auth/http";
import { streamAnswer } from "@/lib/business-os/ask/claude";
import { gatherContext } from "@/lib/business-os/ask/context";
import { askError } from "@/lib/business-os/ask/http";
import { addMessage, getThread } from "@/lib/business-os/ask/store";
import { isAskScope, type AskEvent, type AskMessage, type AskScope, type AskSource, type AskUsage } from "@/lib/business-os/ask/types";
import { readAnthropicKey } from "@/lib/business-os/env";
import { isUuid } from "@/lib/business-os/finance/body";
import { beginOperationsRead } from "@/lib/business-os/operations/route-guard";

/**
 * Saves a question and answers it as newline-delimited JSON events (start, delta…, done).
 * Without ANTHROPIC_API_KEY the question is still saved and the answer is marked not_configured.
 */
export async function POST(request: NextRequest) {
  const blocked = gateWrite(request, "ask");
  if (blocked) return blocked;
  const guard = await beginOperationsRead();
  if (guard instanceof NextResponse) return guard;
  const profile = guard;

  const body = (await request.json().catch(() => null)) as { threadId?: unknown; question?: unknown; scopes?: unknown } | null;
  const question = typeof body?.question === "string" ? body.question.trim() : "";
  const scopes: AskScope[] = Array.isArray(body?.scopes) ? [...new Set(body.scopes.filter(isAskScope))] : [];
  const threadId = body?.threadId === undefined || body?.threadId === null ? null : body.threadId;
  if (!question || question.length > 8000 || (threadId !== null && !isUuid(threadId))) return jsonError("invalid_body", 400);

  let earlier: AskMessage[] = [];
  let title = question.replace(/\s+/g, " ").slice(0, 120);
  if (threadId) {
    const thread = await getThread(profile.userId, threadId);
    if ("error" in thread) return askError(thread.error);
    earlier = thread.data.messages;
    title = thread.data.title;
  }
  const asked = await addMessage(profile.userId, { threadId, role: "user", body: question, scopes });
  if ("error" in asked) return askError(asked.error);
  const thread = asked.data.threadId;
  const apiKey = readAnthropicKey();
  const encoder = new TextEncoder();

  async function save(answer: { body: string; status: AskMessage["status"]; sources: AskSource[]; usage: AskUsage | null; model: string | null }): Promise<AskMessage> {
    const saved = await addMessage(profile.userId, { threadId: thread, role: "assistant", scopes, ...answer });
    return {
      id: "error" in saved ? crypto.randomUUID() : saved.data.messageId,
      role: "assistant",
      body: answer.body,
      status: answer.status,
      scopes,
      sources: answer.sources,
      usage: answer.usage,
      model: answer.model,
      createdAt: new Date().toISOString(),
    };
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AskEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // The browser went away; the answer is still saved below.
        }
      };
      try {
        if (!apiKey) {
          send({ type: "start", threadId: thread, title, sources: [] });
          send({ type: "done", message: await save({ body: "", status: "not_configured", sources: [], usage: null, model: null }) });
          return;
        }
        const context = await gatherContext(profile, question, scopes);
        send({ type: "start", threadId: thread, title, sources: context.sources });
        try {
          const answer = await streamAnswer({ apiKey, earlier, question, context, signal: request.signal, onText: (text) => send({ type: "delta", text }) });
          send({ type: "done", message: await save({ body: answer.text, status: answer.status, sources: context.sources, usage: answer.usage, model: answer.model }) });
        } catch (error) {
          console.error("[ask] Claude request failed", error);
          await save({ body: "", status: "failed", sources: context.sources, usage: null, model: null });
          send({ type: "error", error: "ask_failed" });
        }
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed by a disconnect.
        }
      }
    },
  });

  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
}
