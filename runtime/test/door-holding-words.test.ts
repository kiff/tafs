import { describe, expect, it } from "vitest";
import { en } from "../src/cloud/words/en.js";
import { LANGUAGES, writtenIn } from "../src/cloud/words/index.js";

// A door's case whose run is paused on a call KIFF holds for the owner shows "Needs you" with no action of its own:
// its line says where the answer goes and that the writer has had nothing yet, so the case is never a dead end.
describe("the held-call case's line", () => {
  const written = LANGUAGES.filter((lang) => writtenIn(lang).door_reply_not_sent);

  it("is written wherever the given-up reply's line is, and names the taf and the writer", () => {
    expect(written.length).toBeGreaterThan(20);
    for (const lang of written) {
      const line = writtenIn(lang).door_reply_holding;
      expect(line, lang).toBeTypeOf("function");
      const said = line!("WRITER_X", "TAF_Y");
      expect(said, lang).toContain("WRITER_X");
      expect(said, lang).toContain("TAF_Y");
      expect(said, lang).not.toMatch(/\d/);
      expect(said, lang).not.toBe(writtenIn(lang).door_reply_not_sent!("WRITER_X", "TAF_Y"));
    }
  });

  it("says, in English, where the answer goes and that the writer waits", () => {
    const said = en.door_reply_holding("Ana", "Desk");
    expect(said).toContain("in Needs you");
    expect(said).toContain("hasn't been answered");
    expect(said).not.toMatch(/sent again|Send again/);
  });
});
