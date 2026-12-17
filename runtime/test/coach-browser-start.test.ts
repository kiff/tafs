// A first browser taf gets the browser taf's rules from its first turn (b-tc-typed-activity): with the hosted browser
// offered, a setup loads a-browser-taf even on an account with no browser taf yet, so the draft can ask for the
// product reads (browse_product) beside Open a page and Read a page. Without the hosted browser it isn't loaded, so a
// mail-only account's start doesn't grow.
import { describe, expect, it } from "vitest";
import { skillRef, startSkills } from "../src/cloud/coach-skills.js";
import { browserLine, offersHostedBrowser } from "../src/cloud/connections.js";

describe("a first browser taf's start", () => {
  const browserTaf = skillRef("a-browser-taf");

  for (const entry of ["free", "recipe", "door"] as const) {
    it(`loads a-browser-taf for ${entry} with the hosted browser offered, on an account with no browser taf`, () => {
      expect(startSkills(entry, { hostedBrowser: true })).toContain(browserTaf);
      expect(startSkills(entry, { hostedBrowser: true, hasTaf: true })).toContain(browserTaf);
    });
    it(`doesn't load it for ${entry} without the hosted browser`, () => {
      expect(startSkills(entry, {})).not.toContain(browserTaf);
      expect(startSkills(entry, { hasTaf: true })).not.toContain(browserTaf);
    });
  }

  it("keeps the other entries as they were", () => {
    for (const entry of ["coach_lines", "delivery", "did_this_happen", "watch"] as const) {
      expect(startSkills(entry, { hostedBrowser: true })).not.toContain(browserTaf);
    }
    // An improvement still loads it only for a browser taf, as before.
    expect(startSkills("improve", { hostedBrowser: true })).not.toContain(browserTaf);
    expect(startSkills("improve", { hostedBrowser: true, browserTaf: true })).toContain(browserTaf);
  });

  it("reads the hosted browser as offered from its line, paying or not, and only from it", () => {
    expect(offersHostedBrowser(browserLine({ pay: false } as never))).toBe(true);
    expect(offersHostedBrowser(browserLine({ pay: true } as never))).toBe(true);
    expect(offersHostedBrowser(browserLine(undefined))).toBe(false);
    expect(offersHostedBrowser(["- Chrome: offered, none paired yet", "- Qonto: connected"])).toBe(false);
    // A line some app's own name could make never counts: only the line itself, as browserLine writes it.
    expect(offersHostedBrowser(["- Shop: Hosted browser: offered"])).toBe(false);
  });
});
