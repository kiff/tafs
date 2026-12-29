import { describe, expect, it } from "vitest";
import { cloudSites, needingFirst, needsOf, otherConnections, unfinishedOf } from "../src/cloud/connect-rows.js";
import type { Health } from "../src/cloud/sign-in-health.js";

const TAFS: Record<string, { id: string; name: string }> = { a1: { id: "t1", name: "Rae" }, a2: { id: "t2", name: "Office pens" }, a3: { id: "t3", name: "Bills" } };
const tafOf = (agent: string) => TAFS[agent];
const all = () => true;
const health = (state: Health["state"]): Health => ({ state, words: { line: state } });

describe("the line for tafs that need their person", () => {
  it("names the one, counts several, counts a taf once, and says nothing for none", () => {
    expect(needsOf([TAFS.a1!])).toEqual({ n: 1, words: "Rae needs you to sign in" });
    expect(needsOf([TAFS.a1!, TAFS.a2!])).toEqual({ n: 2, words: "2 tafs need you to sign in" });
    expect(needsOf([TAFS.a1!, TAFS.a1!])?.n).toBe(1);
    expect(needsOf([TAFS.a1!, TAFS.a2!], "fr")?.words).toBe("2 tafs ont besoin que vous vous connectiez");
    expect(needsOf([])).toBeUndefined();
  });
});

describe("an app's page", () => {
  const conn = (grant: string, agent: string, status: string) => ({ grant, taf: TAFS[agent]!, health: { status } });

  it("puts the connections signed out first, marks them, and leaves the others as they came", () => {
    const got = needingFirst([conn("g1", "a3", "connected"), conn("g2", "a2", "needs_reconnect"), conn("g3", "a1", "connected"), conn("g4", "a1", "needs_reconnect")], all);
    expect(got.connections.map((c) => [c.grant, c.needs_you])).toEqual([["g2", true], ["g4", true], ["g1", undefined], ["g3", undefined]]);
    expect(got.needs).toEqual({ n: 2, words: "2 tafs need you to sign in" });
    expect(needingFirst([conn("g1", "a3", "connected")], all)).not.toHaveProperty("needs");
    // One that only somebody else may sign in for asks this person nothing, and stays in the list.
    const theirs = needingFirst([conn("g1", "a3", "connected"), conn("g2", "a2", "needs_reconnect"), conn("g4", "a1", "needs_reconnect")], (t) => t.id === "t1");
    expect(theirs.connections.map((c) => [c.grant, c.needs_you])).toEqual([["g4", true], ["g1", undefined], ["g2", undefined]]);
    expect(theirs.needs).toEqual({ n: 1, words: "Rae needs you to sign in" });
  });

  it("lists the requests nobody finished, each with its taf, and none that ended, works or isn't theirs to see", () => {
    const grant = (id: string, agent: string, status: string, entry = "gmail@1") => ({ id, entry, status, status_words: `said ${status}`, request: { agent } });
    const got = unfinishedOf({ routes: [{ entry: "gmail@1" }] }, [
      grant("g1", "a1", "pending"), grant("g2", "a2", "approved"), grant("g3", "a3", "listed"), grant("g4", "a3", "signed_in"),
      grant("g5", "a1", "connected"), grant("g6", "a1", "failed"), grant("g7", "a1", "disconnected"), grant("g8", "a1", "needs_reconnect"),
      grant("g9", "hidden", "pending"), grant("g10", "a1", "pending", "notion@1"),
    ], tafOf);
    expect(got.map((u) => [u.grant, u.taf.name, u.words])).toEqual([
      ["g3", "Bills", "said listed"], ["g4", "Bills", "said signed_in"], ["g2", "Office pens", "said approved"], ["g1", "Rae", "said pending"]]);
  });
});

describe("the cloud browser's sites", () => {
  const grant = (id: string, agent: string, sites: string[], more: Record<string, unknown> = {}) =>
    ({ id, provider: "browser", status: "connected", request: { agent, browser: { sites, ...more } } });

  it("lists each site once with its tafs, those that need their person first, and says a health only where a check said one", () => {
    const got = cloudSites([
      grant("g1", "a1", ["shop.example", "portal.example"]), grant("g2", "a2", ["shop.example"]), grant("g3", "a3", ["shop.example", "atlas.example"]),
    ], new Map([
      ["g1", new Map([["shop.example", health("stopped")], ["portal.example", health("unknown")]])],
      ["g2", new Map([["shop.example", health("signed_in")]])],
    ]), tafOf, all);
    expect(got.map((s) => [s.site, s.tafs.map((t) => [t.name, t.grant, t.health?.state]), s.needs?.words])).toEqual([
      ["shop.example", [["Rae", "g1", "stopped"], ["Bills", "g3", undefined], ["Office pens", "g2", "signed_in"]], "Rae needs you to sign in"],
      ["atlas.example", [["Bills", "g3", undefined]], undefined],
      ["portal.example", [["Rae", "g1", undefined]], undefined],
    ]);
    const [shared] = cloudSites([grant("g1", "a1", ["shop.example"]), grant("g2", "a2", ["shop.example"])], new Map([["g1", new Map([["shop.example", health("stopped")]])]]), tafOf, (t) => t.id !== "t1");
    expect(shared).not.toHaveProperty("needs");
    expect(shared!.tafs.map((t) => [t.name, t.health?.state])).toEqual([["Office pens", undefined], ["Rae", "stopped"]]);
    expect(got[0]!.tafs_words).toBe("Rae, Bills, and Office pens");
  });

  it("lists a site where nobody signed in with its taf, and says nothing of a sign-in there", () => {
    const [site] = cloudSites([grant("g1", "a1", ["shop.example"])], new Map([["g1", new Map([["shop.example", null]])]]), tafOf, all);
    expect(site!.tafs.map((t) => [t.name, "health" in t])).toEqual([["Rae", false]]);
    expect(site).not.toHaveProperty("needs");
  });

  it("leaves out the person's own Chrome, what isn't connected, and a site that only a taf they can't see opens", () => {
    expect(cloudSites([
      grant("g1", "a1", ["mine.example"], { driver: "extension" }), { ...grant("g2", "a1", ["old.example"]), status: "disconnected" }, grant("g3", "hidden", ["secret.example"]),
    ], new Map(), tafOf, all)).toEqual([]);
  });
});

// An app's page named only its tafs' connections; the rest stood nowhere in tafs cloud's answer, so each app drew planque's
// own list beside it, with raw ids, and some twice.
describe("an app's connections that no taf names", () => {
  const row = { routes: [{ entry: "stripe@1" }] };
  const g = (id: string, agent: string, status: string, more: Record<string, unknown> = {}) =>
    ({ id, entry: "stripe@1", status, request: { agent }, ...more });
  const known = (agent: string) => ["rae", "hidden", "gone"].includes(agent);

  it("lists those whose agent no taf of the account keeps, with planque's name and state, and none of a taf's", () => {
    const got = otherConnections(row, [
      g("grt_named", "drafted-1", "connected", { used_by: "  Job   deposit links ", status_words: "Working", since: "2026-12-24" }),
      g("grt_waits", "drafted-2", "pending", { status_words: "Waiting for your approval" }),
      g("grt_rae", "rae", "connected"), g("grt_hidden", "hidden", "connected"), g("grt_gone", "gone", "connected"),
      g("grt_ended", "drafted-3", "failed"), g("grt_other_app", "drafted-4", "connected", { entry: "gmail@1" }),
    ], known);
    expect(got).toEqual([
      { grant: "grt_named", used_by: "Job deposit links", health: { status: "connected", words: "Working" }, since: "2026-12-24" },
      { grant: "grt_waits", health: { status: "pending", words: "Waiting for your approval" } },
    ]);
  });

  it("never names a taf this person can't see: its agent is known, so it isn't anybody's other connection", () => {
    expect(otherConnections(row, [g("grt_hidden", "hidden", "connected", { used_by: "Payroll" })], known)).toEqual([]);
  });

  // planque sends `used_by` as a list (its `grantView.UsedBy`), and a string was all that was read, so no row named anybody.
  it("names who asked for a connection from planque's own list, and nobody from an empty one", () => {
    const rows = otherConnections(row, [
      g("grt_list", "drafted-2", "connected", { used_by: ["  Office pens   buyer "] }),
      g("grt_empty", "drafted-3", "connected", { used_by: [] }),
      g("grt_odd", "drafted-4", "connected", { used_by: [7, "", "Quotes"] }),
    ], known);
    expect(rows.map((r) => [r.grant, r.used_by])).toEqual([["grt_list", "Office pens buyer"], ["grt_odd", "Quotes"], ["grt_empty", undefined]]);
  });
});

