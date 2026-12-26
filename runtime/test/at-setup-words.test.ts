import { describe, expect, it } from "vitest";
import { hasOwnWords, wordsIn } from "../src/cloud/words/index.js";
import type { Lang } from "../src/cloud/words/en.js";

// A taf that also works once as soon as it's set up says so on its card, after the hour's own line, and what that first
// run works on stands after a colon in the words its person or Coach gave, never translated (knob.ts, approval.ts).
const LANGS = [
  "en", "ar", "az", "bg", "bn", "ca", "cs", "de", "el", "es", "et", "fr", "he", "hi", "hr", "hu", "hy", "id", "it", "ja", "ka",
  "km", "ko", "lo", "lt", "lv", "mk", "mn", "ne", "nl", "pl", "pt-BR", "pt", "ro", "sk", "sl", "sq", "sr-Latn", "th", "tk", "tr",
  "ur", "vi", "zh-Hant",
] as const satisfies readonly Lang[];

describe("once as soon as it's set up", () => {
  it.each([...LANGS])("%s says it in its own words, with what the run works on once", (lang) => {
    expect(hasOwnWords(lang, "dial_at_setup")).toBe(true);
    const line = wordsIn(lang).dial_at_setup("«ON»");
    expect(line.split("«ON»")).toHaveLength(2);
    expect(line.endsWith("«ON»")).toBe(true);
    if (lang !== "en") expect(line).not.toMatch(/\b(Once|set up)\b/);
  });
});
