import { describe, expect, it } from "vitest";
import { cardsPayOrBuy, GO_BACK_MS, keepGoBack, lineBOn, lineBTools, revisionsOf, takeGoBack } from "../src/cloud/install-line-b.js";
import { cardsHoldEveryWrite } from "../src/cloud/version-change.js";
import { memoryCoach } from "./fakes.js";

// Install line B's reads and Go back (install-line-b.ts): each fails closed, and the Go back is the install's own, once.

const T = "t_acme";
const NOW = new Date("2026-12-05T09:00:00Z");

// A Card that lets no call run unattended: a count of 0 for the whole Card.
const held = (...actions: string[]) => ({ on_exceed: "owner", grants: actions.map((action) => ({ action })), aggregates: [{ quantity: "count", limit: 0, window: "day" }], limits: [] });
// A Card that lets calls run.
const open = (...actions: string[]) => ({ on_exceed: "owner", grants: actions.map((action) => ({ action })), aggregates: [{ quantity: "count", limit: 20, window: "day" }], limits: [] });

describe("TAFS_INSTALL_LINE_B", () => {
  it("is on only when exactly \"on\"", () => {
    expect(lineBOn({ TAFS_INSTALL_LINE_B: "on" })).toBe(true);
    for (const v of [undefined, "", "ON", "On", " on", "on ", "true", "1", "yes", "off"]) {
      expect(lineBOn({ TAFS_INSTALL_LINE_B: v })).toBe(false);
    }
    expect(lineBOn({})).toBe(false);
  });
});

describe("a tool only reads, for line B", () => {
  it("only when the gateway marks it read only and names its vendor tool from KIFF's record", () => {
    const tools = lineBTools([
      { name: "gmail_read_ab12", read_only: true, vendor_tool: "get_message" },
      { name: "gmail_list_ab12", read_only: true }, // no vendor name: proves nothing
      { name: "gmail_label_ab12", read_only: true, vendor_tool: "  " },
      { name: "gmail_count_ab12", read_only: true, vendor_tool: 7 },
      { name: "gmail_send_ab12", read_only: false, vendor_tool: "send_message" }, // the mark can only make a write
      { name: "gmail_draft_ab12", read_only: "true", vendor_tool: "create_draft" },
    ]);
    expect(tools?.map((t) => [t.name, t.read_only])).toEqual([
      ["gmail_read_ab12", true], ["gmail_list_ab12", false], ["gmail_label_ab12", false], ["gmail_count_ab12", false],
      ["gmail_send_ab12", false], ["gmail_draft_ab12", false],
    ]);
    expect(lineBTools(undefined)).toBeUndefined();
  });

  it("so an open Card on a read with no vendor name doesn't hold, and one with it does", () => {
    const cards = [open("gmail_read_ab12")];
    // The owner's path takes the mark alone (unchanged here).
    expect(cardsHoldEveryWrite(cards, [{ name: "gmail_read_ab12", read_only: true }])).toBe(true);
    // Line B doesn't.
    expect(cardsHoldEveryWrite(cards, lineBTools([{ name: "gmail_read_ab12", read_only: true }]))).toBe(false);
    expect(cardsHoldEveryWrite(cards, lineBTools([{ name: "gmail_read_ab12", read_only: true, vendor_tool: "get_message" }]))).toBe(true);
    // A vendor name that sends words out is a write, read only or not.
    expect(cardsHoldEveryWrite(cards, lineBTools([{ name: "gmail_read_ab12", read_only: true, vendor_tool: "web_search" }]))).toBe(false);
    // A write on a Card that holds every call holds.
    expect(cardsHoldEveryWrite([held("gmail_send_ab12")], lineBTools([{ name: "gmail_send_ab12", read_only: false, vendor_tool: "send_message" }]))).toBe(true);
  });
});

describe("a Card in force pays or buys", () => {
  it("on any line that isn't a count of calls, or a money action", () => {
    expect(cardsPayOrBuy([open("gmail_read_ab12")])).toBe(false);
    expect(cardsPayOrBuy([{ ...open("stripe_get_charge"), aggregates: [{ quantity: "sum(amount)", limit: 5000, window: "day" }] }])).toBe(true);
    expect(cardsPayOrBuy([{ ...open("x"), limits: [{ quantity: "amount", limit: 10 }] }])).toBe(true);
    expect(cardsPayOrBuy([{ ...open("x"), grants: [{ action: "x", per_action_max: [{ quantity: "sum(amount)", limit: 1 }] }] }])).toBe(true);
    for (const action of ["stripe_refund", "kiff_pay", "shop_purchase", "github_transfer", "create_client_invoice"]) {
      expect(cardsPayOrBuy([open(action)])).toBe(true);
    }
    // A line with no quantity is not a count: it waits.
    expect(cardsPayOrBuy([{ ...open("x"), aggregates: [{ limit: 3 }] }])).toBe(true);
  });

  it("unread when there's no list or a Card isn't one", () => {
    expect(cardsPayOrBuy(undefined)).toBeUndefined();
    expect(cardsPayOrBuy([{ aggregates: [] }])).toBeUndefined();
    expect(cardsPayOrBuy([null as never])).toBeUndefined();
  });
});

describe("the Cards' revisions", () => {
  it("are recorded only when each has an id and a revision", () => {
    expect(revisionsOf([{ id: "m1", revision: 3 }, { id: "m2", revision: 1 }])).toEqual([{ id: "m1", revision: 3 }, { id: "m2", revision: 1 }]);
    expect(revisionsOf([{ id: "m1", revision: 3 }, { id: "m2" }])).toBeUndefined();
    expect(revisionsOf([{ id: "", revision: 3 }])).toBeUndefined();
    expect(revisionsOf([])).toBeUndefined();
  });
});

describe("the 24-hour Go back", () => {
  const cards = [{ id: "m1", revision: 3 }];
  it("is the install's own, once, while that install is the latest", async () => {
    const store = memoryCoach();
    const { token, until } = await keepGoBack(store, T, { taf: "taf-a", from: 4, to: 5, cards }, NOW);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(until.getTime() - NOW.getTime()).toBe(GO_BACK_MS);
    const at = new Date(NOW.getTime() + 3600_000);
    // Another taf's, a later install, a switch under way: nothing, and the token isn't spent.
    expect(await takeGoBack(store, T, token, "taf-b", 4, { live: 5, switching: false, cards, at })).toEqual({ ok: false, why: "other_taf" });
    expect(await takeGoBack(store, T, token, "taf-a", 4, { live: 6, switching: false, cards, at })).toEqual({ ok: false, why: "moved_on" });
    expect(await takeGoBack(store, T, token, "taf-a", 4, { live: 5, switching: true, cards, at })).toEqual({ ok: false, why: "moved_on" });
    // Under Cards that changed since the install (another revision, one more, none): nothing.
    for (const now of [[{ id: "m1", revision: 4 }], [...cards, { id: "m2", revision: 1 }], []]) {
      expect(await takeGoBack(store, T, token, "taf-a", 4, { live: 5, switching: false, cards: now, at })).toEqual({ ok: false, why: "cards_changed" });
    }
    // Back to a version it didn't leave: nothing.
    expect(await takeGoBack(store, T, token, "taf-a", 3, { live: 5, switching: false, cards, at })).toEqual({ ok: false, why: "other_version" });
    // Another account's token: none.
    expect(await takeGoBack(store, "t_other", token, "taf-a", 4, { live: 5, switching: false, cards, at })).toEqual({ ok: false, why: "not_found" });
    // The first tap: back to 4 under the Cards in force at the install.
    expect(await takeGoBack(store, T, token, "taf-a", 4, { live: 5, switching: false, cards, at })).toEqual({ ok: true, back: { taf: "taf-a", from: 4, to: 5, cards, until: until.toISOString() } });
    // A second: nothing.
    expect(await takeGoBack(store, T, token, "taf-a", 4, { live: 5, switching: false, cards, at })).toEqual({ ok: false, why: "used" });
  });

  it("does nothing after 24 hours, or with a token that isn't one", async () => {
    const store = memoryCoach();
    const { token } = await keepGoBack(store, T, { taf: "taf-a", from: 4, to: 5, cards }, NOW);
    expect(await takeGoBack(store, T, token, "taf-a", 4, { live: 5, switching: false, cards, at: new Date(NOW.getTime() + GO_BACK_MS) })).toEqual({ ok: false, why: "expired" });
    for (const t of ["", "abc", token.toUpperCase(), `${token}0`, "../x"]) {
      expect((await takeGoBack(store, T, t, "taf-a", 4, { live: 5, switching: false, cards, at: NOW })).ok).toBe(false);
    }
  });
});
