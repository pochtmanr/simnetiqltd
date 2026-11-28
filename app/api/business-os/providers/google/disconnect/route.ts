import { NextRequest, NextResponse } from "next/server";
import { financeRpc } from "@/lib/business-os/finance/rpc";
import { beginOperationsOwner } from "@/lib/business-os/operations/route-guard";
import { GOOGLE_DRIVE } from "@/lib/business-os/providers/google-drive";

/** Forgets the Google token. Files already imported stay. */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsOwner(request);
  if (profile instanceof NextResponse) return profile;
  return financeRpc("disconnect_provider", { actor_id: profile.userId, target_provider: GOOGLE_DRIVE });
}
