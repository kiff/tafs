import { describe, expect, it } from "vitest";
import { wordsIn } from "../src/cloud/words/index.js";

// Needs you's row for a taf with several replies waiting: in every language with the line, the taf is named once and the
// count stands once (Arabic and Hebrew say two by the word alone), for a count of each plural form.
const LANGS = ["ar", "bg", "cs", "de", "en", "es", "et", "fr", "he", "hr", "hu", "id", "it", "ja", "ko", "lt", "lv", "nl", "pl", "pt-BR", "pt", "ro", "sk", "sl", "th", "tr", "ur", "vi", "zh-Hant"];
const COUNTS = [2, 3, 4, 5, 10, 11, 21, 22, 25, 100, 102];

describe("several replies wait", () => {
  for (const lang of LANGS) {
    it(lang, () => {
      const w = wordsIn(lang);
      const rules = new Intl.PluralRules(lang);
      for (const n of COUNTS) {
        const form = rules.select(n);
        const line = w.door_replies_waiting(n, form, "Rae");
        expect(line.split("Rae").length - 1, `${lang} ${n}`).toBe(1);
        const counted = line.split(String(n)).length - 1;
        if ((lang === "ar" || lang === "he") && form === "two") expect(counted, `${lang} ${n}`).toBe(0);
        else expect(counted, `${lang} ${n}`).toBe(1);
        expect(line).not.toMatch(/undefined|\$\{/);
      }
    });
  }
});
