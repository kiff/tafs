// The language and direction the panel and the bar take: the catalog served, and that language's own direction from CLDR.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { wordsLanguage, direction } from "../src/direction.js";

test("a language's direction is CLDR's: Arabic, Hebrew and Urdu right to left, the rest left to right", () => {
  for (const tag of ["ar", "he", "ur"]) assert.equal(direction(tag), "rtl", tag);
  for (const tag of ["en", "fr", "pt-BR", "zh-Hant", "sr-Latn", "ja"]) assert.equal(direction(tag), "ltr", tag);
  assert.equal(direction("not a tag"), "ltr", "a tag the browser can't read");
});

test("the words' language is the catalog's own line, English when there's none", () => {
  assert.equal(wordsLanguage((name) => (name === "catalog_lang" ? "ar" : "")), "ar");
  assert.equal(wordsLanguage(() => ""), "en");
});

test("every catalog names its own language, so an unshipped language's English fallback reads left to right", () => {
  const root = new URL("../_locales/", import.meta.url);
  const tags = readdirSync(root).map((folder) => JSON.parse(readFileSync(new URL(`${folder}/messages.json`, root), "utf8")).catalog_lang?.message);
  assert.ok(tags.every(Boolean), "each catalog has catalog_lang");
  assert.equal(JSON.parse(readFileSync(new URL("en/messages.json", root), "utf8")).catalog_lang.message, "en");
  // Only the right-to-left languages the extension ships read right to left; Persian isn't shipped, so it gets English.
  assert.deepEqual(tags.filter((t) => direction(t) === "rtl").sort(), ["ar", "he", "ur"]);
});
