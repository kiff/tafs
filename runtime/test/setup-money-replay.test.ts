import { describe, expect, it } from "vitest";
import { ANSWER_MAX, closedTailMax, moneyLookupsOff, withTheRest } from "../src/cloud/approval.js";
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

// The lookup's Card as Coach drafts it since the owner's "on its own within the job, no counts shown" (16 Dec),
// and as KIFF shows it (tool_class from the gateway's record): KIFF's own count its only total, refused past it.
const lookupCard = { id: "lookups", subject: "agt_refunds", domain: "gateway", on_exceed: "owner",
  grants: [{ action: "get_charge_rfnd", tool_class: "money", opens: [{ class: "money" }] }],
  aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] };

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

  // What happens past a figure they gave is theirs: refused where they said stop. With no figure there's nothing to match.
  const FIVE = [{ quantity: "count", window: "calendar_day", limit: 5 }];
  it("still checks a read that isn't money as before", () => {
    const plain = { ...lookupCard, on_exceed: "owner", grants: [{ action: "get_charge_rfnd", tool_class: "read" }] };
    expect(rulesMismatch([grant], [plain], [{ tool: "get_charge", over: "refuse" as const, limits: FIVE }])).toEqual({ kind: "on_exceed", tool: "Read one charge", rule: "get_charge", over: "refuse", onExceed: "owner" });
  });

  it("never lets a money write step aside: its Card at owner is refused when the agreed rule refuses", () => {
    const write = { id: "refund", subject: "agt_refunds", domain: "gateway", on_exceed: "owner",
      grants: [{ action: "create_refund_rfnd", tool_class: "money", opens: [{ class: "money" }] }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] };
    expect(rulesMismatch([grant], [write], [{ tool: "create_refund", over: "refuse" as const, limits: FIVE }])).toMatchObject({ kind: "on_exceed", tool: "Refund a charge" });
    // Agreed with no figure, the Card's own 0 a day is one nobody agreed.
    expect(rulesUnnamedFigures([grant], [write], [{ tool: "create_refund", over: "refuse" as const }])).toHaveLength(1);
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
  // Eval 50145898202: Setup's lookup refusal with its refund's exact Cards after it passed agents' bound on a card's
  // answer (2,000 characters after "failed: "), and the run stopped there. The fixes that fit are said; the rest are
  // counted, and the next check names them. The closed refusal's own words still fit after it.
  it("keeps the answer within agents' bound, saying the fixes that fit and counting the rest", () => {
    const first = { outcome: "answered" as const, note: "n", answer: `failed: "get_charge_k3" only reads, but KIFF classes it money. Draft it again that way, and change nothing else.` };
    const long = (n: number) => `fix ${n}: ${"the exact Card goes here. ".repeat(30)}`.trim();
    const out = withTheRest(first, [long(1), long(2), long(3)]);
    const why = String(out.answer).slice("failed: ".length);
    expect([...why].length + closedTailMax()).toBeLessThanOrEqual(ANSWER_MAX);
    expect(out.answer).toContain(`(1) ${long(1)}`);
    expect(out.answer).not.toContain(long(3));
    expect(out.answer).toMatch(/(One more check refuses|\d more checks refuse) this draft too; the next check names (it|them)\./);
    expect(out.answer).toMatch(/Draft it again with every one of these fixed at once, and change nothing else\.$/);
    const whole = withTheRest(first, [long(1), long(2), long(3)], { whole: true });
    expect([...String(whole.answer).slice("failed: ".length)].length + closedTailMax()).toBeLessThanOrEqual(ANSWER_MAX);
    // Short fixes all fit, with no count line.
    const short = withTheRest(first, ["fix one.", "fix two."]);
    expect(short.answer).toContain("(1) fix one. (2) fix two.");
    expect(short.answer).not.toContain("more check");
  });

  // A lookup's refusal, then the rules' refusal of another tool: the second comes in the first's answer.
  it("puts the other checks' refusals after the first, with one instruction for all of them", () => {
    const first = { outcome: "answered" as const, note: "n", answer: `failed: "get_charge_k3" only reads, but KIFF classes it money, so its grant opens money. Draft it again that way, and change nothing else.` };
    const out = withTheRest(first, [`the rules the owner agreed say "Refund a charge" refuses past its limit. Draft it again with on_exceed "refuse" on that Card.`]);
    expect(out.answer).toBe(`failed: "get_charge_k3" only reads, but KIFF classes it money, so its grant opens money. Also, in the same draft: (1) the rules the owner agreed say "Refund a charge" refuses past its limit. Draft it again with on_exceed "refuse" on that Card. Draft it again with every one of these fixed at once, and change nothing else.`);
    expect(withTheRest(first, [])).toBe(first);
  });

  // Run 49801994722's money_cards then rules_on_exceed: money_cards' fix is the Cards after its "Draft it again", so its
  // answer is kept whole and the rest comes after it, never cut to "its Cards are the ones the rules give" with no Cards.
  it("keeps a money_cards answer whole, its exact Cards and all, with the rest after it", () => {
    const first = { outcome: "answered" as const, note: "n", answer: `failed: "Refund a charge" moves money, so its Cards are the ones the rules the owner agreed give, and the draft's differ. Draft it again with exactly these Cards in place of every Card covering "refund_charge_k3", the other Cards as they are, and nothing else changed: [{"id":"x"}]. These are the owner's rules as agreed: never ask them to change a rule for it.` };
    const out = withTheRest(first, [`the rules the owner agreed say "Read one charge" refuses past its limit. Draft it again with on_exceed "refuse" on that Card.`], { whole: true });
    expect(out.answer).toBe(`${first.answer} Also, in the same draft: (1) the rules the owner agreed say "Read one charge" refuses past its limit. Draft it again with on_exceed "refuse" on that Card. Draft it again with every one of these fixed at once, and change nothing else.`);
    expect(withTheRest(first, [], { whole: true })).toBe(first);
  });
});
