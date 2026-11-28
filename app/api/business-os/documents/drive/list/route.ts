import { NextRequest, NextResponse } from "next/server";
import { jsonError } from "@/lib/business-os/auth/http";
import { beginOperationsWrite } from "@/lib/business-os/operations/route-guard";
import { GoogleDriveError, importPlan, isDriveId, listFolder } from "@/lib/business-os/providers/google-drive";
import { driveAccess, driveErrorResponse, googleReady } from "@/lib/business-os/providers/google-drive-connect";

/** One page of a Drive folder, with whether each file can be imported. Also reports the connection state. */
export async function POST(request: NextRequest) {
  const profile = await beginOperationsWrite(request, "files");
  if (profile instanceof NextResponse) return profile;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("invalid_body", 400);
  }
  const folderId = body.folderId ?? "root";
  const pageToken = body.pageToken ?? null;
  if (!isDriveId(folderId) || (pageToken !== null && typeof pageToken !== "string")) return jsonError("invalid_body", 400);

  const owner = profile.role === "owner";
  const ready = googleReady();
  if ("missing" in ready) return NextResponse.json({ result: { configured: false, missing: ready.missing, owner } });
  const access = await driveAccess(profile.userId, ready);
  if (access instanceof NextResponse) return access;
  if ("connected" in access) return NextResponse.json({ result: { configured: true, connected: false, owner } });
  if ("reconnect" in access) return NextResponse.json({ result: { configured: true, connected: true, reconnect: true, owner } });

  try {
    const page = await listFolder(access.accessToken, folderId, pageToken);
    const files = page.files.map((file) => {
      const plan = importPlan(file);
      return {
        id: file.id,
        name: file.name,
        kind: file.kind,
        mimeType: file.mimeType,
        size: file.size,
        modifiedTime: file.modifiedTime,
        importable: !("reason" in plan),
        reason: "reason" in plan ? plan.reason : null,
      };
    });
    return NextResponse.json({ result: { configured: true, connected: true, owner, files, nextPageToken: page.nextPageToken } });
  } catch (error) {
    if (error instanceof GoogleDriveError && error.code === "reconnect_required") return NextResponse.json({ result: { configured: true, connected: true, reconnect: true, owner } });
    return driveErrorResponse(error);
  }
}
