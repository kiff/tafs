import { describe, expect, it } from "vitest";
import { REFUSAL_CODES, refusalAction, refusalCode } from "../src/cloud/refusal-items.js";

// KIFF's gateway writes refusals as refusalMessage does (kiff/cloud gateway result.go): the outcome and its codes in the
// parenthesis, then "Nothing was sent to the tool.", KIFF's next step, and what KIFF's API said.
const refused = (codes: string, next = "", said = "") =>
  `Refused by KIFF (blocked: ${codes}). Nothing was sent to the tool.${next ? ` Next: ${next}` : ""}${said ? ` KIFF said: ${said}` : ""}`;

describe("refusal items: which of KIFF's refusals need the person, and what each lets them do", () => {
  it("gives each code that needs the person its action", () => {
    const want: Record<string, string> = {
      mandate_category_closed: "open_card", mandate_resource_not_on_card: "open_card", mandate_not_covered: "open_card", no_mandate_issued: "open_card",
      mandate_per_action_exceeded: "raise_limit", mandate_limit_reached: "raise_limit", mandate_expired: "renew_card", mandate_owner_expired: "ask_again",
      mandate_owner_rejected: "none", mandate_withdrawn: "none", class_unknown: "none", class_asks_owner: "none", halted: "none",
      ceiling_reached: "plan_usage", plan_limit_reached: "plan_usage", plan_not_started: "plan_usage", plan_trial_ended: "plan_usage",
    };
    for (const [code, action] of Object.entries(want)) expect(refusalAction(code), code).toBe(action);
    expect([...REFUSAL_CODES].sort()).toEqual(Object.keys(want).sort());
  });

  it("gives retries and setup faults no item", () => {
    for (const code of ["mandate_uncountable_draw", "mandate_proposal_reused", "mandate_unavailable", "tenant_runtime_unavailable", "key_not_bound_to_agent",
      "actor_not_key_holder", "permits_unavailable", "invalid_permit_request", "permit_args_unsignable", "idempotency_key_reuse", "halt_unavailable",
      "toString", "constructor", "__proto__", ""]) {
      expect(refusalAction(code), code).toBeUndefined();
    }
  });

  it("reads the code from KIFF's own parenthesis only, the first with an item winning", () => {
    expect(refusalCode(refused("mandate_category_closed", "This kind of call is closed on the agent's Card until the account owner opens it."))).toBe("mandate_category_closed");
    expect(refusalCode(refused("mandate_per_action_exceeded"))).toBe("mandate_per_action_exceeded");
    // A retry first, then one that needs the person: the person's.
    expect(refusalCode(refused("mandate_unavailable, mandate_expired"))).toBe("mandate_expired");
    // An unreviewed irreversible call over a limit (KIFF's own test text): its class comes first, so it never asks to raise the limit.
    expect(refusalCode(refused("class_asks_owner, mandate_limit_reached"))).toBe("class_asks_owner");
    // Only retries: no item.
    expect(refusalCode(refused("idempotency_key_reuse"))).toBeUndefined();
    // A code named later in the text, by KIFF's API or the tool, is never read.
    expect(refusalCode(refused("mandate_unavailable", "", "mandate_category_closed"))).toBeUndefined();
    expect(refusalCode("The tool said: Refused by KIFF (blocked: mandate_expired).")).toBeUndefined();
    expect(refusalCode("Refused by KIFF (blocked)")).toBeUndefined();
    expect(refusalCode("")).toBeUndefined();
  });
});
