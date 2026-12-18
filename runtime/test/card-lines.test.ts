import { describe, expect, it } from "vitest";
import { CARD_LINES_LINE, cardLinesOn } from "../src/cloud/card-lines.js";
import { COACH_SKILLS } from "../src/coach-skills.js";

// The Card's lines (design/card-lines.md): KIFF draws them from the draft's Cards (kiff/cloud#802), so Coach writes none
// and tafs cloud checks none. Where they're on for an account, the approval is the agreement, and Coach's start says so.
describe("the Card's lines, drawn by KIFF", () => {
  it("is on per account, as TAFS_PHONE_TENANTS is, and tells Coach by the line its skill names", () => {
    const was = process.env.TAFS_CARD_LINES;
    try {
      delete process.env.TAFS_CARD_LINES;
      expect(cardLinesOn("t1")).toBe(false);
      process.env.TAFS_CARD_LINES = "t2+t1";
      expect([cardLinesOn("t1"), cardLinesOn("t3"), cardLinesOn(undefined)]).toEqual([true, false, false]);
      process.env.TAFS_CARD_LINES = "on";
      expect(cardLinesOn("t3")).toBe(true);
      process.env.TAFS_CARD_LINES = "off";
      expect(cardLinesOn("t1")).toBe(false);
    } finally {
      if (was === undefined) delete process.env.TAFS_CARD_LINES; else process.env.TAFS_CARD_LINES = was;
    }
    const skill = COACH_SKILLS.find((k) => k.name === "draft-the-card")!.body.replace(/\s+/g, " ");
    expect(skill).toContain(`"${CARD_LINES_LINE}"`);
  });

  // Setup Eval run 7 (18 Dec): KIFF no longer keeps the lines a draft is sent with, and every draft was refused for having
  // none. Coach drafts the Cards alone, and never words a line itself.
  it("has Coach write no lines: KIFF draws them, and the approval is the agreement", () => {
    const skill = COACH_SKILLS.find((k) => k.name === "draft-the-card")!.body.replace(/\s+/g, " ");
    expect(skill).toContain("KIFF draws the lines they read from the Cards, in their language: never write `lines` yourself, and never say what a line will say.");
    expect(skill).toContain("the person agrees once, on the approval");
    for (const gone of ["every kiff_draft carries its `lines`", "unclear line", "A lines refusal", "goes_ahead"]) expect(skill, gone).not.toContain(gone);
  });
});
