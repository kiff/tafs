import { describe, expect, it } from "vitest";
import { claimItem, claimOf } from "../src/cloud/claim-item.js";

describe("a claimed draft, as the table keeps it", () => {
  it.each([
    ["with a secret, as an app's own draft", { secret: "ab12", name: "Refunds", agentID: "refunds-x", tafID: "taf-1", waits: true }],
    ["Coach's, before its key is claimed", { secret: "", name: "Refunds", agentID: "", tafID: "taf-1" }],
    ["Coach's, once its taf is made", { secret: "", name: "Refunds", agentID: "refunds-x", tafID: "taf-1", made: true as const }],
    ["Coach's, claimed at its yes and not named yet", { secret: "", name: "", agentID: "refunds-x", tafID: "taf-1" }],
  ])("comes back as it was kept: %s", (_what, claim) => {
    expect(claimOf(claimItem(claim))).toEqual(claim);
  });

  it("is none where nothing is kept, or no taf is named", () => {
    expect(claimOf(undefined)).toBeUndefined();
    expect(claimOf({ secret: { S: "ab12" }, name: { S: "Refunds" }, agent: { S: "refunds-x" } })).toBeUndefined();
  });
});
