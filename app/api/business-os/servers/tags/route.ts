import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { isUuid } from "@/lib/business-os/finance/body";
import { operationsRpc } from "@/lib/business-os/operations/rpc";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";

/** Replace a server's tags, and optionally whether it is normally switched off. */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request);
  if (profile instanceof NextResponse) return profile;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  if (!isUuid(body.id)) return jsonError("invalid_body", 400);
  const tags = body.tags;
  if (!Array.isArray(tags) || tags.length > 8 || !tags.every((tag) => typeof tag === "string" && tag.trim().length >= 1 && tag.trim().length <= 24)) {
    return jsonError("invalid_body", 400);
  }
  if ("expectedOff" in body && typeof body.expectedOff !== "boolean") return jsonError("invalid_body", 400);
  return operationsRpc("set_server_tags", {
    actor_id: profile.userId,
    server_id: body.id,
    tags: tags.map((tag: string) => tag.trim()),
    expected_off: typeof body.expectedOff === "boolean" ? body.expectedOff : null,
  });
}
