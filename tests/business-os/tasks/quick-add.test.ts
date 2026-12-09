import assert from "node:assert/strict";
import test from "node:test";
import { parseQuickAdd, type QuickAddContext } from "@/lib/business-os/tasks/quick-add";

const ANNA = "00000000-0000-4000-8000-000000000002";
const ME = "00000000-0000-4000-8000-000000000001";
const context: QuickAddContext = {
  today: "2026-12-09", // a Wednesday
  projects: [
    { slug: "doppler", name: "Doppler VPN" },
    { slug: "sms-pro", name: "SMS Pro" },
  ],
  members: [
    { userId: ME, email: "roman.p@example.test", role: "owner" },
    { userId: ANNA, email: "anna@example.test", role: "admin" },
  ],
  me: ME,
};
const parse = (text: string) => parseQuickAdd(text, context);

test("English dates", () => {
  const cases: [string, string, string][] = [
    ["Pay VAT today", "Pay VAT", "2026-12-09"],
    ["Pay VAT tomorrow", "Pay VAT", "2026-12-10"],
    ["Pay VAT tmr", "Pay VAT", "2026-12-10"],
    ["Pay VAT day after tomorrow", "Pay VAT", "2026-12-11"],
    ["Pay VAT fri", "Pay VAT", "2026-12-11"],
    ["Pay VAT on Friday", "Pay VAT", "2026-12-11"],
    ["Pay VAT wed", "Pay VAT", "2026-12-09"],
    ["Pay VAT next fri", "Pay VAT", "2026-12-18"],
    ["Pay VAT mon", "Pay VAT", "2026-12-14"],
    ["Pay VAT dec 12", "Pay VAT", "2026-12-12"],
    ["Pay VAT by 12 December", "Pay VAT", "2026-12-12"],
    ["Pay VAT jan 3", "Pay VAT", "2027-01-03"],
    ["Pay VAT nov 1", "Pay VAT", "2027-11-01"],
    ["Pay VAT in 3 days", "Pay VAT", "2026-12-12"],
    ["Pay VAT in 2 weeks", "Pay VAT", "2026-12-23"],
    ["Pay VAT in a month", "Pay VAT in a month", ""],
    ["Pay VAT next week", "Pay VAT", "2026-12-14"],
    ["Pay VAT 2027-02-01", "Pay VAT", "2027-02-01"],
  ];
  for (const [text, title, due] of cases) {
    const parsed = parse(text);
    assert.equal(parsed.title, title, text);
    assert.equal(parsed.dueOn, due || null, text);
  }
});

test("Russian dates", () => {
  const cases: [string, string, string][] = [
    ["Позвонить бухгалтеру сегодня", "Позвонить бухгалтеру", "2026-12-09"],
    ["Позвонить бухгалтеру завтра", "Позвонить бухгалтеру", "2026-12-10"],
    ["Позвонить послезавтра", "Позвонить", "2026-12-11"],
    ["Позвонить в пятницу", "Позвонить", "2026-12-11"],
    ["Позвонить пн", "Позвонить", "2026-12-14"],
    ["Позвонить во вторник", "Позвонить", "2026-12-15"],
    ["Сдать отчёт 12 декабря", "Сдать отчёт", "2026-12-12"],
    ["Сдать отчёт к 3 янв", "Сдать отчёт", "2027-01-03"],
    ["Сдать отчёт через 3 дня", "Сдать отчёт", "2026-12-12"],
    ["Сдать отчёт через неделю", "Сдать отчёт", "2026-12-16"],
    ["Сдать отчёт через 2 недели", "Сдать отчёт", "2026-12-23"],
    ["Сдать отчёт через месяц", "Сдать отчёт", "2027-01-09"],
  ];
  for (const [text, title, due] of cases) {
    const parsed = parse(text);
    assert.equal(parsed.title, title, text);
    assert.equal(parsed.dueOn, due, text);
  }
});

test("project, person and priority tokens", () => {
  const parsed = parse("Renew domain fri #doppler @anna !1");
  assert.deepEqual([parsed.title, parsed.dueOn, parsed.projectSlug, parsed.assignee, parsed.priority], ["Renew domain", "2026-12-11", "doppler", ANNA, "urgent"]);
  assert.deepEqual(parsed.tokens.map((token) => token.kind), ["date", "project", "assignee", "priority"]);
  assert.equal(parse("Fix #smspro").projectSlug, "sms-pro");
  assert.equal(parse("Fix #sms").projectSlug, "sms-pro");
  assert.equal(parse("Check logs @agent").assignee, "agent");
  assert.equal(parse("Проверить логи @агент").assignee, "agent");
  assert.equal(parse("Do it @me").assignee, ME);
  assert.equal(parse("Do it @roman").assignee, ME);
  assert.equal(parse("Do it !2").priority, "high");
  assert.equal(parse("Do it !3").priority, "low");
});

test("unknown tags, emails and look-alikes stay in the title", () => {
  const unknown = parse("Ask #legal about @bob");
  assert.deepEqual([unknown.title, unknown.projectSlug, unknown.assignee], ["Ask #legal about @bob", null, null]);
  assert.equal(parse("Email bob@example.test").assignee, null);
  assert.equal(parse("Fix monitor").dueOn, null);
  assert.equal(parse("Item!1").priority, null);
  assert.equal(parse("Order 31 feb stock").dueOn, null);
});

test("the last date wins, and a title of only tokens keeps the text", () => {
  const parsed = parse("Move fri meeting to mon");
  assert.equal(parsed.dueOn, "2026-12-14");
  assert.equal(parsed.title, "Move fri meeting to");
  assert.equal(parse("tomorrow").title, "tomorrow");
});

test("a name like Tom is not read as a date", () => {
  const parsed = parseQuickAdd("Call Tom about invoice", { today: "2026-12-09", projects: [], members: [] });
  assert.equal(parsed.title, "Call Tom about invoice");
  assert.equal(parsed.dueOn, null);
});
