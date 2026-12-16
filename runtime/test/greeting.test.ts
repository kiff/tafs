import { describe, expect, it } from "vitest";
import { GREETING_LANGUAGES, GREETING_NOT_YET, greetingText, PHONE_BUSY_LINE, PHONE_GREETING_LINE } from "../src/cloud/doors/greeting.js";

// A phone door's greeting: the owner's opening, then tafs cloud's line in the voice's language, for the account's business.
describe("a phone door's greeting", () => {
  it("has its line and busy line in every voice's language it takes, each naming the business, within the flow's length", () => {
    for (const lang of GREETING_LANGUAGES) {
      if (GREETING_NOT_YET.has(lang)) {
        expect(() => greetingText("Hola.", lang, "Acme")).toThrow(/isn't offered yet/);
        continue;
      }
      const g = greetingText("Thanks for calling Acme's orders line.", lang, "Acme");
      expect(g.language).toBe(lang);
      expect(g.text.startsWith("Thanks for calling Acme's orders line. ")).toBe(true);
      for (const s of [g.text, g.busy]) {
        expect(s).toContain("Acme");
        expect(s).not.toMatch(/[{}<>&]/);
        expect(s.length).toBeLessThanOrEqual(1000);
      }
    }
    // Every line says the same claims: the AI, the three minutes' recording in the US, the day, the 24 months.
    for (const base of Object.keys(PHONE_GREETING_LINE)) {
      expect(PHONE_GREETING_LINE[base]).toMatch(/Amazon Web Services/);
      expect(PHONE_BUSY_LINE[base]).toContain("{business}");
    }
  });

  // A Words read: "your number" alone reads as the caller's message number in es and it, and "schreibt sie ab" as copying.
  it("says the number Amazon keeps is the caller's phone number, and that the message is transcribed", () => {
    expect(PHONE_GREETING_LINE.es).toContain("su número de teléfono");
    expect(PHONE_GREETING_LINE.it).toContain("il suo numero di telefono");
    expect(PHONE_GREETING_LINE.de).toContain("transkribiert sie");
    expect(PHONE_GREETING_LINE.de).not.toContain("schreibt sie ab");
  });

  it("refuses a business name with braces, or none", () => {
    expect(() => greetingText("Hola.", "es-US", "")).toThrow(/business/);
    expect(() => greetingText("Hola.", "es-US", "{business}")).toThrow(/business/);
  });
});
