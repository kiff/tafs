import { describe, expect, it } from "vitest";
import { STEP_PUSH_WORDS, stepPushLine } from "../src/cloud/step-push-words.js";
import { FULL_LANGUAGES, WHOLE_PARTIAL_LANGUAGES } from "../src/cloud/words/index.js";

// A step's push says a fixed line in the person's own language: every full language and each partial one written in
// full has its own two lines, never English's, and neither carries a slot for the taf's words.
describe("a step's push line", () => {
  it("is each language's own, the first push and the reminder", () => {
    for (const lang of [...FULL_LANGUAGES, ...WHOLE_PARTIAL_LANGUAGES]) {
      const w = STEP_PUSH_WORDS[lang];
      expect(w, lang).toBeDefined();
      expect(w!.line.trim().length, lang).toBeGreaterThan(0);
      expect(w!.reminder.trim().length, lang).toBeGreaterThan(0);
      expect(w!.line, lang).not.toBe(w!.reminder);
      if (lang !== "en") {
        expect(w!.line, lang).not.toBe(STEP_PUSH_WORDS.en!.line);
        expect(w!.reminder, lang).not.toBe(STEP_PUSH_WORDS.en!.reminder);
      }
      for (const line of [w!.line, w!.reminder]) expect(line, lang).not.toMatch(/[{}$]/);
    }
  });

  it("says English's for a partial language still being written", () => {
    expect(stepPushLine("el", false)).toBe(STEP_PUSH_WORDS.en!.line);
    expect(stepPushLine("de", true)).toBe("Dein Schritt wartet noch.");
  });
});
