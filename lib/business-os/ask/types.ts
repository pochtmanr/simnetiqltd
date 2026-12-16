/** What Ask may read when answering. Each is a toggle in the composer. */
export const ASK_SCOPES = ["notes", "files", "money", "servers", "traffic", "accounts"] as const;
export type AskScope = (typeof ASK_SCOPES)[number];

export function isAskScope(value: unknown): value is AskScope {
  return typeof value === "string" && (ASK_SCOPES as readonly string[]).includes(value);
}

/** Something an answer drew on, shown as a chip under it. `ref` is a note or file id. */
export type AskSource = { kind: "note" | "file" | "figures" | "apps" | "servers" | "traffic" | "accounts" | "priorities"; title: string; ref?: string };

export type AskUsage = { input: number; output: number };

export type AskThreadMeta = { id: string; title: string; updatedAt: string; messages: number };

export type AskMessage = {
  id: string;
  role: "user" | "assistant";
  body: string;
  status: "ok" | "not_configured" | "failed" | "stopped";
  scopes: AskScope[];
  sources: AskSource[];
  usage: AskUsage | null;
  model: string | null;
  createdAt: string;
};

export type AskThread = { id: string; title: string; updatedAt: string; messages: AskMessage[] };

/** One line of the newline-delimited JSON stream that /api/business-os/ask/send returns. */
export type AskEvent =
  | { type: "start"; threadId: string; title: string; sources: AskSource[] }
  | { type: "delta"; text: string }
  | { type: "done"; message: AskMessage }
  | { type: "error"; error: string };
