import { describe, expect, it } from "vitest";
import { moneyClassLine } from "../src/cloud/approval.js";

describe("KIFF's money class, said beside a connection's approval (moneyClassLine)", () => {
  // The Setup Eval 50239372123: a charge list was agreed inside a shared reads total, then refused onto a Card of its own.
  it("names each tool KIFF's own list classes money, by its KIFF name, and how it goes in the notice", () => {
    const line = moneyClassLine(["create_refund_k3zz", "list_charges_k3zz", "read_charge_k3zz"], new Map([["create_refund_k3zz", "money"], ["list_charges_k3zz", "money"], ["read_charge_k3zz", "read"]]));
    expect(line).toBe(`KIFF classes "create_refund_k3zz", "list_charges_k3zz" money: a read among them is a money lookup, a rule of its own in the notice, asked each time, with no count of the owner's and never in a reads total it shares with other tools.`);
  });

  it("says nothing when none is money, or when KIFF's list gave no class: never a guess from a name", () => {
    expect(moneyClassLine(["list_charges_k3zz"], new Map([["list_charges_k3zz", "read"]]))).toBe("");
    expect(moneyClassLine(["list_charges_k3zz", "create_refund_k3zz"], new Map())).toBe("");
  });
});
