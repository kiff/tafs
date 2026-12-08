import { test } from "vitest";
import assert from "node:assert/strict";
import { LINES, WHERE, whereItWaits, whereToSay } from "../../src/voice/where.js";

test("the place in use is one of the places, and every place has English", () => {
  assert.ok(LINES[WHERE]);
  for (const p of Object.keys(LINES)) assert.ok(LINES[p].en, p);
});

test("the line comes from the whole tag, then the language, then English", () => {
  assert.equal(whereItWaits("pt-BR", "needs_you").line, LINES.needs_you["pt-BR"]);
  assert.equal(whereItWaits("pt-PT", "needs_you").line, LINES.needs_you.pt);
  assert.equal(whereItWaits("fr-CA", "needs_you").line, LINES.needs_you.fr);
  assert.equal(whereItWaits("zh-TW", "needs_you").line, LINES.needs_you["zh-Hant"]);
  assert.deepEqual(whereItWaits("sw", "needs_you"), { line: LINES.needs_you.en, own: false, lang: "en" });
  assert.equal(whereItWaits(undefined).line, LINES[WHERE].en);
});

test("a line in the person's language is read as written; English is said in their language", () => {
  assert.match(whereToSay("es", "needs_you"), /^say exactly, as written: "Te espera en «Te necesita», en tu teléfono\."$/);
  assert.match(whereToSay("sw", "needs_you"), /^say in the person's language: It's waiting for you in Needs you on your phone\.$/);
});

test("no line can close the voice's markup or its quote", () => {
  for (const p of Object.keys(LINES)) for (const [k, l] of Object.entries(LINES[p])) assert.doesNotMatch(l, /[<>"]/, `${p}.${k}`);
});
