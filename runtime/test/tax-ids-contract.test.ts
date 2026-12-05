import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// contracts/tax-ids.json: a company's tax id by its invoice country, one table that tafs cloud, KIFF and the desktop apps
// read. Written by hand as data; this reader keeps its promises true as it changes.
const doc = JSON.parse(readFileSync(new URL("../../contracts/tax-ids.json", import.meta.url), "utf8")) as {
  separators: string;
  countries: { country: string; name: string | null; pattern: string | null; fits?: string; doesnt?: string }[];
};

/** The id as the table matches it: trimmed, its separators left out. */
const bare = (id: string) => [...id.trim()].filter((c) => !doc.separators.includes(c)).join("");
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
