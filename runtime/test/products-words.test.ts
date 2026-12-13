import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { en } from "../src/cloud/words/en.js";
import { FULL_LANGUAGES, PARTIAL_LANGUAGES, WHOLE_PARTIAL_LANGUAGES, wordsIn } from "../src/cloud/words/index.js";

const STRINGS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "app", "strings");
const appLine = (lang: string, key = "commerce.picked_how"): string => {
  // pt-BR has no commerce.json of its own: it reads pt's, as the apps do.
  const dir = lang === "pt-BR" ? "pt" : lang;
  return (JSON.parse(readFileSync(join(STRINGS, dir, "commerce.json"), "utf8")) as Record<string, string>)[key];
};

// The products card's labels: tafs cloud's word, then the apps' key it carries byte for byte.
const CARD = [
  ["products_kind_label", "commerce.products"],
  ["products_lowest_found", "commerce.lowest_found"],
  ["products_shops_picked_from", "commerce.shops_picked_from"],
  ["products_prices_as_of", "commerce.prices_as_of"],
  ["products_ask_about_it", "commerce.ask_about_it"],
  ["products_search_again", "commerce.search_again"],
] as const;

describe("the products item's how line", () => {
  // tafs cloud serves the line as its own (by: "tafs"); the apps' catalog holds the same words. Byte for byte, in every
  // language, so the line the card shows never drifts from the one the words reviewer read.
  it("is the apps' commerce.picked_how in every language tafs cloud writes whole", () => {
    for (const lang of [...FULL_LANGUAGES, ...WHOLE_PARTIAL_LANGUAGES]) {
      const line = appLine(lang);
      expect(typeof line, lang).toBe("string");
      expect(wordsIn(lang).picked_how, lang).toBe(line);
    }
  });

  // A partial language's lines come most-seen first (PRIORITY_PREFIXES); until it has those, its other lines read
  // English, as every partial language's do, so the card's how line is English there too, never half-written.
  it("reads English in a partial language not yet written whole", () => {
    for (const lang of PARTIAL_LANGUAGES.filter((l) => !(WHOLE_PARTIAL_LANGUAGES as readonly string[]).includes(l))) {
      expect(wordsIn(lang).picked_how, lang).toBe(en.picked_how);
    }
  });

  it("carries the card's labels as the apps' commerce lines, and English where a language is not yet whole", () => {
    const whole = [...FULL_LANGUAGES, ...WHOLE_PARTIAL_LANGUAGES] as readonly string[];
    for (const lang of [...FULL_LANGUAGES, ...PARTIAL_LANGUAGES]) {
      for (const [word, key] of CARD) {
        const want = whole.includes(lang) ? appLine(lang, key) : en[word];
        expect(typeof want, `${lang} ${key}`).toBe("string");
        expect(wordsIn(lang)[word], `${lang} ${word}`).toBe(want);
      }
    }
  });
});
