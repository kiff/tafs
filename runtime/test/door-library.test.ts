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

  it("refuses a language it doesn't have", () => {
    expect(libraryAnswer("ack", "en")?.text).toBe("Received, thank you. We'll answer shortly.");
    expect(libraryAnswer("ack", "de")).toBeUndefined();
  });
});
