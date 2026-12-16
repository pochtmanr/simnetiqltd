import { canonicalString, signHex } from "@/contracts/business-os/v1/hmac-sign.mjs";
import { freshNonce, unixTimestamp } from "@/lib/business-os/sync/sign";

/**
 * Signs a POST with a JSON body the way `signGet` signs a pull: same headers and
 * canonical string (contracts/business-os/v1/hmac.md), with the SHA-256 of the
 * exact body bytes sent. Used for account actions, which a product verifies with
 * its own key set, not the export key. Send `body` unchanged.
 */
export function signPost(input: {
  secret: string;
  keyId: string;
  path: string;
  body: string;
  now?: number;
  nonce?: string;
}): { headers: Record<string, string>; nonce: string } {
  if (!input.path.startsWith("/") || input.path.includes("?")) throw new Error("path_invalid");
  const nonce = input.nonce ?? freshNonce();
  const timestamp = unixTimestamp(input.now);
  const canonical = canonicalString({
    method: "POST",
    requestTarget: input.path,
    timestamp,
    nonce,
    body: Buffer.from(input.body, "utf8"),
  });
  return {
    nonce,
    headers: {
      "Content-Type": "application/json",
      "X-BOS-Key-Id": input.keyId,
      "X-BOS-Timestamp": timestamp,
      "X-BOS-Nonce": nonce,
      "X-BOS-Signature": signHex(input.secret, canonical),
    },
  };
}
