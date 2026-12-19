import { describe, expect, it } from "vitest";
import { withLine } from "../src/cloud/handler.js";
import { gatesOf, rulesOf, withGateWords } from "../src/cloud/rules.js";
import { wordsIn } from "../src/cloud/words/index.js";

// Design (A), Setup Eval runs 22 and 23: the notice the owner agreed to said "Reads a charge to check it before refunding"
// while its data held read_charge asking each call ({"tool":"read_charge","over":"ask"}). tafs cloud now says each rule's gate from the data.
const en = wordsIn("en");
const each = (limit: number, over?: "ask" | "refuse") => ({ quantity: "sum(amount)", window: "call", limit, ...(over ? { over } : {}) });
const day = (limit: number, over?: "ask" | "refuse") => ({ quantity: "sum(amount)", window: "calendar_day", limit, ...(over ? { over } : {}) });
const run23 = {
  type: "notice",
  id: "n1",
  text: "A refund over €5 waits for your approval; refused past €50 a day. Reads a charge to check it before refunding.",
  lines: [
    { text: "A refund over €5 waits for your approval; refused past €50 a day.", tools: ["create_refund"] },
    { text: "Reads a charge to check it before refunding.", tools: ["read_charge"] },
  ],
  rules: [
    { tool: "create_refund", over: "ask", currency: "EUR", limits: [each(500, "ask"), day(5000, "refuse")] },
    { tool: "read_charge", over: "ask" },
  ],
};

describe("a rules notice says each rule's gate, from its data (design (A))", () => {
  it("reads every gate tafs cloud enforces from the rule, never from words", () => {
    const g = (r: unknown) => gatesOf(rulesOf({ type: "notice", rules: [r] })![0]);
    expect(g({ tool: "read_charge", over: "ask" })).toEqual(["gate_ask_each"]);
    expect(g({ tool: "delete_charge", over: "refuse" })).toEqual(["gate_never"]);
    expect(g({ tool: "create_refund", over: "ask", limits: [each(500)] })).toEqual(["gate_within", "gate_waits_past"]);
    expect(g({ tool: "create_refund", over: "refuse", limits: [each(500)] })).toEqual(["gate_within", "gate_refused_past"]);
    expect(g({ tool: "create_refund", over: "ask", limits: [each(500, "ask"), day(5000, "refuse")] })).toEqual(["gate_within", "gate_waits_past", "gate_refused_past"]);
  });

  it("adds run 23's missing ask after the read's own line, and every other rule's gate after its line", () => {
    const out = withGateWords(run23, en);
    expect(out.text).toBe(
      "A refund over €5 waits for your approval; refused past €50 a day. Within these limits, it goes ahead without asking you. "
        + "Past this limit, it waits for you. Past this limit, it's refused. Reads a charge to check it before refunding. Asks you before each use.",
    );
    // The data, lines and everything else are unchanged.
    expect({ ...out, text: run23.text }).toEqual(run23);
  });

  it("never says a gate twice: once said, a notice is unchanged", () => {
    const once = withGateWords(run23, en);
    expect(withGateWords(once, en)).toBe(once);
  });

  it("gives a rule with no line in the text its own line at the end, named by its tool: Setup's notices carry no lines today", () => {
    const out = withGateWords({ type: "notice", text: "The rules.", lines: [{ text: "Looks up charges.", tools: ["list_charges"] }], rules: [{ tool: "list_charges", over: "ask" }] }, en);
    expect(out.text).toBe("The rules.\nLooks up charges. Asks you before each use.");
    const bare = withGateWords({ type: "notice", text: "Refunds under €5 go ahead.", rules: [{ tool: "list_charges", over: "ask" }, { tool: "read_charge", over: "ask" }] }, en);
    expect(bare.text).toBe("Refunds under €5 go ahead.\nList charges: Asks you before each use.\nRead charge: Asks you before each use.");
    const titled = withGateWords({ type: "notice", text: "The rules.", rules: [{ tool: "read_charge", over: "ask" }] }, en, new Map([["read_charge", "Read one charge"]]));
    expect(titled.text).toBe("The rules.\nRead one charge: Asks you before each use.");
    expect(withGateWords(bare, en)).toBe(bare);
  });

  it("leaves a notice with no rules, or no text, as it is", () => {
    const plain = { type: "notice", text: "Hello" };
    expect(withGateWords(plain, en)).toBe(plain);
    const noText = { type: "notice", rules: [{ tool: "x", over: "ask" }] };
    expect(withGateWords(noText, en)).toBe(noText);
  });

  it("serves the gates in the app's language, on the path the apps and the Eval read (withLine)", () => {
    const fr = withLine(run23, "fr") as { text: string };
    expect(fr.text).toContain("Reads a charge to check it before refunding. Vous demande avant chaque utilisation.");
    const shown = withLine(run23, "en") as { text: string };
    expect(shown.text).toContain("Reads a charge to check it before refunding. Asks you before each use.");
  });

  it("has every gate's words in every full language", () => {
    for (const lang of ["en", "de", "fr", "es", "it", "pt", "nl", "pl", "ko", "ja", "et", "lt", "lv", "cs", "sk", "sl", "hu", "ro", "bg", "hr", "tr", "id", "vi", "th", "zh-Hant"] as const) {
      const w = wordsIn(lang);
      for (const k of ["gate_ask_each", "gate_waits_past", "gate_refused_past", "gate_never", "gate_within"] as const) expect(w[k].trim(), `${lang} ${k}`).not.toBe("");
    }
  });
});
