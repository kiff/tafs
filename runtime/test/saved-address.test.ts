import { describe, expect, it } from "vitest";
import { addressFilled, cardsAddressed, savedAddress } from "../src/cloud/approval.js";
import { buyingKey } from "../src/cloud/buying.js";
import type { AgreedRule, CardAddress } from "../src/cloud/rules.js";

// 16: a purchase goes where the person keeps their one address in Settings → Buying. Data fills it in the built set and
// the checks over it, never Coach, and only where the rule or the drafted grant names none.
describe("a purchase's address from the person's saved buying profile (approval.ts)", () => {
  const home: CardAddress = { line1: "1 rue de la Paix", postal_code: "75002", city: "Paris", country: "FR", name: "A. Martin" };
  const other: CardAddress = { line1: "2 avenue Foch", postal_code: "75016", city: "Paris", country: "FR", name: "A. Martin" };

  it("fills a checkout pay's rule that names no address, and no other rule", () => {
    const rules: AgreedRule[] = [
      { tool: "browse_pay", over: "ask", ways: ["shop_system"] },
      { tool: "list_charges", over: "refuse" },
    ];
    expect(addressFilled(rules, home)).toEqual([{ ...rules[0], deliver_to: home }, rules[1]]);
  });

  it("keeps an address the person gave on the rule, and fills nothing with no saved address", () => {
    const given: AgreedRule[] = [{ tool: "browse_pay", over: "ask", deliver_to: other }];
    expect(addressFilled(given, home)).toEqual(given);
    expect(addressFilled([{ tool: "browse_pay", over: "ask" }], undefined)).toEqual([{ tool: "browse_pay", over: "ask" }]);
  });

  it("fills a drafted purchase that names no address, and leaves every other grant and Card as drafted", () => {
    const cards = [
      { id: "pay", grants: [{ action: "browse_pay_k3", purchase: { mode: "ask_each_time", ways: ["shop_system"] } }] },
      { id: "reads", grants: [{ action: "list_k3" }] },
    ];
    expect(cardsAddressed(cards, home)).toEqual([
      { id: "pay", grants: [{ action: "browse_pay_k3", purchase: { mode: "ask_each_time", ways: ["shop_system"], deliver_to: home } }] },
      cards[1],
    ]);
    // An address already drafted stays; no saved address fills nothing.
    const drafted = [{ id: "pay", grants: [{ action: "browse_pay_k3", purchase: { mode: "ask_each_time", deliver_to: other } }] }];
    expect(cardsAddressed(drafted, home)).toEqual(drafted);
    expect(cardsAddressed(cards, undefined)).toEqual(cards);
  });

  it("reads exactly one saved address; none, several or a failed read fill nothing", async () => {
    const ctx = (kept: unknown, fails = false) => ({ tenant: "t1", store: { get: async (k: string) => { if (fails) throw new Error("down"); return k === buyingKey("t1") ? kept : undefined; } } as never });
    const profile = (to: CardAddress[]) => ({ version: 1, profile: { buyer: { name: "A. Martin" }, deliver_to: to } });
    expect(await savedAddress(ctx(profile([home])))).toEqual(home);
    expect(await savedAddress(ctx(profile([home, other])))).toBeUndefined();
    expect(await savedAddress(ctx(undefined))).toBeUndefined();
    expect(await savedAddress(ctx(profile([home]), true))).toBeUndefined();
  });
});
