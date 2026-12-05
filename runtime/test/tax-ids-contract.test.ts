import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// contracts/tax-ids.json: a company's tax id by its invoice country, one table that tafs cloud, KIFF and the desktop apps
// read. Written by hand as data; this reader keeps its promises true as it changes.
const doc = JSON.parse(readFileSync(new URL("../../contracts/tax-ids.json", import.meta.url), "utf8")) as {
  separators: string;
  countries: { country: string; name: string | null; pattern: string | null; fits?: string; doesnt?: string }[];
};

/** The id as the table matches it: trimmed, its separators left out, its letters upper-cased as in English (never the
 * device's language, where a Turkish `i` would become `İ`). */
const bare = (id: string) =>
  [...id.trim()]
    .filter((c) => !doc.separators.includes(c))
    .join("")
    .toLocaleUpperCase("en");
const fits = (pattern: string, id: string) => new RegExp(`^(?:${pattern})$`, "u").test(bare(id));

describe("the tax id table", () => {
  it("lists each country once, by its ISO code", () => {
    const codes = doc.countries.map((c) => c.country);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(c).toMatch(/^[A-Z]{2}$/);
  });

  it("writes every pattern in the part every reader's dialect reads the same: no \\d, no look-around, no flags", () => {
    for (const c of doc.countries) {
      if (c.pattern === null) continue;
      expect(c.pattern, c.country).toMatch(/^[A-Z0-9&Ñ[\]{}()|?+*,\-]+$/u);
      expect(c.pattern, c.country).not.toMatch(/\\/);
    }
  });

  it("puts every pattern's alternatives inside its own group, so `^` + pattern + `$` anchors each of them", () => {
    for (const c of doc.countries) {
      if (c.pattern === null) continue;
      let depth = 0;
      let inSet = false;
      for (const ch of c.pattern) {
        if (inSet) inSet = ch !== "]";
        else if (ch === "[") inSet = true;
        else if (ch === "(") depth++;
        else if (ch === ")") depth--;
        else if (ch === "|") expect(depth, `${c.country} ${c.pattern}`).toBeGreaterThan(0);
      }
      const plain = new RegExp(`^${c.pattern}$`, "u");
      expect(plain.test(bare(c.fits!)), c.country).toBe(true);
      expect(plain.test(bare(c.doesnt!)), c.country).toBe(false);
    }
  });

  it("reads an id typed in small letters as the same id", () => {
    const de = doc.countries.find((c) => c.country === "DE")!;
    expect(fits(de.pattern!, "de 123 456 789")).toBe(true);
    const mx = doc.countries.find((c) => c.country === "MX")!;
    expect(fits(mx.pattern!, mx.fits!.toLowerCase())).toBe(true);
  });

  it("fits each country's own example, and refuses the one that doesn't fit", () => {
    for (const c of doc.countries) {
      if (c.pattern === null) {
        expect(c.fits, c.country).toBeUndefined();
        continue;
      }
      expect(fits(c.pattern, c.fits!), `${c.country} ${c.fits}`).toBe(true);
      expect(fits(c.pattern, c.doesnt!), `${c.country} ${c.doesnt}`).toBe(false);
    }
  });

  it("keeps a country with no business tax id apart from one whose shape isn't known", () => {
    for (const c of doc.countries) if (c.name === null) expect(c.pattern, c.country).toBeNull();
  });
});
