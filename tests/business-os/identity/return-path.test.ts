import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { LoginForm } from "@/components/business-os/login-form";
import { adminLoginHref, safeNextPath } from "@/lib/business-os/auth/return-path";
import { bosStaticMarkup } from "../bos-render";

function roundTrip(params: Record<string, string | string[]>) {
  const login = new URL(adminLoginHref(params), "https://example.test");
  assert.equal(login.pathname, "/login");
  assert.deepEqual([...login.searchParams.keys()], ["next"]);
  return new URL(safeNextPath(login.searchParams.get("next")), login);
}

test("login and session restoration return to the same project and reporting period", () => {
  const project = { section: "project", grain: "month", basis: "purchase", anchor: "2026-12-28", project: "physics" };
  const page = roundTrip({ ...project, token: "discard", next: "/login" });
  assert.equal(page.pathname, "/admin");
  assert.deepEqual(Object.fromEntries(page.searchParams), project);
});

test("login preserves the selected project tab and dedicated blog workspace", () => {
  const account = roundTrip({ section: "project", project: "physics", tab: "accounts" });
  assert.equal(account.searchParams.get("tab"), "accounts");
  const blog = roundTrip({ section: "blog", project: "physics" });
  assert.equal(blog.searchParams.get("section"), "blog");
  assert.equal(blog.searchParams.get("project"), "physics");
});

test("only the requested section's validated parameters survive sign-in", () => {
  const ticket = "427bfcb5-92c7-4e16-ad51-dc848fcc151a";
  const support = roundTrip({ section: "support", project: "visapassage", ticket, view: "agenda" });
  assert.equal(support.searchParams.get("ticket"), ticket);
  assert.equal(support.searchParams.get("project"), "visapassage");
  assert.equal(support.searchParams.has("view"), false);
  assert.equal(roundTrip({ section: "support", ticket: "oops" }).searchParams.has("ticket"), false);
  const calendar = roundTrip({ section: "timeline", view: "week", layers: "bank,unknown,bank", ticket });
  assert.equal(calendar.searchParams.get("view"), "week");
  assert.equal(calendar.searchParams.get("layers"), "bank");
  assert.equal(calendar.searchParams.has("ticket"), false);
});

test("login never redirects to external URLs, arbitrary routes, or repeated next values", () => {
  assert.equal(safeNextPath("/tg"), "/tg");
  assert.equal(safeNextPath("/admin"), "/admin");
  for (const value of [null, undefined, ["/tg", "/admin"], "//example.test", "https://example.test/admin", "/admin/../login", "/admin%3Fsection=sales", "/tg?section=more", "/admin\\other", "/login"]) {
    assert.equal(safeNextPath(value), "/admin");
  }
  const path = safeNextPath("/admin?section=project&project=physics%26next%3D%2Ftg&token=discard");
  const url = new URL(path, "https://example.test");
  assert.equal(url.origin, "https://example.test");
  assert.equal(url.pathname, "/admin");
  assert.equal(url.searchParams.has("project"), false);
  assert.equal(url.searchParams.has("token"), false);
});

test("only returning sessions see the restoration screen before the password form", async () => {
  const nextPath = "/admin?section=project&project=physics";
  const fresh = await bosStaticMarkup(createElement(LoginForm, { nextPath, resume: false }));
  assert.match(fresh, /id="login-email"/);
  assert.doesNotMatch(fresh, /bos-authwait/);
  const returning = await bosStaticMarkup(createElement(LoginForm, { nextPath, resume: true }));
  assert.match(returning, /bos-authwait/);
  assert.doesNotMatch(returning, /id="login-email"/);
});
