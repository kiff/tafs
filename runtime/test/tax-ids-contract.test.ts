import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// contracts/tax-ids.json: a company's tax id by its invoice country, one table that tafs cloud, KIFF and the desktop apps
// read. Written by hand as data; this reader keeps its promises true as it changes.
const doc = JSON.parse(readFileSync(new URL("../../contracts/tax-ids.json", import.meta.url), "utf8")) as {
  about: string[];
  separators: string;
  countries: { country: string; name: string | null; pattern: string | null; fits?: string; doesnt?: string }[];
};

/** A character as the table reads it, as its "about" says: full-width forms and the ideographic space as ASCII,
 * Arabic-Indic digits as 0 to 9. */
const ascii = (ch: string) => {
  const c = ch.codePointAt(0)!;
  if (c >= 0xff01 && c <= 0xff5e) return String.fromCodePoint(c - 0xfee0);
  if (c === 0x3000) return " ";
  if (c >= 0x0660 && c <= 0x0669) return String.fromCodePoint(c - 0x0660 + 0x30);
  if (c >= 0x06f0 && c <= 0x06f9) return String.fromCodePoint(c - 0x06f0 + 0x30);
  return ch;
};

/** The id as the table matches it: trimmed, read as ASCII where it can be, its separators left out, its letters
 * upper-cased as in English (never the device's language, where a Turkish `i` would become `İ`). */
const bare = (id: string) =>
  [...id.trim()]
    .map(ascii)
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

  it("leaves out the dashes and spaces phones and PDFs put in, and says so in its about", () => {
    for (const ch of " \u00a0\u202f\u2009.-\u2010\u2011\u2012\u2013\u2212/") expect(doc.separators, `U+${ch.codePointAt(0)!.toString(16)}`).toContain(ch);
    expect(doc.about.join(" ")).toContain("full-width forms");
    expect(doc.about.join(" ")).toContain("Arabic-Indic digits");
  });

  // "no real company's number": the examples the apps may show fail the checksums of the ids that have a public one.
  it("gives no example that passes its country's public checksum (Australia's ABN, India's GSTIN)", () => {
    const au = doc.countries.find((c) => c.country === "AU")!.fits!.replace(/\D/g, "");
    const w = [10, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
    const abn = [...au].reduce((t, d, i) => t + (Number(d) - (i === 0 ? 1 : 0)) * w[i]!, 0);
    expect(abn % 89).not.toBe(0);
    const gst = doc.countries.find((c) => c.country === "IN")!.fits!;
    const cs = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const t = [...gst.slice(0, 14)].reduce((s, ch, i) => {
      const v = cs.indexOf(ch) * (i % 2 ? 2 : 1);
      return s + Math.floor(v / 36) + (v % 36);
    }, 0);
    expect(cs[(36 - (t % 36)) % 36]).not.toBe(gst[14]);
  });

  it("keeps a country with no business tax id apart from one whose shape isn't known", () => {
    for (const c of doc.countries) if (c.name === null) expect(c.pattern, c.country).toBeNull();
  });
});
