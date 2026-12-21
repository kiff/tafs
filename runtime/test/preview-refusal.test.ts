import { describe, expect, it } from "vitest";
import { previewRefusal } from "../src/cloud/approval.js";

// Bench 01 (21 Dec): KIFF's preview answered the built set 409 with no code, and the log could only say "409". Each of
// KIFF's preview refusals is logged by a fixed name, never its words.
describe("previewRefusal", () => {
  it("names each of KIFF's preview refusals, and nothing KIFF wrote", () => {
    expect(previewRefusal("read_again")).toBe("read_again");
    expect(previewRefusal("the draft it replaces expired")).toBe("replaced_expired");
    expect(previewRefusal("the draft it replaces isn't waiting for this agent, or was replaced already")).toBe("replaced_state");
    expect(previewRefusal("the draft it replaces isn't one of this account's")).toBe("replaced_unknown");
    expect(previewRefusal("these Cards' safety ceiling isn't the one KIFF's rules give (count, 10000, calendar_day, origin guard, only where they put it): draft them again as KIFF words them, then sign")).toBe("ceiling_not_kiffs");
    expect(previewRefusal("this agent already holds Cards; a draft with no_tools starts a new agent")).toBe("agent_holds_cards");
    expect(previewRefusal("card 2: a Card with this id exists, and it isn't this agent's alone and in force")).toBe("card_id_taken");
    expect(previewRefusal("this agent would hold 2 Cards that buy (a, b): one buys")).toBe("buying_cards");
    expect(previewRefusal("tok_live_secret something new")).toBe("other");
  });
});
