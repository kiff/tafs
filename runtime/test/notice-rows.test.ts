import { afterEach, describe, expect, it } from "vitest";
import { briefOf, cardsFor, lookupsCardID, type BriefGrant } from "../src/cloud/cards.js";
import { noticeDraft, noticeRowsOn, ROW_KEYS, ruleIndexOf, rowsDigest, withError, textUnderRows, withoutRows, withRows } from "../src/cloud/notice-rows.js";
import type { AgreedRule } from "../src/cloud/rules.js";

// The seat (2.7 (c)): the rules notice's rows are KIFF's preview of the Cards tafs cloud builds from its rules, one row per
// Card under its rule. The Eval's Setup (run 50168392323): a refund write, a plain read and the charge lookup.
const AGENT = "refunds-x";
const GRANT: BriefGrant = { id: "grt_k3zz0001", request: { agent: AGENT, tools: [
  { tool: "create_refund", name: "create_refund_k3zz" },
  { tool: "list_charges", name: "list_charges_k3zz", read_only: true },
  { tool: "stripe_api_read", name: "read_charge_k3zz", read_only: true },
] } };
const CLASSES = new Map([["create_refund_k3zz", "money"], ["list_charges_k3zz", "read"], ["read_charge_k3zz", "money"]]);
const RULES: AgreedRule[] = [
  { tool: "list_charges", over: "refuse" },
  { tool: "create_refund", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000 }, { quantity: "sum(amount)", window: "calendar_day", limit: 20000 }] },
];
const NOTICE = { type: "notice", id: "rules-1", text: "Here's what Refunds may do.", rules: [{ ...RULES[0], title: "Reading charges" }, { ...RULES[1], title: "Refunds" }], limit_lines: [{ tool: "create_refund", words: "Coach's own" }] };
// KIFF's preview words each Card it's sent, in its own shape: here, its lines and a field of its own.
const previewOf = (cards: Array<{ id: string }>) => ({ card_title: "Refunds", cards: [...cards].reverse().map((c) => ({ id: c.id, lines: [`KIFF's words for ${c.id}`], kiff_only: true })) });

describe("the rules notice's rows are KIFF's lines for the built Cards (notice-rows.ts)", () => {
  afterEach(() => { delete process.env.TAFS_NOTICE_ROWS; });

  // A review's should (21 Dec): with no rows to agree to, the person reads tafs cloud's sentences, never neither wording.
  it("keeps every gate sentence where there are no rows to agree to, whatever Cards the notice still holds", () => {
    const rules = [{ tool: "refund_charge", over: "refuse" }] as never;
    const render = (rowsFor: ReadonlySet<string>) => `rendered without ${[...rowsFor].join(",")}`;
    expect(textUnderRows({ cards: [{ id: "c", rule: 0 }] }, rules, render)).toBe("rendered without refund_charge");
    expect(textUnderRows({ cards: [{ id: "c", rule: 0 }], lines_error: "preview" }, rules, render)).toBeUndefined();
    expect(textUnderRows({ cards: [{ id: "c" }] }, rules, render)).toBeUndefined();
    expect(textUnderRows({ cards: [{ id: "c", rule: 0 }] }, rules)).toBeUndefined();
  });

  it("is off unless the switch names the account, as the card lines' is", () => {
    expect(noticeRowsOn("t_acme")).toBe(false);
    process.env.TAFS_NOTICE_ROWS = "t_other+t_acme";
    expect(noticeRowsOn("t_acme")).toBe(true);
    expect(noticeRowsOn("t_x")).toBe(false);
    process.env.TAFS_NOTICE_ROWS = "on";
    expect(noticeRowsOn(undefined)).toBe(true);
    process.env.TAFS_NOTICE_ROWS = "off";
    expect(noticeRowsOn("t_acme")).toBe(false);
  });

  it("drafts exactly the Cards the builder builds, and serves each as KIFF sent it, under the rule it holds", () => {
    const brief = briefOf(AGENT, [GRANT], CLASSES, RULES);
    const draft = noticeDraft(brief);
    if (!("body" in draft)) throw new Error("no draft");
    expect(draft.body.cards).toEqual(cardsFor(brief));
    expect(draft.body.agent_id).toBe(AGENT);
    const served = withRows(NOTICE, draft.body.cards, brief, RULES, previewOf(draft.body.cards));
    const cards = served.cards as Array<{ id: string; rule?: number; lines: string[]; kiff_only: boolean }>;
    // In the built order, KIFF's own fields kept, each with the rule it sits under.
    expect(cards.map((c) => c.id)).toEqual(draft.body.cards.map((c) => c.id));
    expect(cards.every((c) => c.kiff_only && c.lines[0] === `KIFF's words for ${c.id}`)).toBe(true);
    // The refund's held and refused pair both sit under "Refunds" (index 1); the money lookups' Card under no rule.
    const refund = cards.filter((c) => draft.body.cards.find((b) => b.id === c.id)!.grants.some((g) => g.action === "create_refund_k3zz"));
    expect(refund.length).toBeGreaterThan(0);
    expect(refund.every((c) => c.rule === 1)).toBe(true);
    expect(cards.find((c) => c.id === lookupsCardID(AGENT))).not.toHaveProperty("rule");
    // KIFF's title, the rows' digest, and no limit_lines it brings (Coach's). Coach's text and the rules stay.
    expect(served.card_title).toBe("Refunds");
    expect(served.rows_digest).toBe(rowsDigest(served));
    expect(served).not.toHaveProperty("limit_lines");
    expect(served.text).toBe(NOTICE.text);
    expect(served.rules).toEqual(NOTICE.rules);
  });

  it("puts a Card under the first rule naming any tool it grants", () => {
    const brief = briefOf(AGENT, [GRANT], CLASSES, RULES);
    expect(ruleIndexOf({ id: "x", grants: [{ action: "create_refund_k3zz" }, { action: "list_charges_k3zz" }] }, brief, RULES)).toBe(0);
    expect(ruleIndexOf({ id: "x", grants: [{ action: "create_refund_k3zz" }] }, brief, RULES)).toBe(1);
    expect(ruleIndexOf({ id: "x", grants: [{ action: "read_charge_k3zz" }] }, brief, RULES)).toBeUndefined();
  });

  it("serves no rows to agree to, and says why, where the owner can't agree to KIFF's words", () => {
    const brief = briefOf(AGENT, [GRANT], CLASSES, RULES);
    // A money rule whose figures give no Card KIFF signs: a call cap with no total.
    const capOnly: AgreedRule[] = [RULES[0]!, { tool: "create_refund", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 5000 }] }];
    expect(noticeDraft(briefOf(AGENT, [GRANT], CLASSES, capOnly))).toEqual({ error: "money_unbuilt" });
    // A pay whose purchase isn't answered (no ways ticked, no currency).
    const shop: BriefGrant = { id: "grt_p4yy0001", request: { agent: AGENT, tools: [{ tool: "browse_pay", name: "browse_pay_p4yy" }] } };
    const pay: AgreedRule = { tool: "browse_pay", over: "ask", ways: ["shop_system"], limits: [] };
    expect(noticeDraft(briefOf(AGENT, [shop], new Map([["browse_pay_p4yy", "money"]]), [pay]))).toEqual({ error: "pay_unanswered" });
    // Rules that build no Card at all.
    expect(noticeDraft(briefOf(AGENT, [GRANT], new Map(), [RULES[0]!]))).toEqual({ error: "no_cards" });
    // A preview whose Cards aren't the built ones, by id: one missing, or one KIFF added.
    const draft = noticeDraft(brief);
    if (!("body" in draft)) throw new Error("no draft");
    const built = draft.body.cards;
    for (const preview of [previewOf(built.slice(1)), previewOf([...built, { id: "extra" }])]) {
      const served = withRows(NOTICE, built, brief, RULES, preview);
      expect(served.lines_error).toBe("preview");
      expect(served).not.toHaveProperty("cards");
      expect(served).not.toHaveProperty("limit_lines");
    }
    // An error drops any rows a notice carried, so no Agree stands on them.
    expect(withError({ ...NOTICE, cards: [{ id: "c" }], card_title: "t", rows_digest: "d" }, "money_unbuilt")).toEqual({
      type: "notice", id: "rules-1", text: NOTICE.text, rules: NOTICE.rules, lines_error: "money_unbuilt" });
  });

  // The digest covered Card fields no app draws and left out `card_title`, which every app draws.
  // It now covers exactly what's drawn: KIFF's title, each Card's lines in order, the rule it sits under and that rule's title.
  it("gives another digest for any change the apps draw, and the same one for a change none draws", () => {
    const rules = [{ tool: "list_charges", over: "refuse", title: "Reading charges" }, { tool: "create_refund", over: "refuse", title: "Refunds" }];
    const a = { card_title: "Refunds", rules, cards: [{ id: "c1", lines: ["Up to €50 a refund"], rule: 1 }, { id: "c2", lines: ["Reads charges"] }] };
    expect(rowsDigest(a)).toBe(rowsDigest(JSON.parse(JSON.stringify(a))));
    const drawn: Array<[string, typeof a]> = [
      ["a line", { ...a, cards: [{ ...a.cards[0]!, lines: ["Up to €60 a refund"] }, a.cards[1]!] }],
      ["the rule a Card sits under", { ...a, cards: [{ ...a.cards[0]!, rule: 0 }, a.cards[1]!] }],
      ["KIFF's title", { ...a, card_title: "Refunds and reads" }],
      ["no title", { rules: a.rules, cards: a.cards } as typeof a],
      ["the heading's words", { ...a, rules: [rules[0]!, { ...rules[1]!, title: "Refunds, any amount" }] }],
      ["the Cards' order", { ...a, cards: [a.cards[1]!, a.cards[0]!] }],
      ["a character every app strips", { ...a, card_title: "Refunds\u200b" }],
    ];
    for (const [what, b] of drawn) expect(rowsDigest(b), what).not.toBe(rowsDigest(a));
    // What no app draws: a Card's id, KIFF's other fields, a rule's other fields.
    const undrawn = { ...a, cards: a.cards.map((c, i) => ({ ...c, id: `other-${i}`, kiff_only: true })), rules: rules.map((r) => ({ ...r, over: "ask" })) };
    expect(rowsDigest(undrawn)).toBe(rowsDigest(a));
    // A rule index the notice lacks is drawn with the loose Cards, as no rule is.
    expect(rowsDigest({ ...a, cards: [{ ...a.cards[0]!, rule: 7 }, a.cards[1]!] })).toBe(rowsDigest({ ...a, cards: [{ id: "c1", lines: a.cards[0]!.lines }, a.cards[1]!] }));
  });

  // tafs cloud's own limit lines are gone, but the apps once read `limit_lines` as tafs cloud's: any a notice brings (Coach's)
  // is never served, with rules or without, and the rest of the notice is as it came.
  it("drops any limit_lines a notice brings when it's served", async () => {
    const { withLine } = await import("../src/cloud/handler.js");
    const served = withLine(NOTICE) as Record<string, unknown>;
    expect(served).not.toHaveProperty("limit_lines");
    expect(served.rules).toEqual(NOTICE.rules);
    // Coach's text is kept, with each rule's gate said after it by tafs cloud from its data alone (option 3, agreedNotice): the
    // read with no figure only goes ahead, so it's left unsaid (a read KIFF asks for is refused by its data, rules_kiff_asks).
    expect(served.text).toBe(`${NOTICE.text}\nCreate refund: Within these limits, it goes ahead without asking you. Past this limit, it's refused.`);
    expect(served.text).not.toContain("Never allowed.");
    expect(withLine({ type: "notice", id: "n", text: "t", limit_lines: [{ tool: "x", words: "Coach's own" }] })).toEqual({ type: "notice", id: "n", text: "t" });
  });

  // Coach writes a notice; only tafs cloud sets its rows. Any row key a notice brings is Coach's, and is never served as
  // KIFF's: with the switch off (only withLine runs), on a notice with no rules, and under KIFF's own rows.
  const PLANTED = { cards: [{ id: "c1", lines: ["Coach's own line"], rule: 0 }], card_title: "Coach's title", rows_digest: "c".repeat(64), lines_error: "preview" };
  it("serves none of the row keys a notice brings, Coach's, on any notice", async () => {
    const { withLine } = await import("../src/cloud/handler.js");
    for (const [k, v] of Object.entries(PLANTED)) {
      // Each key alone, on a rules notice and on one with no rules.
      expect(withLine({ ...NOTICE, [k]: v })).not.toHaveProperty(k);
      expect(withLine({ type: "notice", id: "n", text: "t", [k]: v })).toEqual({ type: "notice", id: "n", text: "t" });
    }
    const served = withLine({ ...NOTICE, ...PLANTED }) as Record<string, unknown>;
    for (const k of ROW_KEYS) expect(served).not.toHaveProperty(k);
    expect(served.rules).toEqual(NOTICE.rules);
    // A notice with none is served as it came, and another card's own keys are its own.
    expect(withLine({ type: "notice", id: "n", text: "t" })).toEqual({ type: "notice", id: "n", text: "t" });
    expect(withLine({ type: "confirm", id: "k", text: "t", card_title: "x" })).toMatchObject({ card_title: "x" });
    expect(withoutRows({ type: "notice", ...PLANTED, limit_lines: [] })).toEqual({ type: "notice" });
  });

  it("serves only KIFF's rows and title over Coach's, and no lines_error of Coach's beside them", () => {
    const brief = briefOf(AGENT, [GRANT], CLASSES, RULES);
    const draft = noticeDraft(brief);
    if ("error" in draft) throw new Error(draft.error);
    const { card_title: _t, ...untitled } = previewOf(draft.body.cards);
    const served = withRows({ ...NOTICE, ...PLANTED }, draft.body.cards, brief, RULES, untitled);
    // KIFF gave no title: none is served, never Coach's.
    expect(served).not.toHaveProperty("card_title");
    expect(served).not.toHaveProperty("lines_error");
    expect(served).not.toHaveProperty("limit_lines");
    expect((served.cards as Array<{ lines: string[] }>).every((c) => c.lines[0]!.startsWith("KIFF's words"))).toBe(true);
    expect(served.rows_digest).toBe(rowsDigest(served));
    expect(withRows({ ...NOTICE, ...PLANTED }, draft.body.cards, brief, RULES, previewOf(draft.body.cards)).card_title).toBe("Refunds");
    // Where there are no rows, none of Coach's either.
    const none = withError({ ...NOTICE, ...PLANTED }, "no_grants");
    expect(none).toMatchObject({ lines_error: "no_grants" });
    for (const k of ["cards", "card_title", "rows_digest", "limit_lines"]) expect(none).not.toHaveProperty(k);
  });
});
