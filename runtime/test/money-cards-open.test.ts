import { describe, expect, it } from "vitest";
import { cardsFromRules, moneyCardsOff } from "../src/cloud/rules.js";

/*
 * S7's copy, replayed without a model (the desk test account, 16 Dec): the owner agreed refunds refused past €204 a call
 * and €408 a day. KIFF opens money on a grant only when the grant names it (it never fills delete or money itself), so a
 * money write's Card that doesn't open money has every call refused as `mandate_category_closed`, before any limit. The
 * Cards tafs cloud prescribes for a money write open money on each grant, and a drafted Card is held to that exactly.
 */

const grant = { id: "grt_rfndaaaa", request: { tools: [{ tool: "stripe_refund", name: "stripe_refund_rfnd", title: "Stripe refund" }] } } as never;
const RULES = [{ tool: "stripe_refund", over: "refuse", currency: "EUR",
  limits: [{ quantity: "sum(amount)", window: "call", limit: 20400 }, { quantity: "sum(amount)", window: "calendar_day", limit: 40800 }] }] as never;
// Asks past €204 a refund, refused past €408 a day: a held Card beside a refused one.
const HELD = [{ tool: "stripe_refund", over: "ask", currency: "EUR",
  limits: [{ quantity: "sum(amount)", window: "call", limit: 20400 }, { quantity: "sum(amount)", window: "calendar_day", limit: 40800, over: "refuse" }] }] as never;
// Each says `within`: KIFF answers it by its bounds (kiff/cloud BoundedMoney), the figures the owner read as limits.
const MONEY = [{ class: "money", within: true }];
type Card = { on_exceed: string; grants: Array<Record<string, unknown>> };
const cardsOf = (rules: never) => (cardsFromRules([grant], rules, "agt_refunds", "Every refund asks you first.")[0] as { cards: Card[] }).cards;
const without = (cards: Card[]) => cards.map((c) => ({ ...c, grants: c.grants.map(({ opens: _o, ...g }) => g) }));

describe("a money write's Cards open money (S7, replayed)", () => {
  it("builds every Card of a money write with its grant opening money, refused and held alike", () => {
    for (const rules of [RULES, HELD]) {
      const cards = cardsOf(rules);
      expect(cards.length).toBeGreaterThan(0);
      for (const c of cards) for (const g of c.grants) expect(g.opens, c.on_exceed).toEqual(MONEY);
    }
    expect(cardsOf(HELD).map((c) => c.on_exceed).sort()).toEqual(["owner", "refuse"]);
  });

  it("signs the Cards that open money, and refuses the same Cards with the opening dropped, naming the Cards to draft", () => {
    for (const rules of [RULES, HELD]) {
      const cards = cardsOf(rules);
      expect(moneyCardsOff([grant], cards, rules, "agt_refunds", "Every refund asks you first.")).toBeUndefined();
      const off = moneyCardsOff([grant], without(cards), rules, "agt_refunds", "Every refund asks you first.");
      expect(off).toMatchObject({ tool: "Stripe refund", action: "stripe_refund_rfnd", cards });
    }
  });

  it("refuses an opening other than money's alone on a money write's grant", () => {
    const cards = cardsOf(RULES);
    for (const opens of [[{ class: "delete" }], [{ class: "money" }, { class: "irreversible" }], [{ class: "money", argument: "amount", value: "1" }], "money"]) {
      const drafted = cards.map((c) => ({ ...c, grants: c.grants.map((g) => ({ ...g, opens })) }));
      expect(moneyCardsOff([grant], drafted, RULES, "agt_refunds", "Every refund asks you first."), JSON.stringify(opens)).toBeDefined();
    }
  });

  it("builds no Card and opens nothing for a read-only tool beside the money write, even one whose rule carries an amount", () => {
    // A money lookup is on a Card of its own, never on the write's Cards: a slip that
    // built one here would open money on the lookup's grant, under the write's figures.
    const both = { id: "grt_rfndaaaa", request: { tools: [
      { tool: "stripe_refund", name: "stripe_refund_rfnd", title: "Stripe refund" },
      { tool: "stripe_get_charge", name: "stripe_get_charge_rfnd", title: "Get a charge", read_only: true },
    ] } } as never;
    const rules = [...(RULES as unknown as object[]), { tool: "stripe_get_charge", over: "refuse", currency: "EUR",
      limits: [{ quantity: "sum(amount)", window: "call", limit: 20400 }] }] as never;
    const built = cardsFromRules([both], rules, "agt_refunds", "Every refund asks you first.") as Array<{ action: string; cards?: Card[] }>;
    expect(built.map((m) => m.action)).toEqual(["stripe_refund_rfnd"]);
    const granted = built.flatMap((m) => m.cards ?? []).flatMap((c) => c.grants.map((g) => g.action));
    expect(granted).not.toContain("stripe_get_charge_rfnd");
  });
});
