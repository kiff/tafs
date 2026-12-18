import { afterEach, describe, expect, it } from "vitest";
import { briefOf, cardsFor, lookupsCardID, type BriefGrant } from "../src/cloud/cards.js";
import { noticeDraft, noticeRowsOn, payOf, ruleIndexOf, rowsDigest, withError, withRows } from "../src/cloud/notice-rows.js";
import { type AgreedRule, rulesOf, waysTicked } from "../src/cloud/rules.js";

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
const NOTICE = { type: "notice", id: "rules-1", text: "Here's what Refunds may do.", rules: [{ ...RULES[0], title: "Reading charges" }, { ...RULES[1], title: "Refunds" }], limit_lines: [{ tool: "create_refund", words: "tafs cloud's own" }] };
// KIFF's preview words each Card it's sent, in its own shape: here, its lines and a field of its own.
const previewOf = (cards: Array<{ id: string }>) => ({ card_title: "Refunds", cards: [...cards].reverse().map((c) => ({ id: c.id, lines: [`KIFF's words for ${c.id}`], kiff_only: true })) });

describe("the rules notice's rows are KIFF's lines for the built Cards (notice-rows.ts)", () => {
  afterEach(() => { delete process.env.TAFS_NOTICE_ROWS; });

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
    // KIFF's title, the rows' digest, and no limit_lines: KIFF's lines say it. Coach's text and the rules stay.
    expect(served.card_title).toBe("Refunds");
    expect(served.rows_digest).toBe(rowsDigest(cards));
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

  it("gives another digest for any change in the rows, so an Agree over older rows is asked again", () => {
    const a = [{ id: "c1", lines: ["Up to €50 a refund"], rule: 1 }];
    expect(rowsDigest(a)).toBe(rowsDigest(JSON.parse(JSON.stringify(a))));
    expect(rowsDigest([{ ...a[0], lines: ["Up to €60 a refund"] }])).not.toBe(rowsDigest(a));
    expect(rowsDigest([{ ...a[0], rule: 0 }])).not.toBe(rowsDigest(a));
    // The same rows with their keys in another order (an app or a JSON library that writes them otherwise): one digest,
    // since it's over the rows' canonical JSON (JCS), never their bytes as written.
    expect(rowsDigest([{ rule: 1, lines: ["Up to €50 a refund"], id: "c1" }])).toBe(rowsDigest(a));
  });
});

// A checkout pay's Card needs the owner's three answers: the ways (the ways question's tick), and the currency and kinds of
// shop, which the pay's notice rule carries as the owner gave them, read whole. With all three, the notice has the pay's rows.
describe("a checkout pay's rows, from the owner's answers on its rule and the ways question", () => {
  const shop: BriefGrant = { id: "grt_p4yy0001", request: { agent: "shop-x", tools: [{ tool: "browse_pay", name: "browse_pay_p4yy" }] } };
  const classes = new Map([["browse_pay_p4yy", "money"]]);
  const pay = { tool: "browse_pay", over: "ask", ways: ["shop_system", "card_on_page"], limits: [{ quantity: "sum(amount)", window: "call", limit: 500 }] };
  const notice = (rule: Record<string, unknown>) => ({ type: "notice", id: "n", text: "Buys.", rules: [rule] });

  it("reads currency and categories on a pay's rule only, whole, and never refuses a notice over them", () => {
    const [r] = rulesOf(notice({ ...pay, currency: "EUR", categories: ["stationery_stores_office_and_school_supply_stores"] }))!;
    expect(r).toMatchObject({ currency: "EUR", categories: ["stationery_stores_office_and_school_supply_stores"] });
    // Not a currency code, or a kind of shop that isn't a name: not read, so the pay stays unanswered.
    for (const bad of [{ currency: "eur" }, { currency: "EURO" }, { categories: [] }, { categories: ["Stationery shops"] }, { categories: "x" }, { categories: Array.from({ length: 21 }, (_, i) => `kind_${i}`) }]) {
      const [x] = rulesOf(notice({ ...pay, currency: "EUR", categories: ["books"], ...bad }))!;
      expect(x!.currency !== undefined && x!.categories !== undefined, JSON.stringify(bad)).toBe(false);
    }
    // On any other rule (a refund's currency, as notices have written it): ignored, the notice read as before.
    const [refund] = rulesOf(notice({ tool: "refund_charge", over: "refuse", currency: "USD", categories: ["x"] }))!;
    expect(refund).toEqual({ tool: "refund_charge", over: "refuse" });
  });

  it("builds the pay's Card once its rule carries the answers and the ways are ticked", () => {
    const answered: AgreedRule = { ...(pay as AgreedRule), currency: "EUR", categories: ["books"] };
    const brief = briefOf("shop-x", [shop], classes, [answered], payOf([answered], ["shop_system", "card_on_page"]));
    const draft = noticeDraft(brief);
    expect("body" in draft && draft.body.cards[0]).toMatchObject({ grants: [{ action: "browse_pay_p4yy", purchase: { currency: "EUR", categories: ["books"], ways: ["shop_system", "card_on_page"] } }] });
    // Ways not ticked, or other ways ticked; currency or kinds of shop not given: still unanswered.
    expect(noticeDraft(briefOf("shop-x", [shop], classes, [answered], payOf([answered], undefined)))).toEqual({ error: "pay_unanswered" });
    expect(noticeDraft(briefOf("shop-x", [shop], classes, [answered], payOf([answered], ["card_on_page"])))).toEqual({ error: "pay_unanswered" });
    expect(payOf([pay as AgreedRule], ["shop_system", "card_on_page"])).toBeUndefined();
  });

  it("reads the ways the owner last ticked on a ways question, as Approve reads them", () => {
    const q = { type: "questions", id: "pay", questions: [{ id: "ways", text: "How do you pay?", multi: true, options: ["shop_system", "card_on_page", "chrome_ready", "shop_page"].map((value) => ({ value, label: value })) }] };
    const answered = (values: string[], extra: Record<string, unknown> = {}) => ({ kind: "answered", run: "r", body: { id: "pay", type: "questions", answer: { ways: { values } }, ...extra } });
    const shown = { kind: "component", run: "r", body: q };
    expect(waysTicked([shown, answered(["shop_system", "card_on_page"])])).toEqual(["shop_system", "card_on_page"]);
    expect(waysTicked([shown])).toBeUndefined();
    // Another's answer, or words written while it waited, isn't the owner's tick.
    expect(waysTicked([shown, answered(["shop_system"], { answered_by: "coach" })])).toBeUndefined();
    // A later answer replaces the tick.
    expect(waysTicked([shown, answered(["shop_system"]), answered(["shop_page"])])).toEqual(["shop_page"]);
  });
});
