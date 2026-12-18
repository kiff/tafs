import { describe, expect, it } from "vitest";
import { asksEachCallLine } from "../src/cloud/approval.js";

describe("the tools KIFF asks before each call of, said beside a connection's approval (asksEachCallLine)", () => {
  // The Setup Eval 50239372123: a charge list was agreed inside a shared reads total, then refused onto a Card of its own.
  it("names each tool KIFF's own list classes money, by its KIFF name, and how it goes in the notice", () => {
    const line = asksEachCallLine(["create_refund_k3zz", "list_charges_k3zz", "read_charge_k3zz"],
      [{ name: "create_refund_k3zz", class: "money" }, { name: "list_charges_k3zz", class: "money" }, { name: "read_charge_k3zz", class: "read" }]);
    expect(line).toBe(`KIFF asks the owner before each call of "create_refund_k3zz", "list_charges_k3zz" (it moves or shows money): a read among them is a rule of its own in the notice, asked each time, with no count of the owner's and never in a reads total it shares with other tools; a write that moves money keeps the rule the owner gives it, its own figures and when it asks; each line says its reason in the owner's words.`);
  });

  // The owner's rule for 2.6 (18 Dec): a tool KIFF can't tell is listed once with KIFF's best guess for the owner to
  // confirm, never a rule asked each call. Each in its own sentence, so an unreviewed ticket read never reaches the owner as
  // a payment lookup, nor the other way.
  it("names a tool KIFF hasn't reviewed apart from a money one: listed once for the owner to confirm, never asked each call", () => {
    const line = asksEachCallLine(["list_tickets_q9", "list_charges_q9", "read_ticket_q9"],
      [{ name: "list_tickets_q9", class: "read", class_unknown: true }, { name: "list_charges_q9", class: "money" }, { name: "read_ticket_q9", class: "read" }]);
    expect(line).toContain(`KIFF asks the owner before each call of "list_charges_q9" (it moves or shows money)`);
    expect(line).toContain(`KIFF hasn't reviewed "list_tickets_q9" yet: it judges each by its evidence, and one it still can't tell is listed once on the setup Card with KIFF's best guess, for the owner to confirm; never a rule asked each call.`);
    expect(line).not.toContain("read_ticket_q9");
    // Unreviewed alone: no money sentence.
    expect(asksEachCallLine(["list_tickets_q9"], [{ name: "list_tickets_q9", class: "read", class_unknown: true }])).not.toContain("before each call");
  });

  it("never tells Coach to ask every call of a money write: it keeps the owner's own figures and when it asks", () => {
    // A refund the owner gave "over X waits for you, past Y a day refused": asked each time would be a rule they never gave.
    const line = asksEachCallLine(["create_refund_q9"], [{ name: "create_refund_q9", class: "money" }]);
    expect(line).toContain("a read among them is a rule of its own in the notice, asked each time");
    expect(line).toContain("a write that moves money keeps the rule the owner gives it, its own figures and when it asks");
    expect(line).not.toContain("a read or a write among them");
  });

  it("decides by KIFF's served class alone, never a tool's name: a tool named for money that KIFF serves as a read isn't named", () => {
    expect(asksEachCallLine(["money_refund_report_q9"], [{ name: "money_refund_report_q9", class: "read" }])).toBe("");
    expect(asksEachCallLine(["export_q9"], [{ name: "export_q9", class: "money" }])).toContain('"export_q9"');
  });

  it("says nothing when none asks, or when KIFF's list gave nothing: never a guess from a name", () => {
    expect(asksEachCallLine(["list_charges_k3zz"], [{ name: "list_charges_k3zz", class: "read" }])).toBe("");
    expect(asksEachCallLine(["list_charges_k3zz", "create_refund_k3zz"], [])).toBe("");
    expect(asksEachCallLine(["list_charges_k3zz"], undefined)).toBe("");
  });
});
