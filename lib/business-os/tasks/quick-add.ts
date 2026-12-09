import { addDays } from "@/lib/business-os/calendar/dates";
import type { TaskMember, TaskPriority } from "@/lib/business-os/tasks/types";

/**
 * Natural-language quick add, in English and Russian:
 *   "Pay VAT fri #doppler @anna !1"  ·  "Позвонить бухгалтеру завтра @агент"
 * Dates: today, tomorrow, weekdays (next fri, в пятницу), "dec 12", "12 декабря", "in 3 days",
 * "через 2 недели", "next week", ISO. #project, @agent / @member / @me, !1 urgent, !2 high, !3 low.
 * Only whole words count; unknown #tags and @names stay in the title.
 */

export type QuickAddToken =
  | { kind: "date"; start: number; end: number; value: string }
  | { kind: "project"; start: number; end: number; value: string }
  | { kind: "assignee"; start: number; end: number; value: "agent" | string }
  | { kind: "priority"; start: number; end: number; value: TaskPriority };

export type QuickAdd = {
  title: string;
  dueOn: string | null;
  projectSlug: string | null;
  /** "agent", a member's user id, or null when not given. */
  assignee: string | null;
  priority: TaskPriority | null;
  tokens: QuickAddToken[];
};

export type QuickAddContext = {
  today: string;
  projects: { slug: string; name: string }[];
  members: TaskMember[];
  me?: string;
};

const L = "\\p{L}\\p{N}";
const START = `(?<![${L}#@!])`;
const END = `(?![${L}])`;
const PREP = "(?:(?:on|by|due|until|до|к|ко|в|во|на)\\s+)?";

const WEEKDAYS: [RegExp, number][] = [
  [/^(?:sun|sunday|вс|воскресенье)$/u, 0],
  [/^(?:mon|monday|пн|понедельник)$/u, 1],
  [/^(?:tue|tues|tuesday|вт|вторник)$/u, 2],
  [/^(?:wed|wednesday|ср|среда|среду)$/u, 3],
  [/^(?:thu|thur|thurs|thursday|чт|четверг)$/u, 4],
  [/^(?:fri|friday|пт|пятница|пятницу)$/u, 5],
  [/^(?:sat|saturday|сб|суббота|субботу)$/u, 6],
];
const WEEKDAY_WORDS = "sunday|sun|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat|воскресенье|вс|понедельник|пн|вторник|вт|среду|среда|ср|четверг|чт|пятницу|пятница|пт|субботу|суббота|сб";

const MONTHS: [RegExp, number][] = [
  [/^(?:jan|january|янв)/u, 1],
  [/^(?:feb|february|фев)/u, 2],
  [/^(?:mar|march|мар)/u, 3],
  [/^(?:apr|april|апр)/u, 4],
  [/^(?:may|ма[йя])/u, 5],
  [/^(?:jun|june|июн)/u, 6],
  [/^(?:jul|july|июл)/u, 7],
  [/^(?:aug|august|авг)/u, 8],
  [/^(?:sep|sept|september|сен)/u, 9],
  [/^(?:oct|october|окт)/u, 10],
  [/^(?:nov|november|ноя)/u, 11],
  [/^(?:dec|december|дек)/u, 12],
];
const MONTH_WORDS =
  "january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec|январ[яь]|янв|феврал[яь]|фев|марта?|мар|апрел[яь]|апр|ма[йя]|июн[яь]|июн|июл[яь]|июл|августа?|авг|сентябр[яь]|сен|октябр[яь]|окт|ноябр[яь]|ноя|декабр[яь]|дек";

function weekday(day: string): number {
  return new Date(`${day}T00:00:00Z`).getUTCDay();
}

/** The given weekday on or after today. */
function upcoming(today: string, target: number): string {
  return addDays(today, (target - weekday(today) + 7) % 7);
}

function monthOf(word: string): number | null {
  return MONTHS.find(([pattern]) => pattern.test(word))?.[1] ?? null;
}

function validDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/** A month and day with no year: this year, or next year when already past. */
function nextMonthDay(today: string, month: number, day: number): string | null {
  const year = Number(today.slice(0, 4));
  const thisYear = validDate(year, month, day);
  if (thisYear && thisYear >= today) return thisYear;
  return validDate(year + 1, month, day);
}

function unitDays(unit: string, count: number, today: string): string {
  if (/^(?:week|недел)/u.test(unit)) return addDays(today, count * 7);
  if (/^(?:month|месяц)/u.test(unit)) {
    const [y, m, d] = today.split("-").map(Number);
    const total = y * 12 + (m - 1) + count;
    const last = new Date(Date.UTC(Math.floor(total / 12), (total % 12) + 1, 0)).getUTCDate();
    return validDate(Math.floor(total / 12), (total % 12) + 1, Math.min(d, last)) ?? today;
  }
  return addDays(today, count);
}

type Rule = { pattern: RegExp; read: (match: RegExpExecArray, context: QuickAddContext) => Omit<QuickAddToken, "start" | "end"> | null };

const date = (value: string | null) => (value ? ({ kind: "date", value } as const) : null);

const RULES: Rule[] = [
  { pattern: new RegExp(`${START}${PREP}(\\d{4})-(\\d{2})-(\\d{2})${END}`, "giu"), read: (m) => date(validDate(Number(m[1]), Number(m[2]), Number(m[3]))) },
  { pattern: new RegExp(`${START}(?:day after tomorrow|послезавтра)${END}`, "giu"), read: (_, c) => date(addDays(c.today, 2)) },
  { pattern: new RegExp(`${START}${PREP}(?:today|tod|tonight|сегодня)${END}`, "giu"), read: (_, c) => date(c.today) },
  { pattern: new RegExp(`${START}${PREP}(?:tomorrow|tmrw|tmr|tom|завтра)${END}`, "giu"), read: (_, c) => date(addDays(c.today, 1)) },
  {
    pattern: new RegExp(`${START}(?:in|через)\\s+(\\d{1,3}\\s+)?(days?|weeks?|months?|день|дня|дней|неделю|недели|недель|месяц|месяца|месяцев)${END}`, "giu"),
    read: (m, c) => date(unitDays(m[2].toLowerCase(), m[1] ? Number(m[1]) : 1, c.today)),
  },
  {
    pattern: new RegExp(`${START}(?:next week|на следующей неделе|на след\\.? неделе)${END}`, "giu"),
    read: (_, c) => date(upcoming(addDays(c.today, 1), 1)),
  },
  {
    pattern: new RegExp(`${START}${PREP}(next\\s+|следующ(?:ий|ую|ее|ая)\\s+)?(${WEEKDAY_WORDS})${END}`, "giu"),
    read: (m, c) => {
      const word = m[2].toLowerCase();
      const target = WEEKDAYS.find(([pattern]) => pattern.test(word))?.[1];
      if (target === undefined) return null;
      const day = upcoming(c.today, target);
      return date(m[1] ? addDays(day, 7) : day);
    },
  },
  {
    pattern: new RegExp(`${START}${PREP}(${MONTH_WORDS})\\.?\\s+(\\d{1,2})${END}`, "giu"),
    read: (m, c) => {
      const month = monthOf(m[1].toLowerCase());
      return month ? date(nextMonthDay(c.today, month, Number(m[2]))) : null;
    },
  },
  {
    pattern: new RegExp(`${START}${PREP}(\\d{1,2})\\s+(${MONTH_WORDS})\\.?${END}`, "giu"),
    read: (m, c) => {
      const month = monthOf(m[2].toLowerCase());
      return month ? date(nextMonthDay(c.today, month, Number(m[1]))) : null;
    },
  },
  {
    pattern: new RegExp(`(?<![${L}])#([${L}_-]+)`, "gu"),
    read: (m, c) => {
      const tag = m[1].toLowerCase();
      const squash = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
      const project =
        c.projects.find((p) => p.slug.toLowerCase() === tag) ??
        c.projects.find((p) => squash(p.name) === squash(tag)) ??
        c.projects.find((p) => p.slug.toLowerCase().startsWith(tag) || squash(p.name).startsWith(squash(tag)));
      return project ? { kind: "project", value: project.slug } : null;
    },
  },
  {
    pattern: new RegExp(`(?<![${L}])@([${L}._-]+)`, "gu"),
    read: (m, c) => {
      const name = m[1].toLowerCase();
      if (name === "agent" || name === "агент" || name === "claude") return { kind: "assignee", value: "agent" };
      if ((name === "me" || name === "я" || name === "мне") && c.me) return { kind: "assignee", value: c.me };
      const local = (email: string) => (email.split("@")[0] ?? "").toLowerCase();
      const member =
        c.members.find((p) => local(p.email) === name) ??
        c.members.find((p) => local(p.email).split(/[._-]/)[0] === name) ??
        c.members.find((p) => local(p.email).startsWith(name));
      return member ? { kind: "assignee", value: member.userId } : null;
    },
  },
  {
    pattern: new RegExp(`(?<![${L}!])!([123])${END}`, "gu"),
    read: (m) => ({ kind: "priority", value: (["urgent", "high", "low"] as const)[Number(m[1]) - 1] }),
  },
];

export function parseQuickAdd(text: string, context: QuickAddContext): QuickAdd {
  const found: QuickAddToken[] = [];
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = rule.pattern.exec(text))) {
      const token = rule.read(match, context);
      if (token) found.push({ ...token, start: match.index, end: match.index + match[0].length } as QuickAddToken);
    }
  }
  // No overlaps: the earliest wins, then the longest.
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const spans: QuickAddToken[] = [];
  for (const token of found) if (!spans.some((kept) => token.start < kept.end && kept.start < token.end)) spans.push(token);
  // One of each kind: the last one written wins; earlier ones stay part of the title.
  const tokens = spans.filter((token, index) => !spans.slice(index + 1).some((later) => later.kind === token.kind));

  let title = "";
  let at = 0;
  for (const token of tokens) {
    title += text.slice(at, token.start);
    at = token.end;
  }
  title = (title + text.slice(at)).replace(/\s+/g, " ").trim();
  const value = <K extends QuickAddToken["kind"]>(kind: K) => tokens.find((token) => token.kind === kind)?.value ?? null;
  return {
    title: title || text.trim(),
    dueOn: value("date"),
    projectSlug: value("project"),
    assignee: value("assignee"),
    priority: value("priority") as TaskPriority | null,
    tokens,
  };
}
