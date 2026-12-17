import { describe, expect, it } from "vitest";
import { reconnectsOf } from "../src/cloud/reconnects.js";

const tafs = [{ id: "taf_1", name: "Leads", kiffAgent: "agt_1" }];

describe("Needs you's reconnects", () => {
  it("are one per taf and app, the one naming its sign-in's entry whichever planque lists first, and only a taf given", () => {
    const named = { agent: "agt_1", vendor: "Outlook", status: "needs_reconnect", entry: "microsoft-outlook" };
    const bare = { agent: "agt_1", vendor: "Outlook", status: "needs_reconnect" };
    for (const conns of [[named, bare], [bare, named]]) {
      expect(reconnectsOf(conns, tafs, "en")).toEqual([expect.objectContaining({ id: "connection:taf_1:Outlook", entry: "microsoft-outlook" })]);
    }
    expect(reconnectsOf([bare], tafs, "en")[0]).not.toHaveProperty("entry");
    expect(reconnectsOf([{ ...named, agent: "agt_other" }, { ...named, status: "connected" }], tafs, "en")).toEqual([]);
    expect(reconnectsOf([named], tafs, "fr")[0]!.words.sign_in).toBe("Se reconnecter");
  });
});
