import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CARD_WINDOWS } from "../src/cloud/card-grammar.js";
import { AGREE, LIMITS_MAX, RULES_MAX, rulesOf } from "../src/cloud/rules.js";

// The rules notice's shape, pinned from kiff/agents (fixtures/rules-notice.json, its commit named there): show refuses
// a notice past it before the owner agrees, and rulesOf reads it at Approve. A notice show accepts that rulesOf can't
// read would be agreed, then fail at Approve; so every boundary show takes, rulesOf takes, and one past it neither does.
const shape = JSON.parse(readFileSync(new URL("./fixtures/rules-notice.json", import.meta.url), "utf8")) as {
  max_rules: number; max_rule_limits: number; max_rule_tool: number; max_rule_limit: number; agree: string;
  overs: string[]; rule_windows: string[]; per_windows: string[]; quantity: string; per: string;
};

const notice = (rules: unknown[]) => ({ type: "notice", rules });
const rule = (extra: Record<string, unknown> = {}) => ({ tool: "create_refund", over: "ask", ...extra });
const figure = (extra: Record<string, unknown> = {}) => ({ quantity: "sum(amount)", window: "call", limit: 500, ...extra });
const reads = (rules: unknown[]) => rulesOf(notice(rules)) !== undefined;

describe("the rules notice's shape, as kiff/agents' show publishes it", () => {
  it("has the same limits and the same Agree", () => {
    expect([RULES_MAX, LIMITS_MAX, AGREE]).toEqual([shape.max_rules, shape.max_rule_limits, shape.agree]);
  });

  it("reads a notice at each of show's limits, and none past it", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => rule({ tool: `tool_${i}` }));
    expect(reads(many(shape.max_rules))).toBe(true);
    expect(reads(many(shape.max_rules + 1))).toBe(false);
    expect(reads([rule({ tool: "t".repeat(shape.max_rule_tool) })])).toBe(true);
    expect(reads([rule({ tool: "t".repeat(shape.max_rule_tool + 1) })])).toBe(false);
    const figures = Array.from({ length: shape.max_rule_limits + 1 }, (_, i) => figure({ quantity: `sum(arg_${i})` }));
    expect(reads([rule({ limits: figures.slice(0, shape.max_rule_limits) })])).toBe(true);
    expect(reads([rule({ limits: figures.slice(0, shape.max_rule_limits + 1) })])).toBe(false);
    expect(reads([rule({ limits: [figure({ limit: shape.max_rule_limit })] })])).toBe(true);
    expect(reads([rule({ limits: [figure({ limit: shape.max_rule_limit + 1 })] })])).toBe(false);
  });

  it("reads every over, window and per window show takes, and no other", () => {
    for (const over of shape.overs) expect(reads([rule({ over })])).toBe(true);
    expect(reads([rule({ over: "hold" })])).toBe(false);
    for (const window of shape.rule_windows) expect(reads([rule({ limits: [figure({ window })] })])).toBe(true);
    // tafs cloud reads a total over any window KIFF's Card has, with or without a per: at least what show takes.
    for (const window of CARD_WINDOWS) expect(reads([rule({ limits: [figure({ window })] })])).toBe(true);
    expect(reads([rule({ limits: [figure({ window: "calendar_month" })] })])).toBe(false);
    for (const window of shape.per_windows) expect(reads([rule({ limits: [figure({ window, per: "order_id" })] })])).toBe(true);
    expect(reads([rule({ limits: [figure({ window: "call", per: "order_id" })] })])).toBe(false);
  });

  it("reads a quantity and a per exactly where show's patterns take them", () => {
    const quantity = new RegExp(shape.quantity);
    for (const q of ["count", "sum(amount)", "sum(params.amount)", "sum()", "sum(a b)", "Count", "max(amount)", "count ", `sum(${"a".repeat(65)})`]) {
      // A count for each call reads only as 0 (every call held), so the quantity is read over a calendar day.
      expect(reads([rule({ limits: [figure({ quantity: q, window: "calendar_day" })] })])).toBe(quantity.test(q));
    }
    const per = new RegExp(shape.per);
    for (const p of ["order_id", "params.order", "a".repeat(64), "a".repeat(65), "order id", "", "order-id"]) {
      expect(reads([rule({ limits: [figure({ window: "lifetime", per: p })] })])).toBe(per.test(p));
    }
  });
});
