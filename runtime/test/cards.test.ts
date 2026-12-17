import { describe, expect, it } from "vitest";
import { browserActCard, browserActCardID, cardsFor, lookupsCard, lookupsCardID, type Brief, type BuiltCard } from "../src/cloud/cards.js";
import { browseOpensOff, moneyLookupsOff, type ApprovalGrant } from "../src/cloud/approval.js";

// The Eval's Setup (runs 50160754833, 50168392323): a refund server and planque's managed Stripe read. read_charge is the
// lookup (planque read-only, KIFF money); list_charges is a plain read; create_refund moves money.
const BRIEF: Brief = { agent: "refunds-x", tools: [
  { name: "read_charge", readOnly: true, kiffClass: "money" },
  { name: "list_charges", readOnly: true, kiffClass: "read" },
  { name: "create_refund", readOnly: false, kiffClass: "money" },
] };
const GRANTS = [{ id: "g1", status: "connected", digest: "d", request: { tools: BRIEF.tools.map((t) => ({ name: t.name, read_only: t.readOnly })) } }] as unknown as ApprovalGrant[];
/** A Card as KIFF's draft view shows it to the precheck: each grant with KIFF's class. */
const asKiffShows = (card: BuiltCard) => ({ ...card, grants: card.grants.map((g) => ({ ...g, tool_class: BRIEF.tools.find((t) => t.name === g.action)?.kiffClass })) });
const REFUND = { id: "refund", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "create_refund", tool_class: "money", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 5000, window: "calendar_day" }] };
const READS = { id: "reads", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "list_charges", tool_class: "read" }], aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] };

describe("the one Card builder: the money lookups' Card (cards.ts)", () => {
  it("builds the Card the precheck prescribes, so the draft passes moneyLookupsOff as built", () => {
    const built = cardsFor(BRIEF);
    expect(built).toEqual([{ id: lookupsCardID("refunds-x"), subject: "refunds-x", domain: "gateway", on_exceed: "owner",
      grants: [{ action: "read_charge", opens: [{ class: "money" }] }],
      aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] }]);
    // The Eval's draft, with the built lookups' Card in place of Coach's: nothing for the lookup check to refuse.
    expect(moneyLookupsOff([REFUND, READS, ...built.map(asKiffShows)], GRANTS)).toBeUndefined();
  });

  it("takes only the lookups: a plain read and a money write stay off its Card, and a taf with none gets no Card", () => {
    expect(lookupsCard(BRIEF)!.grants.map((g) => g.action)).toEqual(["read_charge"]);
    expect(cardsFor({ agent: "a", tools: BRIEF.tools.filter((t) => t.name !== "read_charge") })).toEqual([]);
    // A tool KIFF serves no class for is never taken as a lookup: the class is KIFF's, never read from a name.
    expect(cardsFor({ agent: "a", tools: [{ name: "read_charge", readOnly: true }] })).toEqual([]);
    // Two lookups share the one Card, each its own grant.
    const two = lookupsCard({ agent: "a", tools: [...BRIEF.tools, { name: "read_payment", readOnly: true, kiffClass: "Money" }] })!;
    expect(two.grants.map((g) => g.action)).toEqual(["read_charge", "read_payment"]);
  });

  // Each of the precheck's four findings, planted on the built Card: the golden test above would have caught each.
  it("each way off the prescribed Card is what the precheck refuses", () => {
    const built = asKiffShows(lookupsCard(BRIEF)!);
    const off = (card: Record<string, unknown>) => moneyLookupsOff([REFUND, READS, card], GRANTS)?.kind;
    expect(off({ ...built, grants: built.grants.map((g) => ({ ...g, per_action_max: [{ quantity: "count", max: 1 }] })) })).toBe("opens");
    expect(off({ ...built, grants: [...built.grants, READS.grants[0]] })).toBe("shared");
    expect(off({ ...built, aggregates: [{ quantity: "count", limit: 50, window: "calendar_day" }] })).toBe("count");
    expect(off({ ...built, on_exceed: "refuse" })).toBe("on_exceed");
  });

  it("builds the browser's fill and click Card the browser check prescribes: irreversible opened, every call asked", () => {
    const brief: Brief = { agent: "shop-x", tools: [
      { name: "browse_read", readOnly: true, kiffClass: "read" },
      { name: "browse_act_hxqb", readOnly: false, kiffClass: "irreversible" },
      { name: "browse_pay", readOnly: false, kiffClass: "money" },
    ] };
    const act = browserActCard(brief)!;
    expect(act).toEqual({ id: browserActCardID("shop-x"), subject: "shop-x", domain: "gateway", on_exceed: "owner",
      grants: [{ action: "browse_act_hxqb", opens: [{ class: "irreversible" }] }],
      aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }, { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] });
    expect(cardsFor(brief).map((c) => c.id)).toEqual([browserActCardID("shop-x")]);
    expect(browseOpensOff([act])).toBeUndefined();
    // Each way off it is what the browser check refuses.
    expect(browseOpensOff([{ ...act, on_exceed: "refuse" }])?.kind).toBe("act");
    expect(browseOpensOff([{ ...act, aggregates: act.aggregates.slice(1) }])?.kind).toBe("act");
    expect(browseOpensOff([{ ...act, grants: [{ action: "browse_act_hxqb", opens: [{ class: "irreversible" }, { class: "money" }] }] }])?.kind).toBe("act");
    // A plain read, a pay or a lookup never lands on it.
    expect(cardsFor({ agent: "a", tools: [{ name: "browse_actor_list", readOnly: true, kiffClass: "read" }] })).toEqual([]);
  });
});
