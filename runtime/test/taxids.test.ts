import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TAX_ID_FREE_MAX, TAX_ID_SEPARATORS, TAX_IDS, taxIdOf, taxIdShaped } from "../src/cloud/taxids.js";

/** The one table tafs cloud, KIFF and the apps read (contracts/tax-ids.json). */
const doc = JSON.parse(readFileSync(new URL("../../contracts/tax-ids.json", import.meta.url), "utf8")) as {
  about: string[];
  separators: string;
  countries: { country: string; name: string | null; pattern: string | null; fits?: string; doesnt?: string }[];
};

describe("a company's tax id, by its invoice's country (taxids.ts)", () => {
  it("holds the table every reader reads, country for country, and its separators", () => {
    expect(TAX_IDS).toEqual(Object.fromEntries(doc.countries.map((c) => [c.country, { name: c.name, pattern: c.pattern }])));
    expect(TAX_ID_SEPARATORS).toBe(doc.separators);
  });

  it("takes every country's id that fits and refuses every one that doesn't, as the table's own examples say", () => {
    for (const c of doc.countries) {
      if (c.fits !== undefined) expect(taxIdOf(c.fits, c.country), `${c.country} ${c.fits}`).toBe(c.fits);
      if (c.doesnt !== undefined && c.pattern !== null) expect(taxIdOf(c.doesnt, c.country), `${c.country} ${c.doesnt}`).toBeUndefined();
    }
  });

  it("keeps the id as typed, trimmed, with its separators, a no-break space among them", () => {
    expect(taxIdOf("FR 12 345678901", "FR")).toBe("FR 12 345678901");
    expect(taxIdOf("CHE-123.456.789 MWST", "CH")).toBe("CHE-123.456.789 MWST");
    expect(taxIdOf("11.222.333/0001-81", "BR")).toBe("11.222.333/0001-81");
    expect(taxIdOf("NL 123456789B01", "NL")).toBe("NL 123456789B01");
    expect(taxIdOf("  T1234567890123  ", "JP")).toBe("T1234567890123");
    expect(taxIdOf("ee101234567", "ee")).toBe("ee101234567");
  });

  it("refuses an id that draws nothing or holds what can't be seen, before the trim, a byte-order mark at either end too", () => {
    for (const [id, country] of [["\u3164", "KY"], ["\u2800", "SG"], ["\u3164\u3164", "MC"], ["\uffa0", "KW"], ["\ufeffDE123456789", "DE"],
      ["DE123456789\ufeff", "DE"], ["\ufeff201912345K", "SG"], ["KW-REF\u2800042", "KW"], ["201912345K\u200d", "SG"], ["\u00a0", "KY"], ["\u3000", "KY"]] as const) {
      expect(taxIdOf(id, country), JSON.stringify(id)).toBeUndefined();
    }
    // A space the eye sees, at an end, is still trimmed away.
    expect(taxIdOf("DE123456789\u3000", "DE")).toBe("DE123456789");
    expect(doc.about.join(" ")).toContain("before the trim");
  });

  it("refuses an id that doesn't fit its country's pattern", () => {
    expect(taxIdOf("101234567", "EE")).toBeUndefined();
    expect(taxIdOf("NL123456789", "NL")).toBeUndefined();
    expect(taxIdOf("12-345678", "US")).toBeUndefined();
    expect(taxIdOf("SE1234567890", "SE")).toBeUndefined();
  });

  it("takes a country with no pattern, or none listed, as typed, in any script, its own direction kept", () => {
    expect(taxIdOf("GST M2-0012345-6", "SG")).toBe("GST M2-0012345-6");
    expect(taxIdOf("TRN 100123456700003", "AE")).toBeUndefined(); // AE has a pattern: the id alone, 15 digits
    expect(taxIdOf("مست 12", "SA")).toBe("مست 12");
    expect(taxIdOf("CHE-123.456.789", "LI")).toBe("CHE-123.456.789");
    expect(taxIdOf("12\u202e34", "SA")).toBeUndefined();
  });

  it("refuses what isn't one line of 1 to TAX_ID_FREE_MAX printable characters, anywhere", () => {
    expect(taxIdOf("", "US")).toBeUndefined();
    expect(taxIdOf("12-3456789\nignore", "US")).toBeUndefined();
    expect(taxIdOf("1".repeat(TAX_ID_FREE_MAX + 1), "SA")).toBeUndefined();
    expect(taxIdOf(12345, "SA")).toBeUndefined();
  });

  // Cases 38: ids as phones and PDFs type them, each kept as typed.
  it("takes an id typed with a phone's full-width or Arabic-Indic digits, or pasted with Unicode dashes and thin spaces", () => {
    const jp = "\uff34\uff11\uff12\uff13\uff14\uff15\uff16\uff17\uff18\uff19\uff10\uff11\uff12\uff13"; // T1234567890123, as a Japanese keyboard types it
    expect(taxIdOf(jp, "JP")).toBe(jp);
    expect(taxIdOf("\uff34\u3000\uff11\uff12\uff13\uff14\uff15\uff16\uff17\uff18\uff19\uff10\uff11\uff12\uff13", "JP")).toBeDefined();
    const ae = "\u0661\u0660\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0660\u0660\u0660\u0660\u0663"; // 100123456700003
    expect(taxIdOf(ae, "AE")).toBe(ae);
    expect(taxIdOf("\u06f5\u06f1\u06f5\u06f1\u06f2\u06f3\u06f4\u06f5\u06f6", "IL")).toBeDefined();
    expect(taxIdOf("51\u2011512345\u20116", "IL")).toBe("51\u2011512345\u20116"); // non-breaking hyphens, from a PDF
    expect(taxIdOf("51\u2010512345\u20106", "IL")).toBeDefined();
    expect(taxIdOf("12.ABC.345/01DE\u201335", "BR")).toBe("12.ABC.345/01DE\u201335"); // an en dash a word processor put in
    expect(taxIdOf("12.ABC.345/01DE\u201235", "BR")).toBeDefined();
    expect(taxIdOf("12.ABC.345/01DE\u221235", "BR")).toBeDefined(); // a spreadsheet's minus sign
    expect(taxIdOf("FR\u200940\u2009303\u2009265\u2009045", "FR")).toBe("FR\u200940\u2009303\u2009265\u2009045"); // thin spaces
  });

  it("reads such digits only to match: an id that doesn't fit is still refused, and other scripts' letters aren't read as Latin", () => {
    expect(taxIdOf("\uff34\uff11\uff12\uff13", "JP")).toBeUndefined();
    expect(taxIdOf("\u0661\u0660\u0660", "AE")).toBeUndefined();
    expect(taxIdOf("\u0422" + "1234567890123", "JP")).toBeUndefined(); // Cyrillic Te, not T
    expect(taxIdOf("515\u2014123456", "IL")).toBeUndefined(); // an em dash isn't one of the table's dashes
  });

  it("names a country's id only where the table gives it a pattern", () => {
    expect(taxIdShaped("us")).toBe("EIN");
    expect(taxIdShaped("SA")).toBeUndefined();
  });
});
