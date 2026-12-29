import { describe, expect, it } from "vitest";
import { approvalAskLine } from "../src/cloud/handler.js";

// Eval 44162956815's night: five taps on the owner's two approval cards were answered 200, and the log said nothing of
// what tafs cloud decided. One line per tap says it: the card, its grant, whether it carried a Card draft, the outcome.
describe("the line an Approve tap leaves", () => {
  it("names the step tafs cloud asks the phone to sign, beside whether the card carried a Card draft", () => {
    const line = JSON.parse(approvalAskLine("t_one", "gmail-tools", "approval", { grant: "grt_1", draft: "drf_1", shown_draft: "3" },
      { outcome: "sign", ask: { step: "tools_and_cards" } }));
    expect(line).toEqual({ event: "approval_ask", tenant: "t_one", component: "gmail-tools", kind: "approval", grant: "grt_1", card_draft: true,
      shown_draft: "3", outcome: "sign", code: null, step: "tools_and_cards" });
  });

  it("names an answer's code, and a card with no draft", () => {
    const line = JSON.parse(approvalAskLine("t_one", "moneybird-tools", "approval", { grant: "grt_2" },
      { outcome: "answered", code: "other_app_first" }));
    expect(line).toMatchObject({ card_draft: false, shown_draft: null, outcome: "answered", code: "other_app_first", step: null });
  });

  // Why Coach asked somebody for a figure was answered from a chat on 29 Dec; each refusal's kind, by its account, is the log's.
  it("names the account, so one account's refusals are read by their kind", () => {
    const line = JSON.parse(approvalAskLine("t_one", "sheets-tools", "approval", { grant: "grt_4", draft: "drf_4" }, { outcome: "answered", code: "rules_missing" }));
    expect(line).toMatchObject({ tenant: "t_one", outcome: "answered", code: "rules_missing" });
  });

  it("keeps ids and codes only: no words, no keys, no message to sign", () => {
    const text = approvalAskLine("t_one", "c", "sign_in", { grant: "grt_3" },
      { outcome: "read_again", code: "draft_version", note: "What you're asked to approve changed", ask: { step: "cards", message: "tafs.cards.v1|t|d|1", key: "k" } } as never);
    expect(text).not.toContain("approve changed");
    expect(text).not.toContain("tafs.cards.v1");
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(["card_draft", "code", "component", "event", "grant", "kind", "outcome", "shown_draft", "step", "tenant"]);
  });
});
