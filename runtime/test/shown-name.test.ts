import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { companyNameOf, shownNameOf } from "../src/cloud/kiff.js";

// The account's shown name is quoted at the top of messages to people outside the account: tafs cloud checks what KIFF
// sends again, the same way KIFF does, so a name a reader can't see all of is never written.
describe("shownNameOf", () => {
  it("keeps a plain one-line name, trimmed", () => {
    for (const [v, want] of [["  Ana Lopez ", "Ana Lopez"], ["Stripe (EU)", "Stripe (EU)"], ["\u05DE\u05E8\u05D9\u05D4", "\u05DE\u05E8\u05D9\u05D4"],
      ["\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645", "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645"], ["\u2764\uFE0F", "\u2764\uFE0F"], ["\u845B\u{E0100}", "\u845B\u{E0100}"], ["\u0915\u094D\u200D\u0937", "\u0915\u094D\u200D\u0937"], ["a".repeat(80), "a".repeat(80)]]) {
      expect(shownNameOf(v)).toBe(want);
    }
  });

  it("drops anything else: hidden characters, controls, separators, blanks, too long, not a string", () => {
    // By code point: direction marks, zero-width space, BOM, word joiner, soft hyphen, a tag character, Hangul fillers,
    // the combining grapheme joiner, controls and the line separator.
    for (const cp of [0x202e, 0x2066, 0x061c, 0x200b, 0xfeff, 0x2060, 0x00ad, 0xe0041, 0x115f, 0x3164, 0xffa0, 0x034f, 0x0a, 0x7f, 0x2028, 0x17b4, 0x17b5, 0xfff0, 0xfff8, 0xe0000, 0xe0fff]) {
      expect(shownNameOf(`Ana${String.fromCodePoint(cp)}Lopez`)).toBeUndefined();
    }
    // 80 four-byte characters fit KIFF's cap but not the AI line: no name, so the company comes next.
    expect(shownNameOf(String.fromCodePoint(0x20000).repeat(80))).toBeUndefined();
    expect(shownNameOf(String.fromCodePoint(0x20000).repeat(48))).toBe(String.fromCodePoint(0x20000).repeat(48)); // 192 bytes, within WRITES_FOR_MAX_BYTES (195)
    for (const v of ["", "   ", "\u200D", "\uFE0F", "\u0301\u0301", "\u2800", "a".repeat(81), 42, undefined, null]) {
      expect(shownNameOf(v)).toBeUndefined();
    }
  });

  it("is never an address, in any width, and nor is a company's name", () => {
    for (const v of ["ana@example.com", " Ana <ana@example.com> ", "ana\uFF20example\uFF0Ecom", "ana@example\u3002com"]) {
      expect(shownNameOf(v), v).toBeUndefined();
      expect(companyNameOf("company", v), v).toBeUndefined();
    }
    for (const v of ["Caf\u00E9 @ Home", "@nordfold", "Mr. Fix @ Work Co."]) {
      expect(shownNameOf(v), v).toBe(v);
      expect(companyNameOf("company", v), v).toBe(v);
    }
  });
});

describe("companyNameOf", () => {
  it("is the name somebody gave a company account, and never KIFF's label for one that nobody named", () => {
    expect(companyNameOf("company", " Kiff  Agents O\u00DC ")).toBe("Kiff Agents O\u00DC");
    for (const [kind, name] of [["company", undefined], ["company", "Unnamed account"], ["personal", "Ana Lopez"], [undefined, "Acme"]] as const) {
      expect(companyNameOf(kind, name)).toBeUndefined();
    }
  });
});

// vectors/shown-name.json: the same rule as cases KIFF's tenant.ParseShownName reads too, from a byte-for-byte copy in kiff/cloud.
const vector = JSON.parse(readFileSync(new URL("../../vectors/shown-name.json", import.meta.url), "utf8")) as {
  cases: { id: string; in: string; shown: string | null }[];
};

describe("a shown name, as KIFF keeps it (vectors/shown-name.json)", () => {
  it.each(vector.cases.map((c) => [c.id, c] as const))("%s", (_, c) => {
    expect(shownNameOf(c.in) ?? null).toBe(c.shown);
  });

  it("has each id once", () => {
    const ids = vector.cases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
