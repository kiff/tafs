import { describe, expect, it } from "vitest";
import { keepLiveSites, keptLiveSites, liveSitesKey, liveSitesOf } from "../src/cloud/live-sites.js";
import { memoryCoach } from "./fakes.js";

const NOW = new Date("2026-11-29T02:00:00Z");

describe("each taf's live browser sites", () => {
  it("are its connected browser connections' sites, any site for one signed for any, never a removed one's", () => {
    expect(liveSitesOf([
      { agent: "rae", vendor: "b", kind: "browser", status: "connected", sites: ["shop-b.example", "shop-a.example"] },
      { agent: "rae", vendor: "b", kind: "browser", status: "connected", sites: ["shop-a.example", "store-e.example"] },
      { agent: "rae", vendor: "b", kind: "browser", status: "revoked", sites: ["store-x.example"] },
      { agent: "max", vendor: "b", kind: "browser", status: "connected", any_site: true },
      { agent: "bo", vendor: "Gmail", kind: "vendor_sign_in", status: "connected" },
    ], NOW).agents).toEqual({ rae: ["shop-a.example", "shop-b.example", "store-e.example"], max: "any" });
  });

  it("are kept whole for the account each read: a connection gone since is gone from them", async () => {
    const store = memoryCoach(() => NOW);
    expect(await keptLiveSites(store, "t1", "rae")).toBeUndefined();
    await keepLiveSites(store, "t1", [{ agent: "rae", vendor: "b", kind: "browser", status: "connected", sites: ["shop-a.example"] }], NOW);
    expect(await keptLiveSites(store, "t1", "rae")).toEqual(["shop-a.example"]);
    await keepLiveSites(store, "t1", [], NOW);
    expect(await keptLiveSites(store, "t1", "rae")).toEqual([]);
    expect(await keptLiveSites(store, "t2", "rae")).toBeUndefined();
    expect(await store.get(liveSitesKey("t1"))).toMatchObject({ agents: {}, at: NOW.toISOString() });
  });

  it("can't be read when the store can't: the caller refuses, never checks nothing", async () => {
    const store = memoryCoach(() => NOW);
    store.get = async () => { throw new Error("timeout"); };
    await expect(keptLiveSites(store, "t1", "rae")).rejects.toThrow("timeout");
  });
});
