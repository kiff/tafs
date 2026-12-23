import { describe, expect, it } from "vitest";
import { showsWords } from "../src/cloud/plain.js";
import { rulesAgreement } from "../src/cloud/rules.js";

const rule = { tool: "create_refund", over: "ask" };

describe("showsWords: tafs cloud's one \"has words\" test, for every gate", () => {
  it("counts words, emoji and flags as showing, and hidden characters alone as nothing", () => {
    for (const shown of ["A", "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}", "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}", "\u{1F44D}\u{1F3FD}", "\u0645\u200C\u0631"]) {
      expect(showsWords(shown), JSON.stringify(shown)).toBe(true);
    }
    for (const nothing of ["", " ", "\u200B", "\u2060\uFEFF", "\u00AD", "\u200C\u200D", "\u{E0041}", "\u180E", "\u206A"]) {
      expect(showsWords(nothing), JSON.stringify(nothing)).toBe(false);
    }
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
