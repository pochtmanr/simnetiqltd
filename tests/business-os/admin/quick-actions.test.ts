import assert from "node:assert/strict";
import { test } from "node:test";
import en from "@/messages/business-os/en.json";
import { commandItems, filterCommands } from "@/components/business-os/admin/command-items";
import { NAV_GROUPS, navHref, navItem } from "@/components/business-os/admin/nav";
import { inProjectScope } from "@/components/business-os/admin/sections/project-scope";
import { bosT, type BosTranslate } from "@/lib/business-os/t";
import { parseWorkspaceQuery, workspaceHref } from "@/lib/business-os/workspace/filters";

const t: BosTranslate = (path, vars) => bosT(en, path, vars);
const query = parseWorkspaceQuery({ section: "home" }, "admin");

test("the side menu lists the projects board once, first in the Projects group", () => {
  const boards = NAV_GROUPS.flatMap((group) => group.items.filter((item) => item.section === "projects").map(() => group.id));
  assert.deepEqual(boards, ["projects"]);
  const projects = NAV_GROUPS.find((group) => group.id === "projects");
  assert.equal(projects?.items[0]?.section, "projects");
  assert.ok(projects?.items.slice(1).every((item) => item.section === "project" && item.project));
});

test("the palette offers actions, then projects, then every tab and settings", () => {
  const items = commandItems(query, true, t);
  const firstOf = (group: string) => items.findIndex((item) => item.group === group);
  assert.ok(firstOf("actions") === 0 && firstOf("actions") < firstOf("projects") && firstOf("projects") < firstOf("goto"));
  assert.ok(items.some((item) => item.entry === "expense"));
  assert.ok(items.some((item) => item.id === "settings"));
  const tabs = NAV_GROUPS.flatMap((group) => group.items).length;
  // Every tab, Account, the Company panel, and the Team and Change password shortcuts into Account.
  assert.equal(items.filter((item) => item.group !== "actions").length, tabs + 4);
  assert.ok(items.some((item) => item.panel === "company"));
});

test("only the owner is offered an invite; everyone can reach Team and Change password", () => {
  assert.ok(!commandItems(query, true, t).some((item) => item.id === "invite"));
  const owner = commandItems(query, true, t, true);
  assert.ok(owner.find((item) => item.id === "invite")?.href?.endsWith("#team"));
  const reader = commandItems(query, false, t);
  assert.ok(reader.find((item) => item.id === "change-password")?.href?.endsWith("#security"));
  assert.ok(reader.some((item) => item.id === "team"));
});

test("people who can only read get no actions", () => {
  assert.equal(commandItems(query, false, t).filter((item) => item.group === "actions").length, 0);
});

test("filtering matches every word, case-insensitively, label matches first", () => {
  const items = commandItems(query, true, t);
  assert.deepEqual(filterCommands(items, ""), items);
  const found = filterCommands(items, "SERV");
  assert.equal(found[0]?.label, "Servers");
  assert.ok(filterCommands(items, "new expense").every((item) => /new/i.test(`${item.label} ${item.hint}`)));
  assert.equal(filterCommands(items, "zzzz-nothing").length, 0);
});

test("project board filters", () => {
  const health = new Map([["https://a.example", { up: false }], ["https://b.example", { up: true }]]);
  const down = { reporting: true, health: ["https://a.example"], source: { status: "synced" } };
  const failing = { reporting: false, health: ["https://b.example"], source: { status: "degraded" } };
  const untracked = { reporting: null, health: [], source: null };
  assert.deepEqual([down, failing, untracked].map((item) => inProjectScope(item, "reporting", health)), [true, false, false]);
  assert.deepEqual([down, failing, untracked].map((item) => inProjectScope(item, "down", health)), [true, false, false]);
  assert.deepEqual([down, failing, untracked].map((item) => inProjectScope(item, "failing", health)), [false, true, false]);
  assert.equal(inProjectScope(down, "down", null), false);
});

test("global navigation resets local project filters and keeps the reporting period", () => {
  const project = parseWorkspaceQuery({ section: "project", project: "physics", tab: "accounts", anchor: "2026-12-28" }, "admin");
  assert.match(workspaceHref("/admin", project), /project=physics&tab=accounts/);
  for (const section of ["support", "blog", "project"]) {
    for (const target of ["home", "support", "blog", "sales"]) {
      const url = navHref("/admin", { ...project, section }, navItem(target));
      assert.match(url, /anchor=2026-12-28/);
      assert.doesNotMatch(url, /[?&](project|tab)=/);
    }
  }
  assert.equal(parseWorkspaceQuery({ section: "support", tab: "accounts" }, "admin").tab, undefined);
  assert.equal(parseWorkspaceQuery({ section: "project", tab: "unknown" }, "admin").tab, undefined);
  assert.equal(parseWorkspaceQuery({ section: "blog" }, "tg").section, "overview");
  assert.equal(commandItems(project, true, t).some((item) => item.id === "blog"), true);
  assert.equal(commandItems(project, false, t).some((item) => item.id === "blog"), false);
});
