import { describe, expect, it } from "vitest";
import { ROW_KEYS, withError, withoutRows } from "../src/cloud/notice-rows.js";
import type { AgreedRule } from "../src/cloud/rules.js";

const RULES: AgreedRule[] = [
  { tool: "list_charges", over: "refuse" },
  { tool: "create_refund", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000 }, { quantity: "sum(amount)", window: "calendar_day", limit: 20000 }] },
];
const NOTICE = { type: "notice", id: "rules-1", text: "Here's what Refunds may do.", rules: [{ ...RULES[0], title: "Reading charges" }, { ...RULES[1], title: "Refunds" }], limit_lines: [{ tool: "create_refund", words: "Coach's own" }] };

describe("the keys only tafs cloud sets on a notice (notice-rows.ts)", () => {
  // tafs cloud's own limit lines are gone, but the apps once read `limit_lines` as tafs cloud's: any a notice brings (Coach's)
  // is never served, with rules or without, and the rest of the notice is as it came.
  it("drops any limit_lines a notice brings when it's served", async () => {
    const { withLine } = await import("../src/cloud/handler.js");
    const served = withLine(NOTICE) as Record<string, unknown>;
    expect(served).not.toHaveProperty("limit_lines");
    expect(served.rules).toEqual(NOTICE.rules);
    // Coach's text is kept, with each rule's gate said after it by tafs cloud from its data alone (option 3, agreedNotice): the
    // read with no figure only goes ahead, so it's left unsaid (a read KIFF asks for is refused by its data, rules_kiff_asks).
    expect(served.text).toBe(`${NOTICE.text}\nCreate refund: Within these limits, it goes ahead without asking you. Past this limit, it's refused.`);
    expect(served.text).not.toContain("Never allowed.");
    expect(withLine({ type: "notice", id: "n", text: "t", limit_lines: [{ tool: "x", words: "Coach's own" }] })).toEqual({ type: "notice", id: "n", text: "t" });
  });

  // Coach writes a notice's words and rules alone. Any row key a notice brings is Coach's, and is never served as KIFF's, on a
  // rules notice or on one with no rules.
  const PLANTED = { cards: [{ id: "c1", lines: ["Coach's own line"], rule: 0 }], card_title: "Coach's title", rows_digest: "c".repeat(64), lines_error: "preview" };
  it("serves none of the row keys a notice brings, Coach's, on any notice", async () => {
    const { withLine } = await import("../src/cloud/handler.js");
    for (const [k, v] of Object.entries(PLANTED)) {
      // Each key alone, on a rules notice and on one with no rules.
      expect(withLine({ ...NOTICE, [k]: v })).not.toHaveProperty(k);
      expect(withLine({ type: "notice", id: "n", text: "t", [k]: v })).toEqual({ type: "notice", id: "n", text: "t" });
    }
    const served = withLine({ ...NOTICE, ...PLANTED }) as Record<string, unknown>;
    for (const k of ROW_KEYS) expect(served).not.toHaveProperty(k);
    expect(served.rules).toEqual(NOTICE.rules);
    // A notice with none is served as it came, and another card's own keys are its own.
    expect(withLine({ type: "notice", id: "n", text: "t" })).toEqual({ type: "notice", id: "n", text: "t" });
    expect(withLine({ type: "confirm", id: "k", text: "t", card_title: "x" })).toMatchObject({ card_title: "x" });
    expect(withoutRows({ type: "notice", ...PLANTED, limit_lines: [] })).toEqual({ type: "notice" });
  });

  // No Agree is drawn on a notice whose text tafs cloud couldn't say whole (lines_error), and none of Coach's keys stay on it.
  it("says why a notice has no Agree, over none of the row keys it brings", () => {
    expect(withError({ ...NOTICE, ...PLANTED }, "preview")).toEqual({ type: "notice", id: "rules-1", text: NOTICE.text, rules: NOTICE.rules, lines_error: "preview" });
  });
});
