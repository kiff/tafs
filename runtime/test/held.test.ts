import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { heldOff, type HeldTool, type Rule, rulesDigest } from "../src/cloud/held.js";

const shared = JSON.parse(readFileSync(new URL("./fixtures/kiff-rules.json", import.meta.url), "utf8")) as { cases: Array<{ name: string; rules: Rule[]; digest: string }> };

describe("the digest of the rules a person agreed", () => {
  it.each(shared.cases)("is KIFF's own: $name", ({ rules, digest }) => {
    expect(rulesDigest(rules)).toBe(digest);
    expect(rulesDigest([...rules].reverse().map((r) => ({ ...r, ...(r.limits ? { limits: [...r.limits].reverse() } : {}) })))).toBe(digest);
  });
  it("refuses a field it doesn't know, on a rule or a figure, and never leaves it out", () => {
    expect(() => rulesDigest([{ tool: "a", each_call: "runs", purchase: { ways: ["card"] } } as Rule])).toThrow(/purchase/);
    expect(() => rulesDigest([{ tool: "a", each_call: "runs", limits: [{ of: "count", most: 1, window: "lifetime", past: "asks", until: "2027" } as never] }])).toThrow(/until/);
  });
});

const day = { of: "sum(amount)", most: 20000, currency: "EUR", window: "calendar_day", past: "refused" } as const;
const each = { of: "sum(amount)", most: 5000, currency: "EUR", window: "each", past: "asks" } as const;
const rules: Rule[] = [{ tool: "refund_charge", each_call: "runs", limits: [each, day] }, { tool: "read_charge", each_call: "runs" }];
const actions = [{ tool: "refund_charge", action: "refund_charge_k3f9" }, { tool: "read_charge", action: "read_charge_k3f9" }];
const refund: HeldTool = { action: "refund_charge_k3f9", each_call: "runs", limits: [day, each], wait_seconds: 86400, opens: [{ class: "money", within: true }], ceiling: true };
const read: HeldTool = { action: "read_charge_k3f9", each_call: "runs", limits: [], wait_seconds: 86400, opens: [], ceiling: true };
const classOf = (a: string) => (a.startsWith("refund") ? "money" : a.startsWith("read") ? "read" : undefined);
const kinds = (r: Rule[], h: HeldTool[], a = actions) => heldOff(r, a, h, classOf).map((o) => o.kind);

describe("what KIFF holds, against what was agreed", () => {
  it("is the same, whatever order it comes in, with what KIFF may add", () => {
    expect(heldOff(rules, actions, [read, refund], classOf)).toEqual([]);
    expect(kinds(rules, [{ ...refund, each_call: "some" }, read])).toEqual([]);
  });
  it("names a tool nobody agreed to, a rule KIFF doesn't hold, and a rule for no tool", () => {
    expect(heldOff(rules, actions, [refund, read, { ...read, action: "delete_charge_k3f9" }], classOf)).toEqual([{ kind: "not_agreed", action: "delete_charge_k3f9" }]);
    expect(kinds(rules, [refund])).toEqual(["not_held"]);
    expect(kinds(rules, [refund], [actions[0]!])).toEqual(["no_tool"]);
  });
  it("names a call that runs where they said ask, the other way round, and one that's refused", () => {
    const asks: Rule[] = [{ tool: "read_charge", each_call: "asks" }];
    for (const held of ["runs", "some", "refused"] as const) expect(kinds(asks, [{ ...read, each_call: held }], [actions[1]!])).toEqual(["each_call"]);
    for (const held of ["asks", "refused"] as const) expect(kinds([rules[1]!], [{ ...read, each_call: held }], [actions[1]!])).toEqual(["each_call"]);
  });
  it("names a figure that differs in any one thing, on both sides", () => {
    for (const other of [{ most: 20001 }, { currency: "USD" }, { window: "rolling_7d" }, { past: "asks" as const }, { of: "sum(fee)" }, { per: "customer" }]) {
      expect(kinds(rules, [{ ...refund, limits: [each, { ...day, ...other }] }, read])).toEqual(["limit_missing", "limit_added"]);
    }
    expect(kinds(rules, [{ ...refund, limits: [each] }, read])).toEqual(["limit_missing"]);
    expect(kinds([{ ...rules[0]!, limits: [each] }, rules[1]!], [refund, read])).toEqual(["limit_added"]);
  });
  it("wants no figure for one call where every call asks, and still wants the day's", () => {
    const asks: Rule[] = [{ tool: "refund_charge", each_call: "asks", limits: [each, day] }];
    expect(kinds(asks, [{ ...refund, each_call: "asks", limits: [day] }], [actions[0]!])).toEqual([]);
    expect(kinds(asks, [{ ...refund, each_call: "asks", limits: [] }], [actions[0]!])).toEqual(["limit_missing"]);
  });
  it("holds a wait they said, and leaves KIFF its own where nobody did", () => {
    const waits: Rule[] = [{ tool: "read_charge", each_call: "asks", wait: "1h30m" }];
    const held = { ...read, each_call: "asks" as const };
    expect(kinds(waits, [{ ...held, wait_seconds: 5400 }], [actions[1]!])).toEqual([]);
    expect(kinds(waits, [held], [actions[1]!])).toEqual(["wait"]);
    expect(kinds(waits, [{ ...held, wait_seconds: undefined }], [actions[1]!])).toEqual(["wait"]);
  });
  it("names an opening of another class, and money opened past its figures on a tool that runs", () => {
    expect(kinds(rules, [refund, { ...read, opens: [{ class: "delete" }] }])).toEqual(["opening"]);
    expect(kinds(rules, [{ ...refund, opens: [{ class: "money" }] }, read])).toEqual(["opening"]);
    expect(kinds([{ tool: "refund_charge", each_call: "asks" }], [{ ...refund, each_call: "asks", limits: [], opens: [{ class: "money" }] }], [actions[0]!])).toEqual([]);
  });
});
