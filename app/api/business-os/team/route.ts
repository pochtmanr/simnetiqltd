import { NextResponse } from "next/server";
import { jsonError, mapAuthError, mapRpcError } from "@/lib/business-os/auth/http";
import { loadIdentity } from "@/lib/business-os/auth/session";
import { createSecretClient } from "@/lib/business-os/db/client";

export async function GET() {
  try {
    const identity = await loadIdentity();
    if (identity.kind !== "ready") return jsonError("unauthenticated", 401);
    const listed = await createSecretClient().schema("business_os").rpc("list_team", { actor_id: identity.profile.userId });
    const failure = mapRpcError(listed.error);
    if (failure) return failure;
    return NextResponse.json(listed.data);
  } catch (error) {
    return mapAuthError(error);
  }
}
