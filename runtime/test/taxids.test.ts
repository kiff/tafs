import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TAX_ID_FREE_MAX, TAX_IDS, taxIdOf } from "../src/cloud/taxids.js";

/** The table every app reads (vectors/tax-ids.json). */
const V = JSON.parse(readFileSync(new URL("../../vectors/tax-ids.json", import.meta.url), "utf8")) as {
  free: { max: number };
  countries: Record<string, { name: string; shape: string }>;
  cases: Array<{ country: string; id: string; ok: boolean; kept?: string }>;
};

describe("a company's tax id, by its invoice's country (taxids.ts)", () => {
  it("holds the table every app reads, country by country", () => {
    expect(Object.fromEntries(Object.entries(TAX_IDS).map(([c, t]) => [c, { name: t.name, shape: t.shape.source }]))).toEqual(V.countries);
    expect(TAX_ID_FREE_MAX).toBe(V.free.max);
  });

  for (const c of V.cases) {
    it(`${c.ok ? "takes" : "refuses"} ${JSON.stringify(c.id)} in ${c.country}`, () => {
      expect(taxIdOf(c.id, c.country)).toBe(c.ok ? (c.kept ?? c.id) : undefined);
    });
  }

  it("takes a country it doesn't list as typed, in any script, and its own direction kept", () => {
    expect(taxIdOf("TRN 100123456700003", "AE")).toBe("TRN 100123456700003");
    expect(taxIdOf("مست 12", "SA")).toBe("مست 12");
    expect(taxIdOf("12\u202e34", "SA")).toBeUndefined();
  });
});
