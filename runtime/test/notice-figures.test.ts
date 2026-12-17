import { describe, expect, it } from "vitest";
import { figureLineOffOf, type AgreedRule } from "../src/cloud/rules.js";

// The notice's words must say what its fields say (work#1319 §4 (b)): the owner agrees to the words, and the Cards are
// built from the fields alone, so a figure only the words give would be agreed and held by nothing.
const REFUNDS: AgreedRule[] = [
  { tool: "refund_charge", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000 }, { quantity: "sum(amount)", window: "calendar_day", limit: 20000 }] },
  { tool: "send_reply", over: "ask", limits: [{ quantity: "count", window: "rolling_24h", limit: 3 }] },
];
const notice = (lines: unknown[] | undefined, text = "") => ({ text, ...(lines ? { lines } : {}) });

describe("a notice's figures are its fields' (figureLineOffOf)", () => {
  it("agrees a notice whose every figure a rule carries, in money, its hundredth, a count, or its window", () => {
    expect(figureLineOffOf(notice(undefined, "Refunds over €50 each, or past €200 a day, are refused. At most 3 replies in 24 hours."), REFUNDS)).toBeUndefined();
    expect(figureLineOffOf(notice(undefined, "Refunds over 5000 cents are refused."), REFUNDS)).toBeUndefined();
    // An amount written without its currency is still the rule's figure.
    expect(figureLineOffOf(notice(undefined, "Refunds over 50 are refused."), REFUNDS)).toBeUndefined();
    // A digit in a name is the name's.
    expect(figureLineOffOf(notice([{ text: "refund_charge_x7: €50 each", tools: ["refund_charge"], kept: "card" }]), REFUNDS)).toBeUndefined();
  });

  it("refuses a figure no rule carries, naming the line, the tool and the figure", () => {
    expect(figureLineOffOf(notice(undefined, "Refunds over €30 each are refused."), REFUNDS)).toEqual({ text: "Refunds over €30 each are refused.", tool: "refund_charge", figure: 30 });
    expect(figureLineOffOf(notice(undefined, "Refunds of orders from the last 14 days only."), REFUNDS)).toMatchObject({ figure: 14 });
  });

  it("holds a line naming tools to those tools' figures alone", () => {
    const line = (text: string, tools: string[]) => notice([{ text, tools, kept: "card" }]);
    // 3 is send_reply's count, not refund_charge's.
    expect(figureLineOffOf(line("At most 3 refunds a day.", ["refund_charge"]), REFUNDS)).toMatchObject({ tool: "refund_charge", figure: 3 });
    expect(figureLineOffOf(line("At most 3 replies a day.", ["send_reply"]), REFUNDS)).toBeUndefined();
    // €50 is refund_charge's amount, never send_reply's.
    expect(figureLineOffOf(line("Replies past €50 ask you.", ["send_reply"]), REFUNDS)).toMatchObject({ tool: "send_reply", figure: 50 });
  });

  it("reads only the lines kept on the Card: KIFF's, the instructions' and the connection's hold no Card figure", () => {
    for (const kept of ["kiff", "instructions", "connection"]) {
      expect(figureLineOffOf(notice([{ text: "Replies within 2 hours.", kept }]), REFUNDS), kept).toBeUndefined();
    }
    expect(figureLineOffOf(notice([{ text: "Replies within 2 hours.", kept: "card" }]), REFUNDS)).toMatchObject({ figure: 2 });
    // KIFF's own count is KIFF's figure, never refused here (guardCountWritten answers it).
    expect(figureLineOffOf(notice(undefined, "KIFF adds its own count of 10000 a day."), REFUNDS)).toBeUndefined();
  });
});
