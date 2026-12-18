import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AI_CONSENT_VERSION, aiConsentView, allowsPictures } from "../src/cloud/consent.js";
import { en } from "../src/cloud/words/en.js";
import { LANGUAGES, wordsIn, writtenIn } from "../src/cloud/words/index.js";

// The AI consent names Claude's maker and points to the subprocessors page for who runs it, so moving between the
// providers listed there needs no new consent; its words hold on the least protective of them (at most 30 days).
describe("the AI consent's words", () => {
  it("is version 5, the words that name Coach's approved reads, the text and pictures of websites, and what's never pictured", () => {
    expect(AI_CONSENT_VERSION).toBe("5");
    expect(wordsIn("en").ai_consent_lines[3]).toContain("what your connected apps return to Coach for the reads you approve and to a taf while it works");
    expect(wordsIn("en").ai_consent_lines[3]).toContain("the text and pictures of websites");
    expect(wordsIn("en").ai_consent_lines[4]).toContain("never pictured");
  });

  // A yes at an earlier version still given is shown the lines it agreed to, as written then, and what's new from there:
  // never another version's words as what the person said yes to.
  it("shows each earlier yes its own lines and its own what's new, and the current version none", () => {
    const w = wordsIn("en");
    const at = "2026-11-01T09:00:00.000Z";
    const v3 = aiConsentView({ at, version: "3" }, "en");
    expect(v3).toMatchObject({ given: true, given_version: "3", version: "5" });
    expect(v3.words.lines).toEqual(w.ai_consent_lines_v3);
    expect(v3.upgrade).toEqual({ whats_new: `${w.ai_consent_whats_new_v3} ${w.ai_consent_whats_new_v4}`, lines: w.ai_consent_lines });
    const v2 = aiConsentView({ at, version: "2" }, "en");
    expect(v2.words.lines).toEqual(w.ai_consent_lines_v2);
    expect(v2.upgrade?.whats_new).toBe(`${w.ai_consent_whats_new} ${w.ai_consent_whats_new_v4}`);
    // A yes at 4 is shown its own lines, and only what 5 names more clearly: Coach's approved reads.
    const v4 = aiConsentView({ at, version: "4" }, "en");
    expect(v4).toMatchObject({ given: true, given_version: "4", version: "5" });
    expect(v4.words.lines).toEqual(w.ai_consent_lines_v4);
    expect(v4.upgrade).toEqual({ whats_new: w.ai_consent_whats_new_v4, lines: w.ai_consent_lines });
    expect(w.ai_consent_lines_v4[3]).not.toContain("to Coach for the reads you approve");
    const v5 = aiConsentView({ at, version: "5" }, "en");
    expect(v5.words.lines).toEqual(w.ai_consent_lines);
    expect(v5).not.toHaveProperty("upgrade");
    expect(v5).not.toHaveProperty("given_version");
    // Version 3's lines are the ones people said yes to: pictures named, the text not.
    expect(w.ai_consent_lines_v3[3]).toContain("pictures of websites");
    expect(w.ai_consent_lines_v3[3]).not.toContain("the text and pictures");
    // A yes at 3, 4 or 5 lets pictures be taken; one at 2 never did.
    expect(["2", "3", "4", "5"].map((version) => allowsPictures({ at, version }))).toEqual([false, true, true, true]);
  });

  it("keeps versions 2, 3 and 4's lines in every language, shown to whoever said yes to them until they answer 5", () => {
    for (const lang of LANGUAGES) {
      const w = wordsIn(lang);
      expect(w.ai_consent_lines_v2, lang).toHaveLength(7);
      expect(w.ai_consent_lines_v3, lang).toHaveLength(7);
      expect(w.ai_consent_lines_v4, lang).toHaveLength(7);
      expect(w.ai_consent_whats_new, lang).not.toBe("");
      expect(w.ai_consent_whats_new_v3, lang).not.toBe("");
      expect(w.ai_consent_whats_new_v4, lang).not.toBe("");
      // Version 5 changes only what's sent: every other line is version 4's, word for word.
      expect(w.ai_consent_lines.filter((l, i) => i !== 3), lang).toEqual(w.ai_consent_lines_v4.filter((l, i) => i !== 3));
      expect(w.ai_consent_lines[3], lang).not.toBe(w.ai_consent_lines_v4[3]);
    }
    expect(wordsIn("en").ai_consent_lines_v2[3]).not.toContain("pictures");
  });

  it("has the same seven lines in every language, the maker named and the 30-day bound kept", () => {
    const en = wordsIn("en").ai_consent_lines;
    expect(en).toHaveLength(7);
    for (const lang of LANGUAGES) {
      const lines = wordsIn(lang).ai_consent_lines;
      expect(lines, lang).toHaveLength(7);
      expect(lines[0], lang).toContain("Anthropic");
      expect(lines[1], lang).toContain("Anthropic");
      expect(lines[5], lang).toMatch(/30/);
      expect(lines[5], lang).not.toMatch(/^Anthropic/);
    }
  });

  // Every language the apps ship asks in its own words: a partial language reads English where a line isn't written, and
  // the consent can't be one of those lines (the owner's ruling: every app language, 3 Dec).
  it("is written in every language, none reading English's", () => {
    const keys = Object.keys(en).filter((k) => k.startsWith("ai_consent_"));
    expect(keys.length).toBe(20);
    for (const lang of LANGUAGES.filter((l) => l !== "en")) {
      const own = writtenIn(lang) as Record<string, unknown>;
      expect(keys.filter((k) => own[k] === undefined), lang).toEqual([]);
      for (const k of keys) expect(JSON.stringify(own[k]), `${lang}.${k}`).not.toBe(JSON.stringify((en as Record<string, unknown>)[k]));
    }
  });
});

// Each earlier version's lines are what people said yes to, and a yes at that version is shown them as its own words. So
// they're pinned, in every language, as they were last served: a change to what a version says is a new version, never an
// edit of an earlier one. A version that becomes earlier (its lines move to ai_consent_lines_v<N>) is pinned here too.
describe("the AI consent's earlier versions", () => {
  const pinned = JSON.parse(readFileSync(new URL("./fixtures/ai-consent-earlier.json", import.meta.url), "utf8")) as
    { versions: Record<string, Record<string, string[]>> };
  const earlierKeys = Object.keys(en).filter((k) => /^ai_consent_lines_v\d+$/.test(k));

  it("pins every earlier version the words still keep, and only those", () => {
    expect(earlierKeys.map((k) => k.slice("ai_consent_lines_v".length)).sort()).toEqual(Object.keys(pinned.versions).sort());
    for (const v of Object.keys(pinned.versions)) expect(Number(v), v).toBeLessThan(Number(AI_CONSENT_VERSION));
  });

  it("keeps each earlier version's lines in every language exactly as pinned", () => {
    for (const [v, byLang] of Object.entries(pinned.versions)) {
      expect(Object.keys(byLang).sort(), `v${v}`).toEqual([...LANGUAGES].sort());
      for (const lang of LANGUAGES) {
        const served = (wordsIn(lang) as unknown as Record<string, unknown>)[`ai_consent_lines_v${v}`];
        expect(served, `v${v} ${lang}`).toEqual(byLang[lang]);
        expect(aiConsentView({ at: "2026-11-01T09:00:00.000Z", version: v }, lang).words.lines, `v${v} ${lang} shown`).toEqual(byLang[lang]);
      }
    }
  });
});

// A taf searches smartly, as itself: no line of tafs cloud's says the AI, a taf or anyone sees, searches or acts as a
// person does ("as you do", "as you would", "like a person"). The same phrases the app strings refuse.
describe("tafs cloud's English words", () => {
  const AS_YOU_WOULD = /\b(as|like|the way) (you would|you'd|a person|a human|a real person|you do)\b/i;
  const lines = (value: unknown): string[] =>
    typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(lines) : value && typeof value === "object" ? Object.values(value).flatMap(lines) : [];

  it("never compare the AI or a taf to a person", () => {
    const found = Object.entries(en).flatMap(([key, value]) => lines(value).filter((t) => AS_YOU_WOULD.test(t)).map((t) => `${key}: ${t}`));
    expect(found).toEqual([]);
    expect(en.ai_consent_whats_new).toContain("see how a page looks");
  });

  it("catches each phrase it refuses", () => {
    for (const planted of ["so it can see a page as you do", "It searches like a person.", "Give it a task, as you would the live Refunds.", "the way you'd do it"]) {
      expect(AS_YOU_WOULD.test(planted), planted).toBe(true);
    }
    expect(AS_YOU_WOULD.test("so it can see how a page looks")).toBe(false);
  });
});
