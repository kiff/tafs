// vectors/currency-digits.json: a currency's minor digits, from ISO 4217 list one, the same table every app draws a spend limit from.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exponentOf } from "../src/cloud/buying.js";

const vector = JSON.parse(readFileSync(new URL("../../vectors/currency-digits.json", import.meta.url), "utf8")) as {
  digits: Record<string, number>;
  no_digits: string[];
  funds: string[];
  cases: { code: string; digits: number | null; why: string }[];
};

describe("one ISO 4217 digits table (vectors/currency-digits.json)", () => {
  it("is a table of three-letter codes, each at 0, 2, 3 or 4, apart from those with no digits", () => {
    for (const [code, d] of Object.entries(vector.digits)) {
      expect(code).toMatch(/^[A-Z]{3}$/);
      expect([0, 2, 3, 4]).toContain(d);
    }
    for (const code of vector.no_digits) {
      expect(code).toMatch(/^[A-Z]{3}$/);
      expect(vector.digits).not.toHaveProperty(code);
    }
    for (const code of vector.funds) expect(vector.digits).toHaveProperty(code);
  });

  it("each case is what the table says: its digits, or null for a code with none or not on it as written", () => {
    for (const c of vector.cases) expect(c.digits, `${c.code}: ${c.why}`).toBe(Object.hasOwn(vector.digits, c.code) ? vector.digits[c.code] : null);
  });

  // tafs cloud's purchase lines write KIFF's amount at the same digits for every code the table gives digits to.
  it("tafs cloud's exponentOf agrees on every code with digits, and gives none for every other", () => {
    for (const [code, d] of Object.entries(vector.digits)) expect(exponentOf(code), code).toBe(d);
    for (const code of vector.no_digits) expect(exponentOf(code), code).toBeNull();
    // A case is checked as tafs cloud reads a code, in either case, since a payment company writes "eur".
    for (const c of vector.cases) {
      const upper = c.code.toUpperCase();
      expect(exponentOf(c.code), c.code).toBe(Object.hasOwn(vector.digits, upper) ? vector.digits[upper] : null);
    }
  });
});
