import { describe, expect, it } from "vitest";
import { withLine } from "../src/cloud/handler.js";
import { money } from "../src/cloud/allow.js";
import { gatesOf, rulesOf, withGateWords } from "../src/cloud/rules.js";
import { wordsIn } from "../src/cloud/words/index.js";

// Design (A), Setup Eval runs 22 and 23: the notice the owner agreed to said "Reads a charge to check it before refunding"
// while its data held read_charge asking each call ({"tool":"read_charge","over":"ask"}). tafs cloud now says each rule's gate from the data.
const en = wordsIn("en");
const eur = (m: number, u: string | undefined) => money(m, u, "en");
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
    const g = (r: unknown) => gatesOf(rulesOf({ type: "notice", rules: [r] })![0]).map((x) => ("limit" in x ? `${x.gate}@${x.limit.window}` : x.gate));
    expect(g({ tool: "read_charge", over: "ask" })).toEqual(["gate_ask_each"]);
    // No figure: the Card holds it with KIFF's count alone, so it runs, whichever its over. Only a count of 0 refused is never.
    expect(g({ tool: "list_charges", over: "refuse" })).toEqual(["gate_goes_ahead"]);
    expect(g({ tool: "delete_charge", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 0 }] })).toEqual(["gate_never"]);
    expect(g({ tool: "create_refund", over: "ask", limits: [each(500)] })).toEqual(["gate_within", "gate_waits_past@call"]);
    expect(g({ tool: "create_refund", over: "refuse", limits: [each(500)] })).toEqual(["gate_within", "gate_refused_past@call"]);
    expect(g({ tool: "create_refund", over: "ask", limits: [each(500, "ask"), day(5000, "refuse")] })).toEqual(["gate_within", "gate_waits_past@call", "gate_refused_past@calendar_day"]);
  });

  it("says a count of 0 that asks as asking before each use, then only the figures past which it's refused", () => {
    const zero = { quantity: "count", window: "calendar_day", limit: 0, over: "ask" as const };
    const g = (r: unknown) => gatesOf(rulesOf({ type: "notice", rules: [r] })![0]).map((x) => ("limit" in x ? `${x.gate}@${x.limit.window}` : x.gate));
    expect(g({ tool: "create_refund", over: "ask", limits: [zero, day(5000, "refuse")] })).toEqual(["gate_ask_each", "gate_refused_past@calendar_day"]);
    expect(g({ tool: "create_refund", over: "refuse", limits: [zero, each(500, "ask"), day(5000)] })).toEqual(["gate_ask_each", "gate_refused_past@calendar_day"]);
    const out = withGateWords({ type: "notice", text: "Refunds.", rules: [{ tool: "create_refund", over: "ask", currency: "EUR", limits: [zero, day(5000, "refuse")] }] }, en, eur);
    expect(out.text).toBe("Refunds.\nCreate refund: Asks you before each use. Past €50 a day, it's refused.");
    expect(out.text).not.toMatch(/Past 0/);
  });

  it("adds run 23's missing ask after the read's own line, and every other rule's gate after its line", () => {
    const out = withGateWords(run23, en, eur);
    expect(out.text).toBe(
      "A refund over €5 waits for your approval; refused past €50 a day. Create refund: Within these limits, it goes ahead without asking you. "
        + "Past €5 each, it waits for you. Past €50 a day, it's refused. Reads a charge to check it before refunding. Read charge: Asks you before each use.",
    );
    // The data, lines and everything else are unchanged.
    expect({ ...out, text: run23.text }).toEqual(run23);
  });

  it("names each limit's figure and window, so two limits never read alike, and says \"this limit\" only without a currency", () => {
    const out = withGateWords({ type: "notice", text: "Refunds.", rules: [{ tool: "create_refund", over: "ask", currency: "EUR", limits: [each(500, "ask"), day(5000, "refuse")] }] }, en, eur);
    expect(out.text).toBe("Refunds.\nCreate refund: Within these limits, it goes ahead without asking you. Past €5 each, it waits for you. Past €50 a day, it's refused.");
    const counted = withGateWords({ type: "notice", text: "Lookups.", rules: [{ tool: "list_orders", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 500 }] }] }, en, eur);
    expect(counted.text).toBe("Lookups.\nList orders: Within these limits, it goes ahead without asking you. Past 500 a day, it's refused.");
    const fr = withGateWords({ type: "notice", text: "R.", rules: [{ tool: "create_refund", over: "ask", currency: "EUR", limits: [each(500, "ask")] }] }, wordsIn("fr"), (m, u) => money(m, u, "fr"));
    expect(fr.text).toMatch(/Au-delà de 5\s€/);
  });

  it("says a rule holding only KIFF's own count goes ahead, never \"Never allowed\", whichever its over", () => {
    const KIFFS = { quantity: "count", window: "calendar_day", limit: 10000 };
    for (const over of ["refuse", "ask"] as const) {
      const rule = rulesOf({ type: "notice", rules: [{ tool: "list_charges", over, limits: [KIFFS] }] })![0];
      expect(gatesOf(rule)).toEqual([{ gate: "gate_goes_ahead" }]);
      const out = withGateWords({ type: "notice", text: "Refunds.", rules: [{ tool: "list_charges", over, limits: [KIFFS] }] }, en, eur);
      expect(out.text).toBe("Refunds.\nList charges: Goes ahead without asking you.");
    }
  });

  it("names whose gate each is when one line is about two tools, and keeps run 22's exact rule going ahead", () => {
    const out = withGateWords({ type: "notice", text: "Looks up charges and orders.", lines: [{ text: "Looks up charges and orders.", tools: ["list_charges", "list_orders"] }],
      rules: [{ tool: "list_charges", over: "ask" }, { tool: "list_orders", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 500 }] }] }, en, eur);
    expect(out.text).toBe("Looks up charges and orders. List charges: Asks you before each use. List orders: Within these limits, it goes ahead without asking you. Past 500 a day, it's refused.");
    expect(withGateWords(out, en, eur)).toBe(out);
  });

  it("names the tool in every gate, so a line Coach mapped to the wrong tool can't make a gate read as another tool's", () => {
    const swapped = { ...run23, lines: [{ ...run23.lines[0], tools: ["read_charge"] }, { ...run23.lines[1], tools: ["create_refund"] }] };
    const out = withGateWords(swapped, en, eur);
    expect(out.text).toContain("A refund over €5 waits for your approval; refused past €50 a day. Read charge: Asks you before each use.");
    expect(out.text).toContain("Reads a charge to check it before refunding. Create refund: Within these limits");
  });

  it("never says a gate twice: once said, a notice is unchanged", () => {
    const once = withGateWords(run23, en, eur);
    expect(withGateWords(once, en, eur)).toBe(once);
  });

  it("gives a rule with no line in the text its own line at the end, named by its tool: Setup's notices carry no lines today", () => {
    const out = withGateWords({ type: "notice", text: "The rules.", lines: [{ text: "Looks up charges.", tools: ["list_charges"] }], rules: [{ tool: "list_charges", over: "ask" }] }, en, eur);
    expect(out.text).toBe("The rules.\nLooks up charges. List charges: Asks you before each use.");
    const bare = withGateWords({ type: "notice", text: "Refunds under €5 go ahead.", rules: [{ tool: "list_charges", over: "ask" }, { tool: "read_charge", over: "ask" }] }, en, eur);
    expect(bare.text).toBe("Refunds under €5 go ahead.\nList charges: Asks you before each use.\nRead charge: Asks you before each use.");
    const titled = withGateWords({ type: "notice", text: "The rules.", rules: [{ tool: "read_charge", over: "ask" }] }, en, eur, new Map([["read_charge", "Read one charge"]]));
    expect(titled.text).toBe("The rules.\nRead one charge: Asks you before each use.");
    expect(withGateWords(bare, en, eur)).toBe(bare);
  });

  it("leaves a notice with no rules, or no text, as it is", () => {
    const plain = { type: "notice", text: "Hello" };
    expect(withGateWords(plain, en, eur)).toBe(plain);
    const noText = { type: "notice", rules: [{ tool: "x", over: "ask" }] };
    expect(withGateWords(noText, en, eur)).toBe(noText);
  });

  it("serves the gates in the app's language, on the path the apps and the Eval read (withLine)", () => {
    const fr = withLine(run23, "fr") as { text: string };
    expect(fr.text).toContain("Reads a charge to check it before refunding. Read charge: Vous demande avant chaque utilisation.");
    const shown = withLine(run23, "en") as { text: string };
    expect(shown.text).toContain("Reads a charge to check it before refunding. Read charge: Asks you before each use.");
  });

  it("has every gate's words in every full language", () => {
    // The full languages, and the right-to-left ones written to 100% (ar, he, ur), whose lines must never ship in English.
    for (const lang of ["en", "de", "fr", "es", "it", "pt", "nl", "pl", "ko", "ja", "et", "lt", "lv", "cs", "sk", "sl", "hu", "ro", "bg", "hr", "tr", "id", "vi", "th", "zh-Hant", "ar", "he", "ur"] as const) {
      const w = wordsIn(lang);
      for (const k of ["gate_ask_each", "gate_waits_past", "gate_refused_past", "gate_never", "gate_within", "gate_goes_ahead", "gate_each"] as const) {
        expect(w[k].trim(), `${lang} ${k}`).not.toBe("");
        if (lang !== "en") expect(w[k], `${lang} ${k} is its own`).not.toBe(wordsIn("en")[k]);
      }
      expect(w.gate_waits_past_figure("X"), `${lang} figure`).toContain("X");
      expect(w.gate_refused_past_figure("X"), `${lang} figure`).toContain("X");
    }
  });
});
