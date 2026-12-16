import { describe, expect, it } from "vitest";
import { moneyLookupsOff } from "../src/cloud/approval.js";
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
});
