import assert from "node:assert/strict";
import test from "node:test";
import en from "@/messages/business-os/en.json";
import ru from "@/messages/business-os/ru.json";
import { PROJECT_STACKS, stackText, stackTextKey } from "@/lib/business-os/projects/stack";
import { bosT, pluralWord, type BosTranslate } from "@/lib/business-os/t";
import { digitSeparator, formatMoney, reasonText } from "@/lib/business-os/workspace/format";

const tEn: BosTranslate = (path, vars) => bosT(en, path, vars);
const tRu: BosTranslate = (path, vars) => bosT(ru as typeof en, path, vars);

function keys(node: unknown, prefix = ""): string[] {
  if (!node || typeof node !== "object") return [prefix];
  return Object.entries(node).flatMap(([key, value]) => keys(value, prefix ? `${prefix}.${key}` : key));
}

test("i18n: en and ru hold the same keys", () => {
  const a = new Set(keys(en));
  const b = new Set(keys(ru));
  assert.deepEqual([...a].filter((key) => !b.has(key)), []);
  assert.deepEqual([...b].filter((key) => !a.has(key)), []);
});

test("reasonText: known codes translate, unknown codes read humanized", () => {
  assert.equal(reasonText("missing_fx", tRu), ru.format.reason.missing_fx);
  assert.equal(reasonText("several_currencies", tEn), en.format.reason.several_currencies);
  assert.equal(reasonText("some_new_code", tEn), "Some new code");
  assert.equal(reasonText(null, tEn), null);
});

test("pluralWord: Russian singular after «у» for 1, 21 but not 11", () => {
  assert.equal(pluralWord(1, "sections.today.provider", "ru", tRu), "провайдера");
  assert.equal(pluralWord(21, "sections.today.provider", "ru", tRu), "провайдера");
  assert.equal(pluralWord(11, "sections.today.provider", "ru", tRu), "провайдеров");
  assert.equal(pluralWord(3, "sections.today.provider", "ru", tRu), "провайдеров");
  assert.equal(pluralWord(1, "sections.today.provider", "en", tEn), "provider");
  assert.equal(pluralWord(2, "sections.today.provider", "en", tEn), "providers");
});

test("money: Russian groups thousands with a space, English with a comma", () => {
  assert.equal(formatMoney("1240.50", "GBP", tEn), "£1,240.50");
  assert.equal(formatMoney("1240.50", "GBP", tRu), `£1${digitSeparator(tRu)}240.50`);
  assert.notEqual(digitSeparator(tRu), ",");
});

test("stack text: group titles, taglines and places all have Russian; brands stay as written", () => {
  for (const stack of PROJECT_STACKS) {
    for (const text of [stack.tagline, ...stack.groups.map((group) => group.title), ...(stack.servers ?? []).flatMap((host) => host.servers.map((server) => server.place))]) {
      assert.notEqual(stackText(text, tRu), text, `no Russian for "${text}" (projectStack.text.${stackTextKey(text)})`);
    }
  }
  assert.equal(stackText("RevenueCat", tRu), "RevenueCat");
  assert.equal(stackTextKey("Stores & billing"), "stores_billing");
});
