import assert from "node:assert/strict";
import test from "node:test";
import { hashInviteToken, inviteUrl, isInviteRole, isInviteToken, newInviteToken, passwordProblem, resetUrl } from "@/lib/business-os/team/tokens";

test("invite tokens are random, URL-safe and recognised; their hash is sha256 hex", () => {
  const a = newInviteToken();
  const b = newInviteToken();
  assert.notEqual(a, b);
  assert.ok(isInviteToken(a));
  assert.ok(!isInviteToken("short"));
  assert.ok(!isInviteToken(`${a.slice(0, 42)}/`));
  assert.match(hashInviteToken(a), /^[0-9a-f]{64}$/);
  assert.equal(hashInviteToken(a), hashInviteToken(a));
  assert.notEqual(hashInviteToken(a), hashInviteToken(b));
});

test("links point at our own join and reset pages", () => {
  assert.equal(inviteUrl("https://simnetiq.com/", "abc"), "https://simnetiq.com/join/abc");
  assert.equal(resetUrl("https://simnetiq.com", "a b"), "https://simnetiq.com/reset-password?token=a%20b");
});

test("only admin and read-only can be invited; passwords need 10 to 128 characters", () => {
  assert.ok(isInviteRole("admin") && isInviteRole("read_only"));
  assert.ok(!isInviteRole("owner"));
  assert.equal(passwordProblem("short"), "too_short");
  assert.equal(passwordProblem(undefined), "too_short");
  assert.equal(passwordProblem("x".repeat(129)), "too_long");
  assert.equal(passwordProblem("long enough"), null);
});
