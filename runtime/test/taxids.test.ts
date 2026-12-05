import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TAX_ID_FREE_MAX, TAX_ID_SEPARATORS, TAX_IDS, taxIdOf, taxIdShaped } from "../src/cloud/taxids.js";

/** The one table tafs cloud, KIFF and the apps read (contracts/tax-ids.json). */
const doc = JSON.parse(readFileSync(new URL("../../contracts/tax-ids.json", import.meta.url), "utf8")) as {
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

  it("names a country's id only where the table gives it a pattern", () => {
    expect(taxIdShaped("us")).toBe("EIN");
    expect(taxIdShaped("SA")).toBeUndefined();
  });
});
