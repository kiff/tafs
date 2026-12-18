import { describe, expect, it } from "vitest";
import { LOOKUP_FAULTS, moneyLookupFaults, moneyLookupsOff } from "../src/cloud/approval.js";

// The Play review account's Refunds, version 4 (18 Dec): Coach put "Lists recent charges" and "Looks up a charge" on the
// reads Card, with KIFF's count, as plain reads. KIFF decides both as money at the call, and that Card opens none, so every
// lookup was refused and the taf could find nothing to refund. The draft's view carried no tool_class for them, so the
// lookups check read them as plain reads. KIFF's connection list serves each tool's class: a read it classes money is a
// lookup, whatever the draft's view shows, and goes on the lookups' Card.
describe("a money lookup on the reads Card, read by KIFF's served class", () => {
  const grant = { id: "grt_rfndaaaa", request: { tools: [
    { tool: "list_charges", name: "list_charges_rfnd", read_only: true },
    { tool: "stripe_api_read", name: "read_charge_rfnd", read_only: true },
    { tool: "list_customers", name: "list_customers_rfnd", read_only: true },
    { tool: "create_refund", name: "create_refund_rfnd" },
  ] } } as never;
  const reads = { id: "reads", subject: "agt_refunds", domain: "gateway", on_exceed: "refuse",
    grants: [{ action: "list_charges_rfnd" }, { action: "read_charge_rfnd" }, { action: "list_customers_rfnd" }],
    aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] };
  const classes = new Map([["list_charges_rfnd", "money"], ["read_charge_rfnd", "money"], ["list_customers_rfnd", "read"]]);

  it("refuses money lookups on the reads Card when KIFF's list classes them money", () => {
    expect(moneyLookupsOff([reads], [grant])).toBeUndefined();
    expect(moneyLookupsOff([reads], [grant], classes)).toEqual({ tool: "list_charges_rfnd", kind: "opens" });
  });

  it("takes them on the lookups' Card, beside a reads Card of plain reads", () => {
    const lookups = { id: "lookups", subject: "agt_refunds", domain: "gateway", on_exceed: "owner",
      grants: [{ action: "list_charges_rfnd", opens: [{ class: "money" }] }, { action: "read_charge_rfnd", opens: [{ class: "money" }] }],
      aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] };
    const plain = { ...reads, grants: [{ action: "list_customers_rfnd" }] };
    expect(moneyLookupsOff([plain, lookups], [grant], classes)).toBeUndefined();
    // Opening money on the reads Card itself, as the taf's own answer suggested, is still refused: shared with plain reads.
    const opened = { ...reads, grants: reads.grants.map((g) => (g.action === "list_customers_rfnd" ? g : { ...g, opens: [{ class: "money" }] })) };
    expect(moneyLookupsOff([opened], [grant], classes)).toMatchObject({ kind: "shared" });
  });

  it("reads a tool KIFF marks unknown, or no class, as before: the draft's view decides", () => {
    expect(moneyLookupsOff([reads], [grant], new Map([["list_customers_rfnd", "read"]]))).toBeUndefined();
    // A write KIFF classes money is a refund's, never a lookup.
    const refund = { id: "r", on_exceed: "refuse", grants: [{ action: "create_refund_rfnd" }], aggregates: [] };
    expect(moneyLookupsOff([refund], [grant], new Map([["create_refund_rfnd", "money"]]))).toBeUndefined();
  });

  // A Setup Eval, 18 Dec: the refusal named the rule, not the field, and Coach's redraft of the charge read missed it twice.
  // Every fault on every Card covering a lookup is said, as the draft has it beside what it needs, by Card id.
  it("says each field a lookup's Card gets wrong, as drafted, on every Card at once", () => {
    const lookups = { id: "lookups", subject: "agt_refunds", domain: "gateway", on_exceed: "refuse",
      grants: [{ action: "list_charges_rfnd", opens: [{ class: "money" }] }, { action: "read_charge_rfnd", opens: [{ class: "money", argument: "amount" }], per_action_max: [{ quantity: "count", max: 1 }] }],
      aggregates: [{ quantity: "count", limit: 50, window: "calendar_day" }] };
    // The reads Card: both lookups open nothing, it shares them with a plain read, and it refuses past its count.
    // The lookups' Card: the charge read's opening and cap, the owner's total, and refuse.
    expect(moneyLookupFaults([reads, lookups], [grant], classes)).toEqual([
      `Card "reads": "list_charges_rfnd" opens null, "read_charge_rfnd" opens null, also covers "list_customers_rfnd", to move to another Card, on_exceed "refuse"`,
      `Card "lookups": "read_charge_rfnd" opens [{"class":"money","argument":"amount"}], "read_charge_rfnd" has a per_action_max, a total of its own, where KIFF adds its count, on_exceed "refuse"`,
    ]);
    expect(LOOKUP_FAULTS([`Card "a": on_exceed "refuse"`, `Card 2: also covers "x", to move to another Card`])).toBe(`As drafted, Card "a": on_exceed "refuse"; Card 2: also covers "x", to move to another Card.`);
    // A lookups' Card as it must be has no fault, and says nothing.
    const right = { ...lookups, on_exceed: "owner", grants: lookups.grants.map((g) => ({ action: g.action, opens: [{ class: "money" }] })),
      aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] };
    expect(moneyLookupFaults([{ ...reads, grants: [{ action: "list_customers_rfnd" }] }, right], [grant], classes)).toEqual([]);
    // Nor with no total at all: KIFF adds its count on accept (2.4 (b)).
    expect(moneyLookupFaults([{ ...reads, grants: [{ action: "list_customers_rfnd" }] }, { ...right, aggregates: [] }], [grant], classes)).toEqual([]);
    expect(LOOKUP_FAULTS([])).toBe("");
  });
});
