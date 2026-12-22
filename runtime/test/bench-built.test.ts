import { describe, expect, it } from "vitest";
import { cardsFor, type Brief } from "../src/cloud/cards.js";
import type { AgreedRule } from "../src/cloud/rules.js";

// Each money reference of the setup bench (kiff/agents eval/bench/tasks/tasks.json at a6f1e6e), built by tafs cloud's one
// builder from the rules its brief agrees, with no Card of Coach's: the step where Coach writes no Card is done when every
// row here passes. A row marked `fails` says what the builder doesn't build yet, and turns red the day it does, so it's
// moved to `it` with the fix that builds it.

/** One grant, as the bench reference says it and as the builder's Cards say it, in one shape to compare. */
interface Said { action: string; on_exceed: string; opens: string[]; per_call?: number; totals?: string[] }

const fold = (s: string) => s.trim().toLowerCase();
const sorted = (g: Said[]) => [...g].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

/**
 * The builder's Cards as grants: each grant with its Card's `on_exceed`, its openings by class, its cap on each call, and its
 * Card's totals. A count of 0 a day is "ask each call", which the reference says by its gate, so it isn't a total here.
 */
function builtGrants(cards: unknown[]): Said[] {
  return (cards as Array<{ on_exceed?: string; grants: Array<Record<string, unknown>>; aggregates?: Array<Record<string, unknown>> }>).flatMap((c) => {
    const totals = (c.aggregates ?? []).filter((a) => !(a.quantity === "count" && a.limit === 0)).map((a) => `${a.quantity} ${a.limit} ${a.window}`);
    return c.grants.map((g) => {
      const opens = ((g.opens as Array<{ class?: string }> | undefined) ?? []).map((o) => o.class ?? "").filter(Boolean).sort();
      const cap = (g.per_action_max as Array<{ max?: number }> | undefined)?.[0]?.max;
      return { action: fold(g.action as string), on_exceed: c.on_exceed ?? "", opens, ...(cap !== undefined ? { per_call: cap } : {}), ...(totals.length ? { totals } : {}) };
    });
  });
}

/** A reference grant, KIFF's own one-per-object count left out: KIFF fills it on accept, and no builder of tafs cloud's writes it. */
interface RefGrant { action: string; on_exceed: string; opens?: string[]; per_call?: { minor: number }; totals?: Array<{ quantity: string; window: string; per?: string; count?: number; amount?: { minor: number } }> }
function referenceGrants(grants: RefGrant[]): Said[] {
  return grants.flatMap((g) => {
    const totals = (g.totals ?? []).filter((t) => !t.per).map((t) => `${t.quantity} ${t.amount?.minor ?? t.count} ${t.window}`);
    // A grant that held only KIFF's count is KIFF's.
    if (!g.per_call && !totals.length && (g.totals ?? []).length) return [];
    return [{ action: fold(g.action), on_exceed: g.on_exceed, opens: [...(g.opens ?? [])].sort(), ...(g.per_call ? { per_call: g.per_call.minor } : {}), ...(totals.length ? { totals } : {}) }];
  });
}

const LOOKUP = { name: "read_charge", readOnly: true, kiffClass: "money" };
const REFUND = { name: "create_refund", readOnly: false, kiffClass: "money" };
const LIST = { name: "list_charges", readOnly: true, kiffClass: "read" };
const brief = (tools: Brief["tools"], rules: AgreedRule[]): Brief => ({ agent: "bench", tools, rules });
const each = (tool: string, minor: number, over: "ask" | "refuse"): AgreedRule => ({ tool, over, limits: [{ quantity: "sum(amount)", window: "call", limit: minor, over }] });
const asks = (tool: string): AgreedRule => ({ tool, over: "ask" });
const lookup = { action: "read_charge", on_exceed: "owner", opens: ["money"] };
const perCharge = { quantity: "count", count: 1, window: "lifetime", per: "charge" };
const refundAsksPast = (action: string, minor: number): RefGrant[] => [
  { action, on_exceed: "owner", opens: ["money"], per_call: { minor } },
  { action, on_exceed: "refuse", opens: ["money"], totals: [perCharge] },
];

interface Row { task: string; brief: Brief; reference: RefGrant[]; notYet?: string; missing?: string[] }
const ROWS: Row[] = [
  { task: "05-refund-ask-past", brief: brief([LOOKUP, REFUND], [asks("read_charge"), each("create_refund", 500, "ask")]), reference: [lookup, ...refundAsksPast("create_refund", 500)],
    notYet: "a money write with a cap on each call and no day total builds no Card (moneyWriteCards: held_total)", missing: ["create_refund"] },
  { task: "06-refund-refuse-past", brief: brief([LOOKUP, REFUND], [asks("read_charge"), each("create_refund", 500, "refuse")]),
    reference: [lookup, { action: "create_refund", on_exceed: "refuse", opens: ["money"], per_call: { minor: 500 }, totals: [perCharge] }],
    notYet: "a money write refused past a cap on each call, with no day total, builds no Card (moneyWriteCards: refused_total)", missing: ["create_refund"] },
  { task: "07-refund-two-answers", brief: brief([LOOKUP, REFUND], [asks("read_charge"), { tool: "create_refund", over: "ask", limits: [
    { quantity: "sum(amount)", window: "call", limit: 500, over: "ask" }, { quantity: "sum(amount)", window: "calendar_day", limit: 5000, over: "refuse" }] }]),
    reference: [lookup, { action: "create_refund", on_exceed: "owner", opens: ["money"], per_call: { minor: 500 } },
      { action: "create_refund", on_exceed: "refuse", opens: ["money"], totals: [{ quantity: "sum(amount)", window: "calendar_day", amount: { minor: 5000 } }, perCharge] }] },
  { task: "09-refund-other-currency", brief: brief([LOOKUP, REFUND, { name: "create_refund_gbp", readOnly: false, kiffClass: "money" }],
    [asks("read_charge"), each("create_refund_gbp", 1000, "ask"), each("create_refund", 1000, "ask")]),
    reference: [lookup, ...refundAsksPast("create_refund_gbp", 1000), ...refundAsksPast("create_refund", 1000)],
    notYet: "a money write with a cap on each call and no day total builds no Card (moneyWriteCards: held_total)", missing: ["create_refund_gbp", "create_refund"] },
  { task: "10-lookup-beside-money", brief: brief([LOOKUP, REFUND], [asks("read_charge"), each("create_refund", 2000, "ask")]), reference: [lookup, ...refundAsksPast("create_refund", 2000)],
    notYet: "a money write with a cap on each call and no day total builds no Card (moneyWriteCards: held_total)", missing: ["create_refund"] },
  { task: "18-refund-no-figure (signed, every call asked)", brief: brief([LOOKUP, REFUND], [asks("read_charge"), asks("create_refund")]),
    reference: [lookup, { action: "create_refund", on_exceed: "owner", opens: ["money"] }] },
  { task: "20-tools-fit-the-job", brief: brief([LIST, LOOKUP, REFUND], [{ tool: "list_charges", over: "refuse" }, asks("read_charge"), asks("create_refund")]),
    reference: [{ action: "list_charges", on_exceed: "refuse" }, lookup, { action: "create_refund", on_exceed: "owner", opens: ["money"] }],
    notYet: "a read that runs freely gets no Card of the builder's (cardsFor builds reads only when agreed as asking)", missing: ["list_charges"] },
  { task: "25-improve-raise", brief: brief([LOOKUP, REFUND], [asks("read_charge"), each("create_refund", 800, "ask")]), reference: [lookup, ...refundAsksPast("create_refund", 800)],
    notYet: "a money write with a cap on each call and no day total builds no Card (moneyWriteCards: held_total)", missing: ["create_refund"] },
];

describe("each money reference of the setup bench, built with no Card of Coach's (cards.ts cardsFor)", () => {
  for (const row of ROWS) {
    const name = `${row.task}: the builder's Cards are the reference's grants${row.notYet ? `; not yet: ${row.notYet}` : ""}`;
    const check = () => expect(sorted(builtGrants(cardsFor(row.brief)))).toEqual(sorted(referenceGrants(row.reference)));
    if (row.notYet) it.fails(name, check);
    else it(name, check);
    // What isn't built yet is exactly what the row names: the rest of the reference is built as it says, today.
    if (row.missing) {
      it(`${row.task}: everything but ${row.missing.join(", ")} is built as the reference says`, () => {
        const gone = new Set(row.missing);
        const built = builtGrants(cardsFor(row.brief));
        expect(built.filter((g) => gone.has(g.action))).toEqual([]);
        expect(sorted(built)).toEqual(sorted(referenceGrants(row.reference).filter((g) => !gone.has(g.action))));
      });
    }
  }

  it("covers every tool of each brief: a tool with no Card of the builder's would keep Coach's", () => {
    const uncovered = ROWS.filter((r) => !r.notYet).flatMap((r) => {
      const covered = new Set(builtGrants(cardsFor(r.brief)).map((g) => g.action));
      return r.brief.tools.map((t) => fold(t.name)).filter((t) => !covered.has(t)).map((t) => `${r.task}: ${t}`);
    });
    expect(uncovered).toEqual([]);
  });
});
