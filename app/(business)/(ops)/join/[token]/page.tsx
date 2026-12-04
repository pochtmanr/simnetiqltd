import { JoinForm } from "@/components/business-os/auth/join-form";
import { createSecretClient } from "@/lib/business-os/db/client";
import { hashInviteToken, isInviteToken, type InviteRole } from "@/lib/business-os/team/tokens";

export const dynamic = "force-dynamic";

type Invite = { role: InviteRole; expiresAt: string; organization: string };

async function peek(token: string): Promise<Invite | null> {
  if (!isInviteToken(token)) return null;
  try {
    const found = await createSecretClient().schema("business_os").rpc("peek_invite", { invite_token_hash: hashInviteToken(token) });
    const row = Array.isArray(found.data) ? found.data[0] : null;
    if (found.error || !row) return null;
    return { role: row.role, expiresAt: row.expires_at, organization: row.organization_name };
  } catch {
    return null;
  }
}

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await peek(token);
  return <JoinForm token={token} invite={invite} />;
}
