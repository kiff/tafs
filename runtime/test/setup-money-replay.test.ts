import { describe, expect, it } from "vitest";
import { moneyLookupsOff, withTheRest } from "../src/cloud/approval.js";
import { rulesMismatch, rulesUnnamedFigures } from "../src/cloud/rules.js";

/*
 * Setup alone's money drafts, replayed without a model (runs 49782150662, 49794504345 and 49801994722 on the refunds taf).
 * The rules notice wrote the charge lookup as a read that refuses past its limit ("Read one charge"), while KIFF makes a
 * money lookup's Card hold every call for the owner (moneyLookupsOff: count 0, on_exceed "owner"). No draft could pass
 * both checks, so each redraft fixed one and broke the other: money_lookup, then rules_on_exceed, then money_lookup again.
 * A money lookup's Card is moneyLookupsOff's alone; the rules checks leave it be, whatever over the notice wrote.
 */

const grant = { id: "grt_rfndaaaa", request: { tools: [
  { tool: "get_charge", name: "get_charge_rfnd", read_only: true, title: "Read one charge" },
  { tool: "create_refund", name: "create_refund_rfnd", title: "Refund a charge" },
] } } as never;

// The lookup's Card exactly as draft-the-card@96 drafts it, and as KIFF shows it (tool_class from the gateway's record).
const lookupCard = { id: "lookups", subject: "agt_refunds", domain: "gateway", on_exceed: "owner",
  grants: [{ action: "get_charge_rfnd", tool_class: "money", opens: [{ class: "money" }] }],
  aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] };

describe("Setup's charge lookup, replayed", () => {
  it("passes KIFF's lookup shape", () => {
    expect(moneyLookupsOff([lookupCard], [grant])).toBeUndefined();
  });

  it("isn't refused by the rules' on_exceed when the notice wrote the lookup as a read that refuses (run 49801994722, L89)", () => {
    const rules = [{ tool: "get_charge", over: "refuse" as const }];
    expect(rulesMismatch([grant], [lookupCard], rules)).toBeUndefined();
    expect(rulesUnnamedFigures([grant], [lookupCard], rules)).toEqual([]);
  });

  it("nor when the notice gave the read a day's count, KIFF's or the owner's", () => {
    const rules = [{ tool: "get_charge", over: "refuse" as const, limits: [{ quantity: "count", window: "calendar_day", limit: 10000, over: "refuse" as const }] }];
    expect(rulesMismatch([grant], [lookupCard], rules)).toBeUndefined();
  });

  it("still checks a read that isn't money as before", () => {
    const plain = { ...lookupCard, grants: [{ action: "get_charge_rfnd", tool_class: "read" }] };
    expect(rulesMismatch([grant], [plain], [{ tool: "get_charge", over: "refuse" as const }])).toEqual({ kind: "on_exceed", tool: "Read one charge", over: "refuse", onExceed: "owner" });
  });

  it("never lets a money write step aside: its Card at owner is refused when the agreed rule refuses", () => {
    const write = { id: "refund", subject: "agt_refunds", domain: "gateway", on_exceed: "owner",
      grants: [{ action: "create_refund_rfnd", tool_class: "money", opens: [{ class: "money" }] }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] };
    expect(rulesMismatch([grant], [write], [{ tool: "create_refund", over: "refuse" as const }])).toMatchObject({ kind: "on_exceed", tool: "Refund a charge" });
  });
});

describe("a browser's fill and click, replayed", () => {
  // The same deadlock: browseOpensOff holds browse_act's Card to asking each call, and the notice's browser rule said refuse.
  const browse = { id: "grt_brwsaaaa", request: { tools: [{ tool: "browse_act", name: "browse_act_brws", title: "Fill and click on a page" }] } } as never;
  const actCard = { id: "act", subject: "agt_shop", domain: "gateway", on_exceed: "owner",
    grants: [{ action: "browse_act_brws", opens: [{ class: "irreversible" }] }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] };
  it("isn't refused by the rules' on_exceed when the notice wrote it as refusing", () => {
    expect(rulesMismatch([browse], [actCard], [{ tool: "browse_act", over: "refuse" as const }])).toBeUndefined();
  });
});

describe("one answer for every fix (withTheRest)", () => {
  // Run 49801994722's money_cards then rules_on_exceed: the second now comes in the first's answer.
  it("puts the other checks' refusals after the first, with one instruction for all of them", () => {
    const first = { outcome: "answered" as const, note: "n", answer: `failed: "Refund a charge" moves money, so its Cards are the ones the rules the owner agreed give. Draft it again with exactly these Cards, and change nothing else.` };
    const out = withTheRest(first, [`the rules the owner agreed say "Read one charge" refuses past its limit. Draft it again with on_exceed "refuse" on that Card.`]);
    expect(out.answer).toBe(`failed: "Refund a charge" moves money, so its Cards are the ones the rules the owner agreed give. Also, in the same draft: (1) the rules the owner agreed say "Read one charge" refuses past its limit. Draft it again with on_exceed "refuse" on that Card. Draft it again with every one of these fixed at once, and change nothing else.`);
    expect(withTheRest(first, [])).toBe(first);
  });
});
