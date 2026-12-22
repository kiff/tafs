import { describe, expect, it } from "vitest";
import { addressFilled, addressToFill, cardsAddressed, savedAddress } from "../src/cloud/approval.js";
import { buyingKey } from "../src/cloud/buying.js";
import { addressWords, type AgreedRule, type CardAddress } from "../src/cloud/rules.js";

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

// Bench 16 (21 Dec): the address filled is the one the person's Agree took, compared at the signature.
describe("addressToFill", () => {
  const home: CardAddress = { line1: "1 rue de la Paix", postal_code: "75002", city: "Paris", country: "FR", name: "A. Martin" };
  const other: CardAddress = { line1: "2 avenue Foch", postal_code: "75016", city: "Paris", country: "FR", name: "A. Martin" };
  const agreedRules = (deliver_to?: CardAddress, text = "") => async () => ({ state: "agreed" as const, notice: "rules-1", text, connection: [], rules: [{ tool: "browse_pay", over: "ask" as const, ...(deliver_to ? { deliver_to } : {}) }] });
  const kept = (to: CardAddress[]) => ({ tenant: "t1", store: { get: async (k: string) => (k === buyingKey("t1") ? { version: 1, profile: { buyer: { name: "A. Martin" }, deliver_to: to } } : undefined) } as never });
  it("fills the one address the notice was served with; another since, none kept, or a failed read, fills nothing", async () => {
    const served = (words?: string) => async () => words;
    expect(await addressToFill({ ...kept([home]), rulesAgreement: agreedRules() as never, servedAddress: served(addressWords(home)) })).toEqual({ address: home });
    expect(await addressToFill({ ...kept([home]), rulesAgreement: agreedRules() as never, servedAddress: served(addressWords(other)) })).toEqual({ refused: "out_of_date" });
    // Served with none written (no address kept then): one added since is never filled.
    expect(await addressToFill({ ...kept([home]), rulesAgreement: agreedRules() as never, servedAddress: served("") })).toEqual({ refused: "out_of_date" });
    // The kept address unread (a store error, never "none kept"): read again, never a fill unchecked.
    expect(await addressToFill({ ...kept([home]), rulesAgreement: agreedRules() as never, servedAddress: async () => { throw new Error("down"); } })).toEqual({ refused: "brief_unread" });
    // The agreement unread: read again, never a fill past the compare.
    expect(await addressToFill({ ...kept([home]), rulesAgreement: (async () => { throw new Error("down"); }) as never, servedAddress: served(addressWords(home)) })).toEqual({ refused: "brief_unread" });
    // None kept for the notice (one served before, or lapsed): nothing filled, whatever today's text says; read again, it keeps one.
    const said = `Browse pay: Delivers to ${addressWords(home)}.`;
    expect(await addressToFill({ ...kept([home]), rulesAgreement: agreedRules(undefined, said) as never, servedAddress: served(undefined) })).toEqual({ refused: "out_of_date" });
    expect(await addressToFill({ ...kept([home]), rulesAgreement: agreedRules() as never, servedAddress: served(undefined) })).toEqual({ refused: "out_of_date" });
    // An address the rule names is the person's own: nothing kept is needed.
    expect(await addressToFill({ ...kept([home]), rulesAgreement: agreedRules(other) as never, servedAddress: served(addressWords(other)) })).toEqual({ address: home });
    // Several kept: nothing to fill, nothing read.
    expect(await addressToFill({ ...kept([home, other]), rulesAgreement: agreedRules() as never })).toEqual({ address: undefined });
  });
});
