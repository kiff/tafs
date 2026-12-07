import { describe, expect, it } from "vitest";
import { FULL_LANGUAGES, WHOLE_PARTIAL_LANGUAGES, writtenIn, wordsIn } from "../src/cloud/words/index.js";

// A language written in full (or a whole partial one) says every line in its own words. A line left equal to English is
// a line nobody translated, unless it's a name or a word that language uses as it is: those are listed here, by
// language and key, each with its reason. A function is compared by what it writes for the same values.

// key → why it stays as English, and the languages where it does.
const KEPT: Record<string, { why: string; langs: string[] }> = {
  "alerts_answering_tafs": { why: "tafs is the product's name; this line is only the count and the name", langs: ["de", "fr", "es", "it", "pt", "nl", "pt-BR", "ar", "he", "ur"] },
  "brand.fields.links": { why: "Links is this language's word too", langs: ["de", "nl", "pt-BR"] },
  "brand.fields.logo": { why: "Logo is this language's word too", langs: ["de", "fr", "it", "nl", "pl", "et", "cs", "sk", "ro", "tr", "id", "vi"] },
  "brand.fields.signature": { why: "Signature is the French word too", langs: ["fr"] },
  "brand.slots.website": { why: "Website is this language's word too", langs: ["de", "nl"] },
  "brand.title": { why: "Brand is this language's word too", langs: ["it", "ro"] },
  "brief_later": { why: "Later is the Dutch word too", langs: ["nl"] },
  "cr_actions": { why: "actions is the French word too", langs: ["fr"] },
  "cr_company": { why: "Company is the plan's name, kept in every language (en.ts's cr_company)", langs: ["de", "fr", "es", "it", "pt", "nl", "pl", "pt-BR", "ko", "et", "lt", "lv", "cs", "sk", "sl", "hu", "ro", "bg", "hr", "tr", "id", "vi", "th", "zh-Hant", "ar", "he", "ur"] },
  "cr_credits": { why: "credits is the Dutch word too", langs: ["nl"] },
  "cr_runs": { why: "runs is the Dutch word too", langs: ["nl"] },
  "dial_app": { why: "App is this language's word too", langs: ["de", "fr", "es", "it", "pt", "nl", "pt-BR"] },
  "dial_open": { why: "Open is the Dutch word too", langs: ["nl"] },
  "dial_place_email": { why: "Email is this language's word too", langs: ["it", "pt", "pt-BR"] },
  "push_credits_title": { why: "Credits is this language's word too", langs: ["de", "nl"] },
  "setup_actions": { why: "actions is the French word too", langs: ["fr"] },
  "setup_notes": { why: "notes is the French word too", langs: ["fr"] },
  "sheet_details": { why: "Details is the German and Dutch word too", langs: ["de", "nl"] },
  "sheet_sha": { why: "SHA-256 is the hash's name", langs: ["de", "fr", "es", "it", "pt", "nl", "pl", "pt-BR", "ko", "ja", "et", "lt", "lv", "cs", "sk", "sl", "hu", "ro", "bg", "hr", "tr", "id", "vi", "th", "zh-Hant", "he", "ur"] },
  "waiting_hours": { why: "h is how this language abbreviates hours too", langs: ["de", "fr", "es", "it", "pt", "pt-BR", "et", "lv", "cs", "sk", "sl", "ro", "hr"] },
  "waiting_minutes": { why: "min is how this language abbreviates minutes too", langs: ["de", "fr", "es", "it", "pt", "nl", "pl", "pt-BR", "et", "lv", "cs", "sk", "sl", "ro", "hr"] },
};
const SAME_AS_ENGLISH: Record<string, Record<string, string>> = {};
for (const [key, { why, langs }] of Object.entries(KEPT)) for (const lang of langs) (SAME_AS_ENGLISH[lang] ??= {})[key] = why;

const PROBES: unknown[][] = [["Ana", "Rae", "Lena", "Mia"], [3, 3, 3, 3], [1, 1, 1, 1]];

function rendered(value: unknown, args: unknown[]): string | undefined {
  if (typeof value === "string") return value;
  if (typeof value !== "function") return undefined;
  try {
    const out = (value as (...a: unknown[]) => unknown)(...args);
    return typeof out === "string" ? out : JSON.stringify(out);
  } catch {
    return undefined;
  }
}

/** Every place a language's own line equals English's, by key path. */
export function leftInEnglish(own: unknown, english: unknown, path = ""): string[] {
  if (own === undefined || english === undefined || own === null) return [];
  if (typeof own === "object" && typeof english === "object") {
    return Object.keys(own as object).flatMap((k) =>
      leftInEnglish((own as Record<string, unknown>)[k], (english as Record<string, unknown>)[k], path ? `${path}.${k}` : k));
  }
  if (typeof own === "string" || typeof own === "function") {
    for (const args of PROBES) {
      const mine = rendered(own, args);
      const theirs = rendered(english, args);
      if (mine === undefined || theirs === undefined) continue;
      // A line that only shows its values ("Ana…", "3%") has no words of its own to translate.
      const words = args.reduce<string>((text, value) => text.split(String(value)).join(""), mine);
      return mine === theirs && /\p{L}/u.test(words) ? [path] : [];
    }
  }
  return [];
}

describe("a translated catalog leaves no line in English", () => {
  const english = wordsIn("en");
  for (const lang of [...FULL_LANGUAGES, ...WHOLE_PARTIAL_LANGUAGES].filter((l) => l !== "en")) {
    it(`${lang} says each line in its own words`, () => {
      const allowed = SAME_AS_ENGLISH[lang] ?? {};
      const left = leftInEnglish(writtenIn(lang), english).filter((k) => !(k in allowed));
      expect(left, `${lang}: write these in ${lang}, or list them in SAME_AS_ENGLISH with the reason`).toEqual([]);
    });
  }
  it("lists only lines that are still the same as English", () => {
    const stale = Object.entries(SAME_AS_ENGLISH).flatMap(([lang, keys]) => {
      const left = new Set(leftInEnglish(writtenIn(lang as never), english));
      return Object.keys(keys).filter((k) => !left.has(k)).map((k) => `${lang} ${k}`);
    });
    expect(stale).toEqual([]);
  });
});
