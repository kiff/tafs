import { describe, expect, it } from "vitest";
import { savedAddress } from "../src/cloud/approval.js";
import { buyingKey } from "../src/cloud/buying.js";
import { type CardAddress } from "../src/cloud/rules.js";

// A purchase goes where the person keeps their one address in Settings → Buying: data says which, never Coach.
describe("a purchase's address from the person's saved buying profile (approval.ts)", () => {
  const home: CardAddress = { line1: "1 rue de la Paix", postal_code: "75002", city: "Paris", country: "FR", name: "A. Martin" };
  const other: CardAddress = { line1: "2 avenue Foch", postal_code: "75016", city: "Paris", country: "FR", name: "A. Martin" };

  it("reads exactly one saved address; none, several or a failed read fill nothing", async () => {
    const ctx = (kept: unknown, fails = false) => ({ tenant: "t1", store: { get: async (k: string) => { if (fails) throw new Error("down"); return k === buyingKey("t1") ? kept : undefined; } } as never });
    const profile = (to: CardAddress[]) => ({ version: 1, profile: { buyer: { name: "A. Martin" }, deliver_to: to } });
    expect(await savedAddress(ctx(profile([home])))).toEqual(home);
    expect(await savedAddress(ctx(profile([home, other])))).toBeUndefined();
    expect(await savedAddress(ctx(undefined))).toBeUndefined();
    expect(await savedAddress(ctx(profile([home]), true))).toBeUndefined();
  });
});
