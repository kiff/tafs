import { describe, expect, it } from "vitest";
import { agreeRefused } from "../src/cloud/handler.js";

// A rules notice's rows count only where they show something (table B's "has words", on tafs cloud's side): JS trim() keeps a
// zero-width space and the rest of the hidden set, so a notice of "\u200B" with one rule was served agreeable, and the apps
// that leave the row count to tafs cloud would offer Agree on a rule nobody was shown.
const rule = { tool: "create_refund", over: "ask" };
const events = (text: string) => [
  { kind: "component", body: { id: "n1", type: "notice", text, rules: [rule] } },
  { kind: "component", body: { id: "c1", type: "confirm", agrees: "n1" } },
];

describe("an Agree is blind where a rules notice's rows show nothing", () => {
  it("refuses a notice whose only row is hidden characters", () => {
    for (const hidden of ["\u200B", "\u200B\u200B", " \u2060 ", "\uFEFF", "\u00AD", "\u200D", "\u200C\u200D", "\u{E0041}\u{E0042}"]) {
      expect(agreeRefused(events(hidden), "n1", "c1"), JSON.stringify(hidden)).toBeDefined();
    }
  });

  it("counts a row with words in it, and a row with hidden characters around words", () => {
    expect(agreeRefused(events("Refunds over €5 wait for you."), "n1", "c1")).toBeUndefined();
    expect(agreeRefused(events("\u200BRefunds over €5 wait for you.\u200B"), "n1", "c1")).toBeUndefined();
  });

  it("refuses two rules with one row that shows and one that doesn't", () => {
    const two = [
      { kind: "component", body: { id: "n1", type: "notice", text: "Refunds over €5 wait for you.\n\u200B", rules: [rule, { tool: "list_charges", over: "ask" }] } },
      { kind: "component", body: { id: "c1", type: "confirm", agrees: "n1" } },
    ];
    expect(agreeRefused(two, "n1", "c1")).toBeDefined();
  });
});
