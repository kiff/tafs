import { describe, expect, it } from "vitest";
import { DOOR_LIBRARY, libraryAnswer } from "../src/cloud/doors/library.js";

// The first approved set: every answer in both languages, each true on every path, and only what the owner approved.
const LANGS = ["en", "fr"];

describe("the door's library", () => {
  it("has every answer in English and French", () => {
    for (const [id, byLang] of Object.entries(DOOR_LIBRARY)) {
      expect(Object.keys(byLang).sort(), id).toEqual([...LANGS].sort());
    }
  });

  it("keeps each subject one line and each text free of placeholders and of the AI line", () => {
    for (const [id, byLang] of Object.entries(DOOR_LIBRARY)) {
      for (const [lang, a] of Object.entries(byLang)) {
        const where = `${id} ${lang}`;
        expect(a.subject.length, where).toBeGreaterThan(0);
        expect(a.subject.length, where).toBeLessThanOrEqual(200);
        expect(a.subject, where).not.toMatch(/[\r\n]/);
        expect(a.text.trim().length, where).toBeGreaterThan(0);
        expect(`${a.subject} ${a.text}`, where).not.toMatch(/[{}[\]]/);
        // tafs cloud puts the AI line on top; an answer never carries it.
        expect(a.text, where).not.toMatch(/AI agent|agent d'IA/i);
      }
    }
  });

  it("promises nothing about cards, and has no answer for a card question", () => {
    for (const [id, byLang] of Object.entries(DOOR_LIBRARY)) {
      for (const [lang, a] of Object.entries(byLang)) {
        expect(a.text, `${id} ${lang}`).not.toMatch(/card number|numéro de carte/i);
      }
    }
    expect(libraryAnswer("card-question", "en")).toBeUndefined();
  });

  it("never promises that a person reads every decision, nor names who answers a reply, in any entry", () => {
    // Every taf's door serves this library, and a reply reaches that business's door, not Kiff Agents OÜ; a door
    // also answers within its Card on its own. So no entry promises a person reads every decision, or that a reply
    // reaches a person at Kiff Agents OÜ.
    for (const [id, byLang] of Object.entries(DOOR_LIBRARY)) {
      for (const [lang, a] of Object.entries(byLang)) {
        expect(a.text, `${id} ${lang}`).not.toMatch(/every decision|chaque décision/i);
        expect(a.text, `${id} ${lang}`).not.toMatch(/person at Kiff Agents|personne de Kiff Agents/i);
      }
    }
  });

  it("names the company, its registry code and a human contact in who-we-are, in every language", () => {
    // The first message to an operator is who-we-are alone, so it says who writes (the legal name and the registry
    // code, from the register) and how to reach a person. It promises no more than that: never that a person reads
    // every decision.
    const reply: Record<string, RegExp> = { en: /a person.* by replying to this address/i, fr: /une personne.* en répondant à cette adresse/i };
    for (const lang of LANGS) {
      const a = libraryAnswer("who-we-are", lang);
      expect(a?.text, lang).toContain("Kiff Agents OÜ");
      expect(a?.text, lang).toContain("17372313");
      expect(a?.text, lang).toMatch(reply[lang]!);
    }
  });

  it("refuses a language it doesn't have", () => {
    expect(libraryAnswer("ack", "en")?.text).toBe("Received, thank you. We'll answer shortly.");
    expect(libraryAnswer("ack", "de")).toBeUndefined();
  });
});
