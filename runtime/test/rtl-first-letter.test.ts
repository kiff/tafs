import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { plural, wordsIn } from "../src/cloud/words/index.js";

// A paragraph takes its direction from its first strong letter, unless the app forces it. Digits are weak, so
// "1 يحتاجك." reads right to left, but a line that starts with "taf" or a figure and then "taf" is laid out left to right
// on a right-to-left screen. The Home headlines start with a word in their own language.
const RTL = ["ar", "he", "ur"] as const;
const firstLetter = (s: string): string | undefined => s.replace(/\{[^}]*\}/g, "").match(/\p{L}/u)?.[0];
const rightToLeft = (s: string): boolean => /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(firstLetter(s) ?? "");

describe("right-to-left Home headlines start with a right-to-left letter", () => {
  for (const lang of RTL) {
    it(`tafs cloud's ${lang} headlines`, () => {
      const w = wordsIn(lang);
      for (const n of [0, 1, 2, 3, 11, 100]) {
        for (const line of [w.home_working(n, plural(lang, n)), w.home_ready(n, plural(lang, n)), w.home_needs_you(n, plural(lang, n)), w.brief_rest_line(n, plural(lang, n))]) {
          expect(rightToLeft(line), `${lang} ${n}: ${line}`).toBe(true);
        }
      }
    });

    it(`the apps' ${lang} home.working`, () => {
      const home = JSON.parse(readFileSync(new URL(`../../app/strings/${lang}/home.json`, import.meta.url), "utf8")) as Record<string, unknown>;
      for (const [form, line] of Object.entries(home["home.working"] as Record<string, string>)) {
        expect(rightToLeft(line), `${lang} ${form}: ${line}`).toBe(true);
      }
    });
  }
});
