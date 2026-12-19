import { describe, expect, it } from "vitest";
import { agreeRefused } from "../src/cloud/handler.js";
import { showsWords } from "../src/cloud/plain.js";
import { rulesAgreement } from "../src/cloud/rules.js";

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

describe("showsWords: tafs cloud's one \"has words\" test, for every gate", () => {
  it("counts words, emoji and flags as showing, and hidden characters alone as nothing", () => {
    for (const shown of ["A", "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}", "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}", "\u{1F44D}\u{1F3FD}", "\u0645\u200C\u0631"]) {
      expect(showsWords(shown), JSON.stringify(shown)).toBe(true);
    }
    for (const nothing of ["", " ", "\u200B", "\u2060\uFEFF", "\u00AD", "\u200C\u200D", "\u{E0041}", "\u180E", "\u206A"]) {
      expect(showsWords(nothing), JSON.stringify(nothing)).toBe(false);
    }
  });

  it("reads a notice shown again with a hidden row added as the same rows, not changed", () => {
    const at = (text: string) => ({ kind: "component", body: { id: "n1", type: "notice", text, rules: [rule] } });
    const shownTwice = [at("Refunds over €5 wait for you."), { kind: "component", body: { id: "c1", type: "confirm", agrees: "n1" } }, at("Refunds over €5 wait for you.\n\u200B")];
    expect(agreeRefused(shownTwice, "n1", "c1")).toBeUndefined();
  });

  it("records an Agree whose written words are only hidden characters as the Agree it is", () => {
    const agreed = rulesAgreement([
      { kind: "component", run: "r1", body: { id: "n1", type: "notice", text: "Refunds over €5 wait for you.", rules: [rule] } },
      { kind: "component", run: "r1", body: { type: "confirm", id: "c1", text: "Agree?", options: [{ value: "agree", label: "Agree" }], agrees: "n1" } },
      { kind: "answered", run: "r1", body: { id: "c1", type: "confirm", answer: "agree", words: "agree", wrote: "\u200B\u2060" } },
    ] as never);
    expect(agreed.state).toBe("agreed");
  });
});
