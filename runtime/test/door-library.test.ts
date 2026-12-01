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

  it("never promises that a person reads every decision or answers a reply, in any entry", () => {
    // Every taf's door serves this library. A reply reaches the taf (a paired sender) or that business's owner, never
    // Kiff Agents OÜ, and a door answers within its Card on its own. So no entry promises a person reads every
    // decision or answers a reply: Kiff Agents OÜ is reached at support@kiff.dev, where an AI assistant answers and
    // hands on whatever asks for a person. (A personal-data request and a security report do go to a person.)
    for (const [id, byLang] of Object.entries(DOOR_LIBRARY)) {
      for (const [lang, a] of Object.entries(byLang)) {
        expect(a.text, `${id} ${lang}`).not.toMatch(/every decision|chaque décision/i);
        expect(a.text, `${id} ${lang}`).not.toMatch(/a person (can answer|reads)|personne (peut vous répondre|lit chaque)|reach a person|joindre une personne/i);
      }
    }
  });

  it("names the company, its registry code and a human contact in who-we-are, in every language", () => {
    // The first message to an operator is who-we-are alone, so it says who writes (the legal name and the registry
    // code, from the register) and where Kiff Agents OÜ is reached: support@kiff.dev, true on every taf's door.
    const reply: Record<string, RegExp> = { en: /To reach Kiff Agents OÜ, write to support@kiff\.dev/i, fr: /Pour joindre Kiff Agents OÜ, écrivez à support@kiff\.dev/i };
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
