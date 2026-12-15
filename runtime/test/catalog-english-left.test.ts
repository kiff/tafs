import { describe, expect, it } from "vitest";
import { FULL_LANGUAGES, WHOLE_PARTIAL_LANGUAGES, writtenIn, wordsIn } from "../src/cloud/words/index.js";

// A language written in full (or a whole partial one) says every line in its own words. A line left equal to English is
// a line nobody translated, unless it's a name or a word that language uses as it is: those are listed here, by
// language and key, each with its reason. A function is compared by what it writes for the same values, in each plural category
// of the language, with each side given its own category for the same number.

// key → why it stays as English, and the languages where it does.
const KEPT: Record<string, { why: string; langs: string[] }> = {
  "alerts_answering_tafs": { why: "taf is the product's noun; this line is only the count and the noun (\"1 taf\" in its one form)", langs: ["de", "fr", "es", "it", "pt", "nl", "pt-BR", "ar", "he", "ur", "pl", "et", "lt", "lv", "cs", "sk", "sl", "hu", "ro", "bg", "hr", "tr", "id", "vi", "th"] },
  "brand.fields.links": { why: "Links is this language's word too", langs: ["de", "nl", "pt-BR"] },
  "brand.fields.logo": { why: "Logo is this language's word too", langs: ["de", "fr", "it", "nl", "pl", "et", "cs", "sk", "ro", "tr", "id", "vi"] },
  "brand.fields.signature": { why: "Signature is the French word too", langs: ["fr"] },
  "brand.slots.website": { why: "Website is this language's word too", langs: ["de", "nl"] },
  "brand.title": { why: "Brand is this language's word too", langs: ["it", "ro"] },
  "brief_later": { why: "Later is the Dutch word too", langs: ["nl"] },
  "cr_actions": { why: "actions is the French word too", langs: ["fr"] },
  "cr_company": { why: "Company is the plan's name, kept in every language (en.ts's cr_company)", langs: ["de", "fr", "es", "it", "pt", "nl", "pl", "pt-BR", "ko", "et", "lt", "lv", "cs", "sk", "sl", "hu", "ro", "bg", "hr", "tr", "id", "vi", "th", "zh-Hant", "ar", "he", "ur"] },
  "cr_credits": { why: "credits is the Dutch word too, and credit the Romanian one form", langs: ["nl", "ro"] },
  "cr_runs": { why: "runs is the Dutch word too", langs: ["nl"] },
  "act_section_runs": { why: "Runs is the Dutch word too", langs: ["nl"] },
  "dial_app": { why: "App is this language's word too", langs: ["de", "fr", "es", "it", "pt", "nl", "pt-BR"] },
  "dial_open": { why: "Open is the Dutch word too", langs: ["nl"] },
  "dial_place_email": { why: "Email is this language's word too", langs: ["it", "pt", "pt-BR"] },
  "held_send_ok": { why: "OK is this language's word too", langs: ["de", "fr", "it", "pt", "nl", "pl", "pt-BR", "ja", "et", "cs", "sk", "hu", "ro", "id", "vi"] },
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

const NAMES = ["Ana", "Rae", "Lena", "Mia"];
// Whole numbers to find each plural category by, with a million for the categories only it reaches (fr "many").
const COUNTS = [...Array.from({ length: 201 }, (_, i) => i), 1_000_000];

const samplesCache = new Map<string, number[]>();
/**
 * The numbers a line is compared on: 0 to 20, where English and the language can put the same number in different forms
 * (French says 0 in its one form, English in its other), and the first number of each of [lang]'s other categories.
 */
function samples(lang: string): number[] {
  let out = samplesCache.get(lang);
  if (!out) {
    const rules = new Intl.PluralRules(lang);
    const picked = new Set(COUNTS.slice(0, 21));
    const seen = new Set([...picked].map((n) => rules.select(n)));
    for (const n of COUNTS) if (!seen.has(rules.select(n))) { seen.add(rules.select(n)); picked.add(n); }
    out = [...picked];
    samplesCache.set(lang, out);
  }
  return out;
}

/**
 * The argument lists a line is compared on, each a pair: what the language's own line gets, and what English's gets.
 * Names; then each plural category's number, with each side's own category for it (Intl.PluralRules) put in turn at each
 * place a form can take, since a line's form isn't always its second argument.
 */
function probes(lang: string, arity: number): [unknown[], unknown[]][] {
  const size = Math.max(arity, 1);
  const out: [unknown[], unknown[]][] = [];
  const names = Array.from({ length: size }, (_, i) => NAMES[i % NAMES.length]);
  out.push([names, names]);
  const ownRules = new Intl.PluralRules(lang);
  const enRules = new Intl.PluralRules("en");
  for (const n of samples(lang)) {
    const plain = Array(size).fill(n);
    out.push([plain, plain]);
    for (let at = 0; at < size; at++) {
      const mine = [...plain];
      const theirs = [...plain];
      mine[at] = ownRules.select(n);
      theirs[at] = enRules.select(n);
      out.push([mine, theirs]);
    }
  }
  return out;
}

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

/** Every place [lang]'s own line equals English's, by key path. A function is compared on every probe, not the first. */
export function leftInEnglish(own: unknown, english: unknown, lang: string, path = ""): string[] {
  if (own === undefined || english === undefined || own === null) return [];
  if (typeof own === "object" && typeof english === "object") {
    return Object.keys(own as object).flatMap((k) =>
      leftInEnglish((own as Record<string, unknown>)[k], (english as Record<string, unknown>)[k], lang, path ? `${path}.${k}` : k));
  }
  if (typeof own === "string" || typeof own === "function") {
    const arity = Math.max(typeof own === "function" ? own.length : 0, typeof english === "function" ? english.length : 0);
    for (const [mineArgs, theirArgs] of probes(lang, arity)) {
      const mine = rendered(own, mineArgs);
      const theirs = rendered(english, theirArgs);
      if (mine === undefined || theirs === undefined || mine !== theirs) continue;
      // A line that only shows its values ("Ana…", "3%", a name lowercased) has no words of its own to translate.
      const values = [...mineArgs, ...theirArgs].flatMap((v) => [String(v), String(v).toLowerCase()]);
      const words = values.reduce<string>((text, value) => text.split(value).join(""), mine);
      if (/\p{L}/u.test(words)) return [path];
    }
  }
  return [];
}

describe("a translated catalog leaves no line in English", () => {
  const english = wordsIn("en");
  // Each language's lines left in English, worked out once and shared by both checks below.
  const leftCache = new Map<string, string[]>();
  const leftIn = (lang: string): string[] => {
    let left = leftCache.get(lang);
    if (!left) leftCache.set(lang, (left = leftInEnglish(writtenIn(lang as never), english, lang)));
    return left;
  };
  for (const lang of [...FULL_LANGUAGES, ...WHOLE_PARTIAL_LANGUAGES].filter((l) => l !== "en")) {
    it(`${lang} says each line in its own words`, () => {
      const allowed = SAME_AS_ENGLISH[lang] ?? {};
      const left = leftIn(lang).filter((k) => !(k in allowed));
      expect(left, `${lang}: write these in ${lang}, or list them in SAME_AS_ENGLISH with the reason`).toEqual([]);
    });
  }
  it("lists only lines that are still the same as English", () => {
    const stale = Object.entries(SAME_AS_ENGLISH).flatMap(([lang, keys]) => {
      const left = new Set(leftIn(lang));
      return Object.keys(keys).filter((k) => !left.has(k)).map((k) => `${lang} ${k}`);
    });
    expect(stale).toEqual([]);
    // Run on its own (-t), it works out every listed language itself, so it gets more than vitest's 5 s.
  }, 20_000);
});
