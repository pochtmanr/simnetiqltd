import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaJSONSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/beta/json-schema";
import { SUPPORT_MODEL } from "@/lib/business-os/ask/claude";
import { createSecretClient } from "@/lib/business-os/db/client";
import { readAnthropicKey, readSupportModel } from "@/lib/business-os/env";
import { supportProduct } from "@/lib/business-os/support/products";
import { loadKb, selectKb, type KbNote } from "@/lib/business-os/support/kb";
import { checkOutput, OUTPUT_SCHEMA, systemPrompt, userContent, type PrepareTicket } from "@/lib/business-os/support/prompts";
import { parseSuggestion, type SupportSuggestion } from "@/lib/business-os/support/types";

/**
 * Prepares a ticket for the owner: one Claude call that returns a brief and a
 * reply draft grounded in the knowledge base notes, stored as a suggestion.
 * Runs when a ticket arrives (the support tick) and when the owner asks for a
 * new draft. It never sends anything.
 */

/** One model call: system prompt and user turn in, the parsed JSON object out. Tests pass a stub. */
export type SupportModelCall = (request: { model: string; system: string; user: string }) => Promise<{ output: unknown; model: string; stop: string | null }>;

/** Argument of `business_os.support_suggestion_save(payload jsonb)`. */
export type SuggestionPayload = {
  ticket_id: string;
  based_on_message_id: string | null;
  status: "ready" | "failed";
  brief: Record<string, unknown> | null;
  draft: string | null;
  citations: string[];
  missing_facts: string[];
  needs_review: boolean;
  model: string;
  error: string | null;
};

export function claudeCall(apiKey: string): SupportModelCall {
  const client = new Anthropic({ apiKey });
  return async ({ model, system, user }) => {
    const message = await client.beta.messages.parse({
      model,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      // On a safety decline the API retries on a fallback model inside the same call.
      fallbacks: "default",
      output_config: { effort: "medium", format: betaJSONSchemaOutputFormat(OUTPUT_SCHEMA) },
      system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: user }],
    });
    // Anything but a finished turn (a refusal, a cut-off, a reply that never matched the schema) has no usable output.
    return { output: message.stop_reason === "end_turn" ? message.parsed_output : null, model: message.model, stop: message.stop_reason };
  };
}

function failureCode(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return "ai_unauthorized";
  if (error instanceof Anthropic.RateLimitError) return "ai_rate_limited";
  if (error instanceof Anthropic.BadRequestError) return "ai_request_invalid";
  if (error instanceof Anthropic.APIError) return "ai_unavailable";
  // The SDK raises a plain error when the reply is not the JSON the schema asked for.
  return "output_invalid";
}

/** The brief and draft for a ticket, ready to store. A failure is a `failed` suggestion with a short code, never a throw. */
export async function prepareSuggestion(
  ticket: PrepareTicket,
  notes: KbNote[],
  call: SupportModelCall,
  options: { instruction?: string | null; model?: string } = {},
): Promise<SuggestionPayload> {
  const model = options.model ?? SUPPORT_MODEL;
  const latest = [...ticket.messages].reverse().find((message) => message.direction === "in") ?? null;
  const base = { ticket_id: ticket.id, based_on_message_id: latest?.id ?? null };
  const failed = (error: string, used = model): SuggestionPayload => ({ ...base, status: "failed", brief: null, draft: null, citations: [], missing_facts: [], needs_review: true, model: used, error });
  if (!latest) return failed("no_message");

  const kb = selectKb(notes, supportProduct(ticket.project)?.folder ?? "");
  let answer: Awaited<ReturnType<SupportModelCall>>;
  try {
    answer = await call({ model, system: systemPrompt(ticket.project, ticket.channel), user: userContent(ticket, kb, options.instruction?.trim() || null) });
  } catch (error) {
    return failed(failureCode(error));
  }
  if (answer.output === null || answer.output === undefined) return failed(answer.stop === "refusal" ? "ai_declined" : answer.stop === "max_tokens" ? "ai_cut_off" : "output_invalid", answer.model);
  const checked = checkOutput(answer.output, {
    project: ticket.project,
    kbTitles: kb.notes.map((note) => note.title),
    ticketText: ticket.messages.filter((message) => message.direction === "in").map((message) => message.body).join("\n"),
    kbOmitted: kb.omitted.length,
  });
  if ("error" in checked) return failed(checked.error, answer.model);
  return { ...base, status: "ready", brief: checked.brief, draft: checked.draft, citations: checked.citations, missing_facts: checked.missingFacts, needs_review: checked.needsReview, model: answer.model, error: null };
}

export type PrepareResult = { suggestion: SupportSuggestion } | { error: "ai_unconfigured" | "unavailable" };

/** Prepares one ticket with Claude and stores the result. Without an API key nothing is called or stored. */
export async function prepareAndStore(ticket: PrepareTicket, options: { instruction?: string | null } = {}): Promise<PrepareResult> {
  const apiKey = readAnthropicKey();
  if (!apiKey) return { error: "ai_unconfigured" };
  let notes: KbNote[];
  try {
    notes = await loadKb(ticket.project);
  } catch {
    return { error: "unavailable" };
  }
  const payload = await prepareSuggestion(ticket, notes, claudeCall(apiKey), { instruction: options.instruction, model: readSupportModel() ?? SUPPORT_MODEL });
  const saved = await createSecretClient().schema("business_os").rpc("support_suggestion_save", { payload });
  const suggestion = saved.error ? null : parseSuggestion(saved.data);
  return suggestion ? { suggestion } : { error: "unavailable" };
}
