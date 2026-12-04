import { NextResponse } from "next/server";
import { askError } from "@/lib/business-os/ask/http";
import { listThreads } from "@/lib/business-os/ask/store";
import { beginOperationsRead } from "@/lib/business-os/operations/route-guard";

/** The signed-in person's Ask threads, newest first. */
export async function GET() {
  const profile = await beginOperationsRead();
  if (profile instanceof NextResponse) return profile;
  const result = await listThreads(profile.userId);
  if ("error" in result) return askError(result.error);
  return NextResponse.json({ result: result.data }, { headers: { "cache-control": "no-store" } });
}
