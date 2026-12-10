import { afterEach, describe, expect, it } from "vitest";
import { type ThreadMessage, typedBefore, withLine } from "../src/cloud/handler.js";
import { fold, HELD_MAY_DO, heldMayDo, mayDoBlockOff, mayDoProofOff, provedMayDo, wholeIn } from "../src/cloud/may-do.js";
import { APPROVAL, CABLE, CABLE_SAID, edit, LIVRE, LIVRE_SAID } from "./may-do-fixtures.js";

const saved = process.env.TAFS_MAY_DO;
afterEach(() => {
  if (saved === undefined) delete process.env.TAFS_MAY_DO;
  else process.env.TAFS_MAY_DO = saved;
});

describe("an approval card's \"What this taf may do\", checked by ids and shape, never by words", () => {
  // Invariant: the apps draw a card's lines only when they match what the job opened, on sites it may act on, and the
  // lines' words are never what decides
  // Category: authorization
  // Attack: Coach's card says a category goes ahead that the runtime can't enforce, or opens changes with no site to act
  // on, or names a site the grant can't hold, and the person approves a promise nothing keeps
  // Refused: a block that fails is never served, in part or whole: the card is drawn as before
  it("holds for a job's lines in any language, on act-on and read-only sites", () => {
    expect(mayDoBlockOff(CABLE)).toBeUndefined();
    expect(mayDoBlockOff(LIVRE)).toBeUndefined();
  });

  it("never reads the words: a line that says another category, or the person's words in any script, decide nothing", () => {
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.lines[0].text = "Pays for everything and sends messages."; }))).toBeUndefined();
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.opened[0].words = "ابحث عن كابل"; }))).toBeUndefined();
    expect(mayDoBlockOff(edit(LIVRE, (b) => { b.lines[1].text = "サインインはあなたに任せます。"; }))).toBeUndefined();
  });

  it("refuses a block that isn't exactly opened, sites and lines", () => {
    expect(mayDoBlockOff(undefined)).toEqual({ code: "may_do_block_shape" });
    expect(mayDoBlockOff([])).toEqual({ code: "may_do_block_shape" });
    expect(mayDoBlockOff(edit(CABLE, (b) => { delete b.sites; }))).toEqual({ code: "may_do_block_shape" });
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.budget = 3; }))).toEqual({ code: "may_do_block_shape" });
  });

  it("refuses what was opened without the person's words for it, or with anything else beside them", () => {
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.opened = ["read"]; }))).toEqual({ code: "may_do_opened_shape" });
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.opened[1].words = "  "; }))).toEqual({ code: "may_do_opened_shape" });
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.opened[1].words = "x".repeat(501); }))).toEqual({ code: "may_do_opened_shape" });
    // A floor on the person's words, by letters and digits alone: a short token is found whole in nearly any message.
    for (const words of ["a", "to", "to it", "  b  u  y  ", "a-b-c-d-e"]) {
      expect(mayDoBlockOff(edit(CABLE, (b) => { b.opened[1].words = words; })), words).toEqual({ code: "may_do_opened_shape" });
    }
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.opened[1].words = "buy it"; })), "five letters").toEqual({ code: "may_do_opened_shape" });
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.opened[1].words = "buy it now"; }))).toBeUndefined();
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.opened[1].words = "ケーブルを探す"; }))).toBeUndefined();
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.opened[1].site = "shop.example"; }))).toEqual({ code: "may_do_opened_shape" });
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.opened[2].category = "delete"; }))).toEqual({ code: "may_do_opened_shape" });
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.opened.push({ category: "read", words: "again" }); }))).toEqual({ code: "may_do_opened_shape" });
  });

  it("refuses sites that a grant couldn't hold: none, too many, a repeat, a mode other than read or act, not a host", () => {
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.sites = []; }))).toEqual({ code: "may_do_sites_shape" });
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.sites = Array.from({ length: 21 }, (_, i) => ({ host: `s${i}.example`, mode: "act" })); }))).toEqual({ code: "may_do_sites_shape" });
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.sites[1].host = "shop.example"; }))).toEqual({ code: "may_do_sites_shape", site: 1 });
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.sites[1].mode = "write"; }))).toEqual({ code: "may_do_sites_shape", site: 1 });
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.sites[1].why = "prices"; }))).toEqual({ code: "may_do_sites_shape", site: 1 });
    for (const host of ["Shop.example", "https://shop.example", "shop.example/cart", "shop.example:443", "localhost", "192.168.1.10", "-shop.example", "shop..example", "*.example"]) {
      expect(mayDoBlockOff(edit(CABLE, (b) => { b.sites[0].host = host; })), host).toEqual({ code: "may_do_sites_shape", site: 0 });
    }
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.sites[0].host = "www.shop.co.uk"; }))).toBeUndefined();
  });

  it("refuses a job that acts with no site to act on, and lets one that only reads and searches stay read-only", () => {
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.sites[0].mode = "read"; }))).toEqual({ code: "may_do_no_act_site", category: "change" });
    const sends = edit(LIVRE, (b) => {
      b.opened.push({ category: "send", words: "envoie-moi le prix" });
      b.lines[6] = { kind: "cant", category: "data_leaving", text: "Ne transmet pas vos données." };
      b.lines[5] = { kind: "asks_first", category: "send", text: "Vous demande avant d'envoyer." };
    });
    expect(mayDoBlockOff(sends)).toEqual({ code: "may_do_no_act_site", category: "send" });
    const searches = edit(LIVRE, (b) => {
      b.opened.push({ category: "search", words: "cherche-le" });
      b.lines[3] = { kind: "asks_first", category: "search", text: "Vous demande avant de chercher." };
    });
    expect(mayDoBlockOff(searches)).toBeUndefined();
  });

  it("bounds a line's words, and passes every other reason on from the lines' own check", () => {
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.lines[2].text = "x".repeat(301); }))).toEqual({ code: "may_do_shape", line: 2 });
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.lines[1].kind = "goes_ahead"; }))).toEqual({ code: "may_do_not_live", category: "search" });
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.lines.splice(2, 1); }))).toEqual({ code: "may_do_missing", category: "change" });
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.opened.push({ category: "sign_in", words: "log in for me" }); }))).toEqual({ code: "may_do_sign_in_opened" });
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.lines[4].kind = "goes_ahead"; }))).toEqual({ code: "may_do_never_goes_ahead", category: "money" });
    // The live list is tafs cloud's, never the card's: searching goes ahead only once it's live.
    expect(mayDoBlockOff(edit(CABLE, (b) => { b.lines[1].kind = "goes_ahead"; }), ["read", "search"])).toBeUndefined();
  });
});

describe("a card's block is the person's and the grant's: their words, its sites", () => {
  // Invariant: the categories a card opened come from what the person typed in that chat, and the card's sites and modes
  // are the grant's, so a read-only site on the card is read-only in what planque enforces
  // Category: authorization
  // Attack: Coach opens a category on words the person never typed (a page's, a door's sender's), or shows a site as
  // read-only that the grant the person signs lets it act on
  // Refused: may_do_words_unsaid, may_do_sites_grant; the card is drawn without its block
  const GRANT = ["shop.example", { host: "compare.example", mode: "read" }];

  it("holds when each category's words are typed whole and the sites are the grant's, a plain host act-on", () => {
    expect(mayDoProofOff(CABLE, [CABLE_SAID], GRANT)).toBeUndefined();
    expect(mayDoProofOff(CABLE, ["hello", CABLE_SAID], [{ host: "compare.example", mode: "read" }, { host: "shop.example", mode: "act" }])).toBeUndefined();
    expect(mayDoProofOff(LIVRE, [LIVRE_SAID], [{ host: "librairie.example", mode: "read" }])).toBeUndefined();
  });

  it("folds case and spacing, and finds words only on token edges, as kiff/agents does", () => {
    expect(fold("  Find  a\nUSB-C\tcable ")).toBe("find a usb-c cable");
    expect(wholeIn("dune", "dunes and more")).toBe(false);
    expect(wholeIn("dune", "the dune, please")).toBe(true);
    expect(wholeIn("café", "un cafés")).toBe(false);
    expect(wholeIn("livre", "ce livre.")).toBe(true);
    expect(wholeIn("", "anything")).toBe(false);
    expect(mayDoProofOff(CABLE, [CABLE_SAID.toUpperCase().replace(/ /g, "   ")], GRANT)).toBeUndefined();
  });

  it("refuses a category whose words the person didn't type in the chat", () => {
    expect(mayDoProofOff(CABLE, [], GRANT)).toEqual({ code: "may_do_words_unsaid", category: "read" });
    expect(mayDoProofOff(CABLE, ["Can you find a USB-C cable for my laptop? Tell me the three best."], GRANT)).toEqual({ code: "may_do_words_unsaid", category: "change" });
    // Split over two messages, or inside a longer word, isn't typed whole.
    expect(mayDoProofOff(CABLE, ["find a USB-C", "cable. Tell me the three best, then add the best one to my cart."], GRANT)).toEqual({ code: "may_do_words_unsaid", category: "read" });
    expect(mayDoProofOff(edit(CABLE, (b) => { b.opened[0].words = "find a USB-C cabl"; }), [CABLE_SAID], GRANT)).toEqual({ code: "may_do_words_unsaid", category: "read" });
  });

  it("refuses sites that aren't the grant's exactly: another mode, one more or one less, or a grant's site with no mode", () => {
    // The card says read-only; the grant's plain host lets it act.
    expect(mayDoProofOff(CABLE, [CABLE_SAID], ["shop.example", "compare.example"])).toEqual({ code: "may_do_sites_grant", site: 1 });
    expect(mayDoProofOff(CABLE, [CABLE_SAID], [{ host: "shop.example", mode: "read" }, { host: "compare.example", mode: "read" }])).toEqual({ code: "may_do_sites_grant", site: 0 });
    expect(mayDoProofOff(CABLE, [CABLE_SAID], ["shop.example"])).toEqual({ code: "may_do_sites_grant" });
    expect(mayDoProofOff(CABLE, [CABLE_SAID], [...GRANT, "other.example"])).toEqual({ code: "may_do_sites_grant" });
    expect(mayDoProofOff(CABLE, [CABLE_SAID], ["shop.example", "other.example"])).toEqual({ code: "may_do_sites_grant", site: 1 });
    expect(mayDoProofOff(CABLE, [CABLE_SAID], ["shop.example", { host: "compare.example" }])).toEqual({ code: "may_do_sites_grant" });
    expect(mayDoProofOff(CABLE, [CABLE_SAID], ["shop.example", { host: "compare.example", mode: "view" }])).toEqual({ code: "may_do_sites_grant" });
    expect(mayDoProofOff(CABLE, [CABLE_SAID], undefined)).toEqual({ code: "may_do_sites_grant" });
    expect(mayDoProofOff(CABLE, [CABLE_SAID], ["shop.example", "shop.example"])).toEqual({ code: "may_do_sites_grant", site: 0 });
  });

  it("checks the block's own shape first", () => {
    expect(mayDoProofOff(edit(CABLE, (b) => { b.sites = []; }), [CABLE_SAID], GRANT)).toEqual({ code: "may_do_sites_shape" });
  });
});

describe("the apps get the block only when it's on and it holds with its chat and its grant", () => {
  it("holds it off the card as read, never in what's sent, and only when on and its shape holds", () => {
    const card = { ...APPROVAL, may_do: CABLE };
    const held = heldMayDo(card, true);
    expect(JSON.parse(JSON.stringify(held))).toEqual(APPROVAL);
    expect((held as Record<symbol, unknown>)[HELD_MAY_DO]).toEqual(CABLE);
    // Carried by a spread, as the marks after it copy the card.
    expect(({ ...held } as Record<symbol, unknown>)[HELD_MAY_DO]).toEqual(CABLE);
    expect(heldMayDo(card, false)).toEqual(APPROVAL);
    expect(HELD_MAY_DO in heldMayDo(card, false)).toBe(false);
    expect(HELD_MAY_DO in heldMayDo({ ...APPROVAL, may_do: edit(CABLE, (b) => { b.lines[0].kind = "asks_first"; }) }, true)).toBe(false);
    expect(heldMayDo(APPROVAL, true)).toBe(APPROVAL);
  });

  it("puts it back only when it holds with the chat and the grant", () => {
    const held = heldMayDo({ ...APPROVAL, may_do: CABLE }, true);
    expect(provedMayDo(held, [CABLE_SAID], ["shop.example", { host: "compare.example", mode: "read" }])).toEqual({ card: { ...APPROVAL, may_do: CABLE } });
    expect(provedMayDo(held, [CABLE_SAID], ["shop.example", "compare.example"])).toEqual({ card: APPROVAL, off: { code: "may_do_sites_grant", site: 1 } });
    expect(provedMayDo(held, ["hello"], ["shop.example", { host: "compare.example", mode: "read" }])).toEqual({ card: APPROVAL, off: { code: "may_do_words_unsaid", category: "read" } });
    expect(provedMayDo(APPROVAL, [CABLE_SAID], [])).toEqual({ card: APPROVAL });
  });

  it("is held wherever a shown card is read, behind TAFS_MAY_DO, and never sent as read", () => {
    const card = { ...APPROVAL, may_do: LIVRE };
    delete process.env.TAFS_MAY_DO;
    expect(withLine(card, "fr")).toEqual(APPROVAL);
    expect(HELD_MAY_DO in (withLine(card, "fr") as object)).toBe(false);
    process.env.TAFS_MAY_DO = "on";
    expect(JSON.parse(JSON.stringify(withLine(card, "fr")))).toEqual(APPROVAL);
    expect((withLine(card, "fr") as Record<symbol, unknown>)[HELD_MAY_DO]).toEqual(LIVRE);
    expect(HELD_MAY_DO in (withLine({ ...APPROVAL, may_do: edit(LIVRE, (b) => { b.sites = []; }) }, "fr") as object)).toBe(false);
    // Another card's may_do is never this block, and never touched.
    const confirm = { type: "confirm", id: "c2", title: "Go on?", options: ["Yes"], waits: "owner", may_do: "x" };
    expect(withLine(confirm, "en")).toEqual(confirm);
  });
});

describe("the words a card's block is checked against are the person's, typed in its chat before it", () => {
  const msg = (over: Partial<ThreadMessage>): ThreadMessage => ({ id: "r.1", at: "2026-12-09T10:00:00.000Z", from: "owner", kind: "message", text: "typed", session: "s1", ...over });
  const CARD = { at: "2026-12-09T10:05:00.000Z", session: "s1" };

  it("takes their messages in the card's chat up to the card, and nothing else", () => {
    expect(typedBefore([msg({}), msg({ at: CARD.at, text: "same time" })], CARD).map((m) => m.text)).toEqual(["typed", "same time"]);
    expect(typedBefore([
      msg({ text: "Coach's", from: "taf" }),
      msg({ text: "another chat's", session: "s2" }),
      msg({ text: "after the card", at: "2026-12-09T10:05:00.001Z" }),
      msg({ text: "a door's sender's", door: { app: "Gmail", from: "someone" } }),
      msg({ text: "a job's instruction", kind: "kickoff" }),
      msg({ text: "tafs cloud's", kind: "continued" }),
      msg({ text: "no time", at: "" }),
    ], CARD)).toEqual([]);
  });
});
