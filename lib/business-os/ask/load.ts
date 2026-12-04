import "server-only";
import type { IdentityProfile } from "@/lib/business-os/auth/authorize";
import { listThreads } from "@/lib/business-os/ask/store";
import type { AskThreadMeta } from "@/lib/business-os/ask/types";
import { readAnthropicKey } from "@/lib/business-os/env";

export type AskData = { threads: AskThreadMeta[]; configured: boolean } | { error: string };

/** The signed-in person's Ask threads, and whether an API key is set. */
export async function loadAsk(profile: IdentityProfile): Promise<AskData> {
  const threads = await listThreads(profile.userId);
  if ("error" in threads) return { error: threads.error };
  return { threads: threads.data, configured: readAnthropicKey() !== null };
}
