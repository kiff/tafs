/**
 * "The agreement → the Cards an approval takes": each row a fixed rule the owner agreed and the exact Cards it gives a money
 * tool (rules.ts cardsFromRules), or the exact reason it gives none, and each check a drafted Card meets, with the Cards
 * written out by hand. No model, no network.
 */
import { describe, expect, it } from "vitest";
import { askUnheld, cardsFromRules, moneyCardsOf, moneyCardsOff, moneyUnopened, payRulesOff, payShapeOff, readsCountDropped, rulesMismatch, rulesOf, rulesUnnamedFigures, type AgreedRule } from "../src/cloud/rules.js";
import { browseOpensOff, moneyLookupsOff, type ApprovalGrant } from "../src/cloud/approval.js";

const AGENT = "refunds-x";
const granted = (...tools: Array<{ tool?: string; name: string; read_only?: boolean }>) => [{ id: "grt_k3zz", status: "connected", digest: "d", request: { tools } }] as unknown as ApprovalGrant[];
const GRANTS = granted({ name: "create_refund" }, { name: "read_charge", read_only: true }, { name: "list_charges", read_only: true });
const sum = (window: string, limit: number, over?: "ask" | "refuse", per?: string) => ({ quantity: "sum(amount)", window, limit, ...(over ? { over } : {}), ...(per ? { per } : {}) });
const count = (window: string, limit: number, over?: "ask" | "refuse") => ({ quantity: "count", window, limit, ...(over ? { over } : {}) });
/** The refund's refused Card as moneyCardsOf builds it: each call's cap as per_action_max, the totals as aggregates. */
const refused = (action: string, caps: number[], aggregates: unknown[]) => ({
  id: `${AGENT}-${action}-refused`, subject: AGENT, domain: "gateway", on_exceed: "refuse",
  grants: [{ action, opens: [{ class: "money", within: true }], ...(caps.length ? { per_action_max: caps.map((max) => ({ quantity: "sum(amount)", max })) } : {}) }],
  aggregates,
});
/** The Cards the agreed rules give each money tool, all together. */
const cardsOf = (rules: AgreedRule[], grants = GRANTS) => cardsFromRules(grants, rules, AGENT).flatMap((m) => ("cards" in m ? m.cards : []));
const DAY = { quantity: "sum(amount)", limit: 20000, window: "calendar_day" };

describe("the agreed rules → a money tool's Cards (rules.ts cardsFromRules)", () => {
  // A rule with no figure that doesn't ask each time reads "Goes ahead without asking you": it says nothing of what happens past
  // a limit, so neither answer on its Card is another than the one agreed. KIFF adds its own count to such a Card and asks past
  // it, and takes a plain write with no total only on a Card that asks: held to "refuse", "do this for each one" had no Card.
  it("takes either answer past KIFF's own count under a rule with no figure, for a read and a write", () => {
    const guard = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };
    const day = { quantity: "count", limit: 50, window: "calendar_day" };
    for (const tool of [{ name: "outlook_query_emails", read_only: true }, { name: "outlook_send_email" }]) {
      const grants = [{ id: "g1", status: "connected", digest: "d", request: { tools: [tool] } }] as unknown as ApprovalGrant[];
      const card = (onExceed: string | undefined, aggregates: unknown[]) => ({ id: `${AGENT}-c`, subject: AGENT, domain: "gateway", ...(onExceed ? { on_exceed: onExceed } : {}), grants: [{ action: tool.name, gate: "limits" }], aggregates });
      const rule = (over: "ask" | "refuse", limits?: unknown[]) => readsCountDropped(rulesOf({ type: "notice", rules: [{ tool: tool.name, over, ...(limits ? { limits } : {}) }] })!, grants);
      for (const onExceed of [undefined, "owner", "refuse"]) expect(rulesMismatch(grants, [card(onExceed, [guard])], rule("refuse")), `${tool.name}/${onExceed}`).toBeUndefined();
      // A figure of the person's keeps its answer, KIFF's count beside it or not.
      expect(rulesMismatch(grants, [card("owner", [guard, day])], rule("refuse", [{ ...day }])), tool.name).toMatchObject({ kind: "on_exceed", over: "refuse", onExceed: "owner" });
      expect(rulesMismatch(grants, [card("refuse", [day])], rule("ask", [{ ...day }])), tool.name).toMatchObject({ kind: "on_exceed", over: "ask", onExceed: "refuse" });
      // Asks each time: a Card that refuses would refuse the ask, so it's still matched.
      expect(rulesMismatch(grants, [card("refuse", [guard])], rule("ask")), tool.name).toMatchObject({ kind: "on_exceed", over: "ask", onExceed: "refuse" });
    }
    // KIFF's own count written on a read with "then ask" is KIFF's too, whatever answer the Card gives.
    const reads = [{ id: "g1", status: "connected", digest: "d", request: { tools: [{ name: "outlook_query_emails", read_only: true }] } }] as unknown as ApprovalGrant[];
    for (const over of ["ask", "refuse"] as const) for (const onExceed of ["owner", "refuse"]) {
      const rules = readsCountDropped(rulesOf({ type: "notice", rules: [{ tool: "outlook_query_emails", over, limits: [{ quantity: "count", window: "calendar_day", limit: 10000 }] }] })!, reads);
      expect(rulesMismatch(reads, [{ id: "c", subject: AGENT, on_exceed: onExceed, grants: [{ action: "outlook_query_emails", gate: "limits" }], aggregates: [guard] }], rules), `${over}/${onExceed}`).toBeUndefined();
    }
  });

  // Limits carried exactly (run 10: a read signed on a 10,000/day count in place of the agreed 500 a day; run 14: a
  // revised Card without its opening). Each refused figure on the refused Card, as stated: the cap on each call, the day's total.
  it("refused past €50 a call and €200 a day is one refused Card with exactly those figures", () => {
    expect(cardsOf([{ tool: "create_refund", over: "refuse", limits: [sum("call", 5000), sum("calendar_day", 20000)] }])).toEqual([refused("create_refund", [5000], [DAY])]);
  });

  // Two limits on one tool. A figure that asks goes on the held Card, as the owner set it; a held Card with no amount of its
  // own carries the refused Card's cap on each call (KIFF bounds every money Card), and past it the refused Card wins.
  it("an asked figure is a held Card beside the refused one, carrying the refused cap only where it bounds no amount", () => {
    const base = [sum("call", 5000, "refuse"), sum("calendar_day", 20000, "refuse")];
    const heldCard = (caps: number[], aggregates: unknown[]) => ({
      id: `${AGENT}-create_refund-held`, subject: AGENT, domain: "gateway", on_exceed: "owner",
      grants: [{ action: "create_refund", opens: [{ class: "money", within: true }], per_action_max: caps.map((max) => ({ quantity: "sum(amount)", max })) }], aggregates,
    });
    // Asks past €20 a call: its own cap, nothing copied.
    const two: AgreedRule[] = [{ tool: "create_refund", over: "refuse", limits: [...base, sum("call", 2000, "ask")] }];
    const pair = cardsOf(two);
    expect(pair).toEqual([refused("create_refund", [5000], [DAY]), heldCard([2000], [])]);
    // Asks past 5 refunds a day: a count bounds no amount, so the held Card carries the refused €50 cap beside it.
    expect(cardsOf([{ tool: "create_refund", over: "refuse", limits: [...base, count("calendar_day", 5, "ask")] }]))
      .toEqual([refused("create_refund", [5000], [DAY]), heldCard([5000], [{ quantity: "count", limit: 5, window: "calendar_day" }])]);
  });

  // The approval check reads each cap as its own figure: €20 asks on the held Card, €50 refuses on the refused one.
  it("two limits on one tool are each held on the Card of its own answer, and no other pair is signed", () => {
    const two: AgreedRule[] = [{ tool: "create_refund", over: "refuse", limits: [sum("call", 5000, "refuse"), sum("calendar_day", 20000, "refuse"), sum("call", 2000, "ask")] }];
    const pair = cardsOf(two);
    const capped = (cards: typeof pair, max: (onExceed: string) => number) => cards.map((c) => ({ ...c, grants: [{ ...c.grants[0]!, per_action_max: [{ quantity: "sum(amount)", max: max(c.on_exceed) }] }] }));
    expect(rulesMismatch(GRANTS, pair, two)).toBeUndefined();
    expect(moneyCardsOff(GRANTS, pair, two, AGENT)).toBeUndefined();
    // A figure of that shape the owner didn't agree (€30) is refused.
    expect(rulesMismatch(GRANTS, capped(pair, (o) => (o === "owner" ? 3000 : 5000)), two)).toBeDefined();
    // Each agreed figure is on a Card: the held Card alone (no €50 refused) or the refused Card alone (no €20 asked) is refused.
    expect(rulesMismatch(GRANTS, pair.filter((c) => c.on_exceed === "owner"), two)).toMatchObject({ kind: "figure", agreed: 5000 });
    expect(rulesMismatch(GRANTS, pair.filter((c) => c.on_exceed === "refuse"), two)).toMatchObject({ kind: "figure", agreed: 2000 });
    // The two caps swapped across the Cards (€50 held, €20 refused) are refused: each cap is on the Card of its own answer.
    const swapped = capped(pair, (o) => (o === "owner" ? 5000 : 2000));
    expect(rulesMismatch(GRANTS, swapped, two)).toBeDefined();
    expect(moneyCardsOff(GRANTS, swapped, two, AGENT)).toBeDefined();
  });

  // A per-item total keeps its item, window and figure exactly.
  it("a total for each order keeps its per, window and limit, beside a total over the whole window", () => {
    const limits = [sum("call", 5000), sum("lifetime", 10000, undefined, "order_id")];
    expect(cardsOf([{ tool: "create_refund", over: "refuse", limits: [...limits, sum("calendar_day", 20000)] }]))
      .toEqual([refused("create_refund", [5000], [{ quantity: "sum(amount)", limit: 10000, window: "lifetime", per: "order_id" }, DAY])]);
    // Alone, a total for each item is never the person's: a money call runs on its own only inside a total over the whole
    // window that they signed, so the rules say neither, and Coach asks.
    expect(cardsOf([{ tool: "create_refund", over: "refuse", limits }])).toEqual([]);
  });

  // Figures that give no Card KIFF signs build none and say why: the person's figure to change, never one added here.
  it("figures KIFF can't bound build nothing, with the exact reason", () => {
    const why = (limits: AgreedRule["limits"]) => moneyCardsOf({ tool: "create_refund", over: "refuse", limits }, "create_refund", AGENT);
    expect(why([sum("call", 5000)])).toBe("refused_total");
    expect(why([sum("call", 5000), count("calendar_day", 10)])).toEqual(expect.any(Array));
    expect(why([sum("call", 5000, "ask"), count("calendar_day", 10)])).toBe("refused_bound");
    expect(why([sum("calendar_day", 20000), count("calendar_day", 5, "ask")])).toBe("held_bound");
    // A total for each item stands for no total over the window, and a cap that asks isn't "ask me each time".
    expect(why([sum("call", 5000), sum("lifetime", 10000, undefined, "order_id"), sum("call", 2000, "ask")])).toBe("refused_total");
    expect(cardsFromRules(GRANTS, [{ tool: "create_refund", over: "refuse", limits: [sum("call", 5000)] }], AGENT)).toMatchObject([{ action: "create_refund", unbuilt: "refused_total" }]);
  });

  it("each money write gets its own Cards, a read none whatever its rule says, and each app's tool is read by its own grant", () => {
    const limits = [sum("call", 5000), sum("calendar_day", 20000)];
    const rules: AgreedRule[] = ["create_refund", "create_credit", "list_charges"].map((tool) => ({ tool, over: "refuse", limits }));
    expect(cardsOf(rules, granted({ name: "create_refund" }, { name: "create_credit" }, { name: "list_charges", read_only: true })).map((c) => c.id))
      .toEqual([`${AGENT}-create_refund-refused`, `${AGENT}-create_credit-refused`]);
    const two = [
      { id: "grt_aaaa1", status: "connected", digest: "d", request: { tools: [{ tool: "create_refund", name: "create_refund_aaaa" }] } },
      { id: "grt_bbbb1", status: "connected", digest: "d", request: { tools: [{ tool: "create_credit", name: "create_credit_bbbb" }] } },
    ] as unknown as ApprovalGrant[];
    expect(cardsFromRules(two, rules, AGENT).map((m) => [m.action, "cards" in m])).toEqual([["create_refund_aaaa", true], ["create_credit_bbbb", true]]);
  });
});

describe("each check a drafted Card meets, on the Card it prescribes and one term off it", () => {
  // A money lookup (planque read-only, KIFF money): its own Card, opening money, held for the owner, with no total of its own.
  it("a money lookup's Card (moneyLookupsOff)", () => {
    const lookup = { action: "read_charge", tool_class: "money", opens: [{ class: "money" }] };
    const card = { id: "lookups", subject: AGENT, domain: "gateway", on_exceed: "owner", grants: [lookup], aggregates: [] as unknown[] };
    const refund = { id: "refund", subject: AGENT, on_exceed: "refuse", grants: [{ action: "create_refund", tool_class: "money", opens: [{ class: "money", within: true }] }], aggregates: [{ ...DAY, limit: 5000 }] };
    const reads = { id: "reads", subject: AGENT, on_exceed: "refuse", grants: [{ action: "list_charges", tool_class: "read" }], aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] };
    const off = (c: Record<string, unknown>) => moneyLookupsOff([refund, reads, c], GRANTS)?.kind;
    expect(off(card)).toBeUndefined();
    expect(off({ ...card, grants: [{ ...lookup, per_action_max: [{ quantity: "count", max: 1 }] }] })).toBe("opens");
    expect(off({ ...card, grants: [lookup, reads.grants[0]] })).toBe("shared");
    expect(off({ ...card, aggregates: [{ quantity: "count", limit: 50, window: "calendar_day" }] })).toBe("count");
    expect(off({ ...card, on_exceed: "refuse" })).toBe("on_exceed");
  });

  // The browser's fill and click: KIFF classes it irreversible until reviewed, so every call asks.
  it("a fill and click's Card (browseOpensOff)", () => {
    const act = { id: "acts", subject: "shop-x", domain: "gateway", on_exceed: "owner", grants: [{ action: "browse_act_hxqb", opens: [{ class: "irreversible" }] }],
      aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] };
    expect(browseOpensOff([act])).toBeUndefined();
    expect(browseOpensOff([{ ...act, on_exceed: "refuse" }])?.kind).toBe("act");
    expect(browseOpensOff([{ ...act, aggregates: [] }])?.kind).toBe("act");
    expect(browseOpensOff([{ ...act, grants: [{ action: "browse_act_hxqb", opens: [{ class: "irreversible" }, { class: "money" }] }] }])?.kind).toBe("act");
  });

  // A pay's Card is its purchase rule alone: the agreed figures and ways, no cap and no total beside them.
  it("a checkout pay's Card (payRulesOff, payShapeOff)", () => {
    const ways = ["card_on_page", "shop_system"] as AgreedRule["ways"];
    const rule: AgreedRule = { tool: "browse_pay", over: "refuse", ways, limits: [sum("call", 5000), sum("calendar_day", 20000), count("calendar_day", 3)] };
    const grants = granted({ tool: "browse_pay", name: "browse_pay_k3zz" });
    const purchase = { mode: "within_limits", currency: "EUR", categories: ["stationery_stores_office_and_school_supply_stores"], per_purchase: 5000, per_day: 20000, purchases_per_day: 3, ways };
    const g = { action: "browse_pay_k3zz", opens: [{ class: "money" }], purchase };
    const card = { id: "pay", subject: "shop-x", domain: "gateway", on_exceed: "owner", grants: [g], aggregates: [] as unknown[] };
    const off = (c: unknown) => payRulesOff(grants, [c], [rule], ways)?.kind;
    expect(off(card)).toBeUndefined();
    expect(payShapeOff([card])).toBeUndefined();
    expect(browseOpensOff([card])).toBeUndefined();
    expect(off({ ...card, grants: [{ ...g, per_action_max: [{ quantity: "count", max: 1 }] }] })).toBe("purchase");
    expect(off({ ...card, aggregates: [{ quantity: "count", limit: 6, window: "calendar_day" }] })).toBe("total");
    expect(off({ ...card, grants: [{ ...g, purchase: { ...purchase, purchases_per_day: 6 } }] })).toBe("purchase");
    expect(off({ ...card, grants: [{ ...g, purchase: { ...purchase, ways: ["shop_page"] } }] })).toBe("purchase");
    expect(payShapeOff([{ ...card, aggregates: [{ quantity: "count", limit: 6, window: "calendar_day" }] }])?.kind).toBe("total");
    // A rule that asks makes every purchase ask.
    const asks: AgreedRule = { ...rule, over: "ask", limits: [] };
    const asking = { ...card, grants: [{ ...g, purchase: { mode: "ask_each_time", currency: "EUR", categories: purchase.categories, ways } }] };
    expect(payRulesOff(grants, [asking], [asks], ways)).toBeUndefined();
  });

  // A money write agreed as asking each time, with no amount: held, a count of 0 asked, opening money and never within.
  it("a money write agreed as asking each time, with no amount (moneyUnopened, askUnheld, rulesUnnamedFigures)", () => {
    const rules: AgreedRule[] = [{ tool: "create_refund", over: "ask" }, { tool: "list_charges", over: "refuse" }];
    const asking = { id: "asking", subject: AGENT, domain: "gateway", on_exceed: "owner", grants: [{ action: "create_refund", opens: [{ class: "money" }] }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] };
    expect(moneyUnopened(GRANTS, [asking], rules)).toBeUndefined();
    expect(askUnheld(GRANTS, [asking], rules)).toBeUndefined();
    expect(rulesMismatch(GRANTS, [asking], rules)).toBeUndefined();
    // The count of 0 is the rule as agreed, never a figure the owner didn't read; any other count is one.
    expect(rulesUnnamedFigures(GRANTS, [asking], rules)).toEqual([]);
    expect(rulesUnnamedFigures(GRANTS, [{ ...asking, aggregates: [{ quantity: "count", limit: 5, window: "calendar_day" }] }], rules)).toMatchObject([{ limit: 5, window: "calendar_day" }]);
  });
});
