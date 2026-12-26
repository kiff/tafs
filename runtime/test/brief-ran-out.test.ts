import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LANGUAGES, wordsIn } from "../src/cloud/words/index.js";

/** One of the apps' own words in Needs you, in one language: its title, or the label of a question that ran out. */
function appWord(lang: string, key: "needs_you.title" | "needs_you.ran_out.label"): string | undefined {
  try {
    const strings = JSON.parse(readFileSync(new URL(`../../app/strings/${lang}/needs_you.json`, import.meta.url), "utf8")) as Record<string, string>;
    return strings[key];
  } catch {
    return undefined;
  }
}

describe("the brief's line for questions that ran out", () => {
  it("names them by the apps' own label, with how many once, and says they stay a week in Needs you by its own name", () => {
    for (const lang of LANGUAGES) {
      const w = wordsIn(lang);
      // A language whose brief reads English's reads this line in English too, as the rest of its brief.
      const as = w.brief_coach_line === wordsIn("en").brief_coach_line && lang !== "en" ? "en" : lang;
      for (const n of [1, 2, 7]) {
        const line = w.brief_ran_out_line(n, new Intl.PluralRules(lang).select(n));
        expect(line.startsWith(appWord(as, "needs_you.ran_out.label")!), `${lang}: ${line}`).toBe(true);
        expect(line.includes(appWord(as, "needs_you.title")!), `${lang}: ${line}`).toBe(true);
        expect(line.split(String(n)).length - 1, `${lang} ${n}: ${line}`).toBe(1);
      }
    }
  });
});
