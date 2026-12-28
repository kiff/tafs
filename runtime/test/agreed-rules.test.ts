import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cardRulesOf, type CardRule, heldOff, heldTools, type HeldTool, inCardShape, keptByKIFF, marksIn, marksOfDraft, marksOn, type RuleLimit, type RuleMark, rulesDigest, sameMark, staysOn, theirWords, withMarks } from "../src/cloud/agreed-rules.js";

const KIFF = JSON.parse(readFileSync(new URL("./fixtures/kiff-rules.json", import.meta.url), "utf8")) as { cases: Array<{ name: string; rules: CardRule[]; digest: string }> };
const REFUND: CardRule = { tool: "refund_charge", each_call: "runs", limits: [
  { of: "sum(amount)", most: 5000, currency: "EUR", window: "each", past: "asks" },
  { of: "sum(amount)", most: 20000, currency: "EUR", window: "calendar_day", past: "refused" }] };
const READ: CardRule = { tool: "read_charge", each_call: "runs" };
const notice = (...rules: unknown[]) => ({ type: "notice", id: "n1", text: "Refunds.", rules });

describe("the rules a person agreed, as KIFF has them", () => {
  it("makes the digest KIFF makes, of every example KIFF keeps, in whatever order the rules came", () => {
    expect(KIFF.cases.length).toBeGreaterThan(10);
    for (const c of KIFF.cases) {
      expect([c.name, rulesDigest(c.rules)]).toEqual([c.name, c.digest]);
      const turned = [...c.rules].reverse().map((r) => ({ ...r, ...(r.limits ? { limits: [...r.limits].reverse().map((l) => ({ ...l, ...(l.currency ? { currency: l.currency.toLowerCase() } : {}) })) } : {}) }));
      expect([c.name, rulesDigest(turned)]).toEqual([c.name, c.digest]);
    }
  });

  it("reads each of KIFF's examples off a notice as it is, and what stands beside a rule is no part of it", () => {
    for (const c of KIFF.cases.filter((x) => x.rules.length)) expect([c.name, rulesDigest(cardRulesOf(notice(...c.rules))!)]).toEqual([c.name, c.digest]);
    const beside = notice({ ...REFUND, asked: "refund customers", suggested: true, limits: REFUND.limits!.map((l) => ({ ...l, suggested: true })) }, READ);
    expect(rulesDigest(cardRulesOf(beside)!)).toBe(rulesDigest([REFUND, READ]));
  });

  it("reads a notice whole or not at all: a field it doesn't know is never left out in silence", () => {
    for (const bad of [
      { ...READ, visible_to: "everyone" }, { ...REFUND, limits: [{ ...REFUND.limits![0], from: 3 }] }, { ...READ, each_call: "sometimes" },
      { ...REFUND, limits: [{ ...REFUND.limits![0], window: "fortnight" }] }, { ...REFUND, limits: [{ ...REFUND.limits![0], most: 1.5 }] }, { ...READ, tool: " read_charge" }, { tool: "x", over: "ask" },
    ]) expect([bad, cardRulesOf(notice(READ, bad))]).toEqual([bad, undefined]);
    expect(cardRulesOf(notice(READ, READ))).toBeUndefined();
    // Thirty days is a time KIFF has for what a taf buys and for nothing else: a rule that sends money over it is one KIFF refuses.
    const month = { of: "sum(total)", most: 20000, currency: "EUR", window: "rolling_30d", past: "refused" };
    const buys = { tool: "pay_checkout", each_call: "asks", purchase: { currency: "EUR", categories: ["office"] } };
    expect(cardRulesOf(notice({ ...buys, limits: [month] }))?.[0]!.limits).toEqual([month]);
    expect(cardRulesOf(notice({ ...buys, limits: [{ of: "count", most: 3, window: "rolling_30d", past: "refused" }] }))).toBeUndefined();
    expect(cardRulesOf(notice({ ...REFUND, limits: [month] }))).toBeUndefined();
    const { limits: _none, ...held } = { action: "pay_checkout_k3f9", each_call: "asks", limits: [] };
    expect(heldTools([{ ...held, limits: [month], purchase: buys.purchase }])?.[0]!.limits).toEqual([month]);
    expect(heldTools([{ ...held, limits: [month] }])).toBeUndefined();
    expect(inCardShape(notice({ tool: "read_charge", over: "ask" }))).toBe(false);
  });
});

describe("whose idea it was", () => {
  const typed = ["Refund customers  when they ask.\nUp to €50 is fine", "請求書を送って"];
  it("takes a tool for theirs when the words it's for are words they typed, in any script, and for nothing less", () => {
    for (const [q, theirs] of [["refund customers when they ask", "Refund customers when they ask"], ["REFUND CUSTOMERS", "Refund customers"], ["請求書を送", "請求書を送"], ["€50", "€50"]]) expect([q, theirWords(q, typed)]).toEqual([q, theirs]);
    for (const q of [undefined, "", "a", "fund customers", "refund custom", "send the invoice", "…", "customers refund"]) expect([q, theirWords(q, typed)]).toEqual([q, undefined]);
  });

  it("marks a tool with no words of theirs, and one Coach marks itself; that Coach's mark is missing proves nothing", () => {
    const none = () => true;
    expect(marksOn(notice({ ...REFUND, asked: "refund customers" }, READ), typed, none)).toEqual([{ tool: "read_charge" }]);
    expect(marksOn(notice({ ...REFUND, asked: "refund customers", suggested: true }), typed, none)).toEqual([{ tool: "refund_charge" }]);
    expect(marksOn(notice(READ), typed, none, new Set(["read_charge"]))).toEqual([]);
  });

  it("says which of the rules a tool of Coach's was chosen for, and nothing of the kind where the tool is theirs", () => {
    const none = () => true, look = { ...READ, for: { tool: "refund_charge" } }, asked = { ...REFUND, asked: "refund customers" };
    const mark = { tool: "read_charge", for: { tool: "refund_charge" } };
    expect(marksOn(notice(asked, look), typed, none)).toEqual([mark]);
    // Shown, it carries the mark as well, and reads the same the next time.
    const shown = withMarks(notice(asked, look), [mark]);
    expect((shown.rules as unknown[])[1]).toEqual({ ...look, suggested: true });
    expect(marksOn(shown, typed, none)).toEqual([mark]);
    expect(marksOn(notice(asked, { ...look, asked: "refund customers" }), typed, none)).toEqual([]);
    expect(marksOn(notice(asked, look), typed, none, new Set(["read_charge"]))).toEqual([]);
    expect(rulesDigest(cardRulesOf(notice(asked, look))!)).toBe(rulesDigest([REFUND, READ]));
    // Of no rule of this notice, of itself, or with more than a tool's name: the notice isn't read.
    for (const bad of [{ tool: "gone" }, { tool: "read_charge" }, { tool: "refund_charge", on: "other" }, { tool: "refund_charge", why: "needed" }, "refund_charge", null]) expect([bad, cardRulesOf(notice(asked, { ...READ, for: bad }))]).toEqual([bad, undefined]);
  });

  // One sentence can stand behind two tools' limits, and a tool that moves money says whose idea it was in no other place.
  it("never takes a tool for theirs by the words of its limit, with one tool or with two", () => {
    const limited = (tool: string) => ({ ...REFUND, tool, limits: [{ ...REFUND.limits![0], asked: "up to €50" }] }), of = (tool: string) => [{ tool }, { tool, limit: 0, words: "Up to €50" }];
    expect(marksOn(notice(limited("refund_charge") as never), typed, () => true)).toEqual(of("refund_charge"));
    expect(marksOn(notice(limited("refund_charge") as never, limited("send_payout") as never), typed, () => true)).toEqual([...of("refund_charge"), ...of("send_payout")]);
    expect(marksOn(notice({ ...limited("refund_charge"), asked: "refund customers" } as never), typed, () => true)).toEqual([of("refund_charge")[1]]);
  });

  // Invariant: what a change leaves as its person signed it is theirs, in whatever chat the change is said
  // Category: truth
  // Attack: whose idea a rule was is worked out from one chat's words, and a change is mostly said in a new one
  it("asks whose idea it was of what a change puts, and never of what only stays, and each of the two is said for itself", () => {
    const [each, daily] = REFUND.limits!, nobody = () => false, new_chat: string[] = ["At most 200 a day"];
    const marks = (...rules: unknown[]) => marksOn(notice(...rules), new_chat, nobody);
    expect(marks({ ...READ, stays: true }, { ...REFUND, stays: true, limits: [{ ...each, stays: true }, { ...daily, stays: true }] })).toEqual([]);
    expect(marks({ ...REFUND, stays: true, limits: [{ ...each, stays: true }, daily] })).toEqual([{ tool: "refund_charge", limit: 1 }]);
    expect(marks({ ...REFUND, limits: [{ ...each, stays: true }, { ...daily, asked: "at most 200 a day" }] })).toEqual([{ tool: "refund_charge" }, { tool: "refund_charge", limit: 1, words: "At most 200 a day" }]);
    const buys = { ...READ, purchase: { currency: "EUR", categories: ["book_stores"] } };
    expect([marks({ ...buys, stays: true }), marks(buys)]).toEqual([[], [{ tool: "read_charge" }, { tool: "read_charge", kinds: true }]]);
  });

  it("reads what stays off a notice beside the rules, so they're the same rules, and in no other shape", () => {
    const [each, daily] = REFUND.limits!;
    const kept = notice({ ...READ, stays: true }, { ...REFUND, limits: [{ ...each, stays: true }, daily] });
    expect(rulesDigest(cardRulesOf(kept)!)).toBe(rulesDigest([REFUND, READ]));
    expect(staysOn(kept)).toEqual([{ tool: "read_charge" }, { tool: "refund_charge", limit: 0 }]);
    expect(staysOn(notice(READ, REFUND))).toEqual([]);
    for (const stays of [false, "true", 1, null, { each_call: true }]) {
      expect([stays, cardRulesOf(notice({ ...READ, stays }))]).toEqual([stays, undefined]);
      expect([stays, cardRulesOf(notice({ ...REFUND, limits: [{ ...each, stays }] }))]).toEqual([stays, undefined]);
    }
    // What stays was signed as it is: nobody says anew that it was Coach's idea.
    for (const both of [{ ...READ, stays: true, suggested: true }, { ...REFUND, limits: [{ ...each, stays: true, suggested: true }] }, { ...READ, stays: true, purchase: { currency: "EUR", categories: ["book_stores"], suggested: true } }]) expect(cardRulesOf(notice(both))).toBeUndefined();
  });

  it("reads what stays off KIFF's draft by the rules' places, and nothing at all where one can't be read", () => {
    const rules = [READ, REFUND], none = { each_call: false, limits: [] }, whole = { each_call: true, limits: [] };
    expect([keptByKIFF(rules, undefined), keptByKIFF(rules, null), keptByKIFF(rules, [none, none])]).toEqual([[], [], []]);
    expect(keptByKIFF(rules, [{ ...whole, kept: true }, { each_call: false, limits: [1] }])).toEqual([{ tool: "read_charge" }, { tool: "refund_charge", limit: 1 }]);
    for (const bad of [[whole], [whole, none, none], [{ each_call: true, limits: [0] }, none], [none, { each_call: true, limits: [2] }], [none, { each_call: true, limits: [-1] }], [none, { each_call: "yes", limits: [] }], [none, { each_call: true }], [none, { each_call: true, limits: [0, 0] }], [none, true], [none, undefined], {}, "stays"]) {
      expect([bad, keptByKIFF(rules, bad)]).toEqual([bad, undefined]);
    }
  });

  // Attack: this reader and KIFF drift apart, and each is right by a test of its own
  it("reads what stays off KIFF's own answer, whose rules are the ones it says it of", () => {
    const served = JSON.parse(readFileSync(new URL("./fixtures/kiff-change-draft-served.json", import.meta.url), "utf8")) as { rules: unknown[]; rules_digest: string; stays: unknown };
    const rules = cardRulesOf(notice(...served.rules))!;
    expect(rulesDigest(rules)).toBe(served.rules_digest);
    expect(keptByKIFF(rules, served.stays)).toEqual([{ tool: "read_charge" }, { tool: "read_charge", limit: 0 }, { tool: "refund_charge" }, { tool: "refund_charge", limit: 0 }]);
  });

  it("says nobody's idea of what stays, by the limit's own figure and not its place, and keeps every other mark", () => {
    const [each, daily] = REFUND.limits!, given = { rules: [{ ...REFUND, limits: [daily!, each!] }, READ], marks: [{ tool: "refund_charge" }, { tool: "refund_charge", limit: 0 }, { tool: "refund_charge", limit: 1 }, { tool: "read_charge", words: "look it up" }] };
    const of = (...stays: RuleMark[]) => marksOfDraft({ rules: [READ, REFUND], stays }, given);
    expect(of()).toEqual(given.marks);
    expect(of({ tool: "refund_charge", limit: 0 })).toEqual([{ tool: "refund_charge" }, { tool: "refund_charge", limit: 0 }, { tool: "read_charge", words: "look it up" }]);
    expect(of({ tool: "refund_charge" }, { tool: "read_charge" })).toEqual([{ tool: "refund_charge", limit: 0 }, { tool: "refund_charge", limit: 1 }, { tool: "read_charge", words: "look it up" }]);
  });

  it("marks each figure that isn't theirs, by its place in the rule", () => {
    const of = notice({ ...REFUND, asked: "refund customers" });
    expect(marksOn(of, typed, (l) => l.most === 5000)).toEqual([{ tool: "refund_charge", limit: 1 }]);
    expect(marksOn(notice({ ...REFUND, asked: "refund customers", limits: [{ ...REFUND.limits![0], suggested: true }] }), typed, () => true)).toEqual([{ tool: "refund_charge", limit: 0 }]);
  });
});

// "Never more than three times a day" has no figure in it, so the limit was called Coach's to the one who had just said it. The
// words it's from go to KIFF, which shows them beside it: whether they say the same is read by the person, and by nothing here.
// Invariant: a kind of shop reads as the person's only beside words of theirs for that kind alone, and every other as Coach's pick
// Category: truth
// Attack: a Card that buys names some kinds of shop, so Coach picks them where nobody did, and its person signs them as their own
describe("the kinds of shop a purchase may be at", () => {
  const typed = ["Buy pens for the office from Stationery shops only, or from a book shop, up to 30 euros by yourself", "文房具店だけで買って"];
  const STATIONERY = "stationery_stores_office_and_school_supply_stores", PAPER = "stationary_office_supplies_printing_and_writing_paper";
  const at = (kind: string, words: unknown) => ({ kind, words });
  const buys = (more: Record<string, unknown>) => ({ type: "notice", rules: [{ tool: "browse_pay", each_call: "asks", asked: "buy pens", purchase: { currency: "EUR", categories: ["book_stores"], ...more } }] });
  const picked = [{ tool: "browse_pay", kinds: true }];

  it("are Coach's where it says so, or where the words it says they're from aren't theirs", () => {
    expect(marksOn(buys({ suggested: true }), typed, () => false)).toEqual(picked);
    expect(marksOn(buys({ suggested: true, asked: [at("book_stores", "book shop")] }), typed, () => false)).toEqual(picked);
    // Words that aren't theirs, none at all, more than KIFF takes, a kind that isn't on the rule, one for the list, and an entry that can't be read.
    const long = `book shop ${"a".repeat(120)}`;
    for (const asked of [[at("book_stores", "papeterie")], [], [at("book_stores", "")], [at("book_stores", long)], [at(PAPER, "book shop")], "book shop", [null], ["book shop"], [at("book_stores", 3)]]) {
      expect(marksOn(buys({ asked }), [...typed, long], () => false), JSON.stringify(asked)).toEqual(picked);
    }
    expect(marksOn(buys({}), typed, () => false)).toEqual(picked);
  });

  it("are the person's where each has their own words for it, said as they typed them and in the rule's order", () => {
    expect(marksOn(buys({ asked: [at("book_stores", "BOOK  shop")] }), typed, () => false)).toEqual([{ tool: "browse_pay", kind: "book_stores", words: "book shop" }]);
    expect(marksOn(buys({ categories: [STATIONERY, "book_stores"], asked: [at("book_stores", "from a book shop"), at(STATIONERY, "from stationery shops only")] }), typed, () => false)).toEqual([
      { tool: "browse_pay", kind: STATIONERY, words: "from Stationery shops only" }, { tool: "browse_pay", kind: "book_stores", words: "from a book shop" }]);
    expect(marksOn(buys({ categories: [STATIONERY], asked: [at(STATIONERY, "文房具店だけ")] }), typed, () => false)).toEqual([{ tool: "browse_pay", kind: STATIONERY, words: "文房具店だけ" }]);
  });

  it("are never the person's for a kind beyond the one they named", () => {
    // One kind named and two on the rule: with no words for the second, with the same, with a part of them, or with the first said twice.
    const first = at(STATIONERY, "from stationery shops only");
    for (const more of [[], [at(PAPER, "from Stationery shops only")], [at(PAPER, "stationery shops")], [at(PAPER, "pens for the office from stationery shops only")], [first], [at(PAPER, "office supply shops")]]) {
      expect(marksOn(buys({ categories: [STATIONERY, PAPER], asked: [first, ...more] }), typed, () => false), JSON.stringify(more)).toEqual(picked);
    }
    expect(marksOn(buys({ categories: [STATIONERY], asked: [first, at("book_stores", "a book shop")] }), typed, () => false)).toEqual(picked);
  });

  it("are no part of the rules, and a mark of theirs is none of the tool's", () => {
    const plain = cardRulesOf(buys({}))!, said = cardRulesOf(buys({ suggested: true, asked: [at("book_stores", "x")] }))!;
    expect(rulesDigest(said)).toBe(rulesDigest(plain));
    const mark = [{ tool: "browse_pay", kinds: true as const }];
    const shown = withMarks(buys({}), mark).rules as Array<Record<string, unknown>>;
    expect(shown[0]).toMatchObject({ purchase: { suggested: true } });
    expect(shown[0]!.suggested).toBeUndefined();
    expect(marksIn(plain, { rules: said, marks: mark })).toEqual(mark);
    const holds: HeldTool = { action: "pay", each_call: "asks", limits: [], purchase: { currency: "EUR", categories: ["book_stores"] } };
    expect(heldOff([{ rule: plain[0]!, action: "pay" }], [holds], mark)).toEqual([]);
    const theirs = [{ tool: "browse_pay", kind: "book_stores", words: "book shop" }];
    expect(withMarks(buys({}), theirs)).toEqual(buys({}));
    expect(marksIn(plain, { rules: said, marks: theirs })).toEqual(theirs);
    expect(heldOff([{ rule: plain[0]!, action: "pay" }], [holds], theirs)).toEqual([]);
    expect(heldOff([{ rule: plain[0]!, action: "pay" }], [{ ...holds, suggested: true }], mark).map((o) => o.what)).toEqual(["mark"]);
  });

  it("are one mark, and the tool, a figure of it and the same on another connection are others", () => {
    const kinds = { tool: "browse_pay", kinds: true as const };
    expect(sameMark(kinds, { ...kinds, words: "x" })).toBe(true);
    for (const other of [{ tool: "browse_pay" }, { tool: "browse_pay", limit: 0 }, { ...kinds, on: "two" }, { ...kinds, tool: "pay" }, { tool: "browse_pay", kind: "book_stores" }]) expect(sameMark(kinds, other)).toBe(false);
    expect(sameMark({ tool: "browse_pay", kind: "book_stores", words: "a" }, { tool: "browse_pay", kind: "book_stores", words: "b" })).toBe(true);
    expect(sameMark({ tool: "browse_pay", kind: "book_stores" }, { tool: "browse_pay", kind: STATIONERY })).toBe(false);
  });
});

describe("a limit that its person said in words", () => {
  const typed = ["Tell me which emails I need to answer.", "Never look  more than\nthree times a day, in all"];
  const day = { of: "count", most: 3, window: "calendar_day", past: "refused" };
  const limit = (more: object) => notice({ tool: "read_mail", each_call: "runs", asked: "tell me which emails", limits: [{ ...day, ...more }] } as never);
  const none = () => false;
  const signed = new Set(["read_mail"]); // the tool itself is theirs already

  it("is said with those words, as they typed them and never as Coach did", () => {
    expect(marksOn(limit({ asked: "NEVER LOOK more than three times a day" }), typed, none, signed)).toEqual([{ tool: "read_mail", limit: 0, words: "Never look more than three times a day" }]);
    expect(marksOn(limit({ asked: "一日三回まで" }), ["メールは一日三回まで見て"], none, signed)).toEqual([{ tool: "read_mail", limit: 0, words: "一日三回まで" }]);
  });

  it("is Coach's where they typed no such words, where there are too many, and where Coach says it's Coach's", () => {
    const long = `never ${"look at my mail ".repeat(8)}more than thrice`;
    for (const [more, said] of [[{ asked: "at most three a day" }, typed], [{ asked: " " }, typed], [{}, typed], [{ asked: long }, [long]], [{ asked: "three times a day", suggested: true }, typed]] as const)
      expect(marksOn(limit(more), said, none, signed)).toEqual([{ tool: "read_mail", limit: 0 }]);
  });

  it("has its words beside it where the figure itself is theirs too, and needs none", () => {
    const day = { of: "sum(amount)", most: 41000, currency: "EUR", window: "calendar_day", past: "asks" }, said = ["Take deposits by yourself, never more than €410 a day in all."];
    const deposit = (more: object) => notice({ tool: "read_mail", each_call: "runs", limits: [{ ...day, ...more }] } as never);
    // Coach wrote that it asks past it: what they typed stands beside that, for them to read before they sign.
    expect(marksOn(deposit({ asked: "never more than €410 a day in all" }), said, () => true, signed)).toEqual([{ tool: "read_mail", limit: 0, words: "never more than €410 a day in all" }]);
    for (const more of [{}, { asked: "at most €410 a day" }, { asked: `never ${"more ".repeat(30)}` }])
      expect(marksOn(deposit(more), said, () => true, signed)).toEqual([]);
  });

  it("is no idea of Coach's on the notice, nor in what the Cards are held to, and keeps its words where KIFF orders limits its own way", () => {
    const shown = limit({ asked: "three times a day" }), marks = marksOn(shown, typed, none, signed), rules = cardRulesOf(shown)!;
    expect(withMarks(shown, marks)).toEqual(shown);
    expect(JSON.stringify(rules)).not.toContain("asked");
    const held = (suggested: boolean): HeldTool[] => [{ action: "mail_k3", each_call: "runs", limits: [{ ...day, ...(suggested ? { suggested } : {}) } as never] }];
    expect(heldOff([{ rule: rules[0]!, action: "mail_k3" }], held(false), marks)).toEqual([]);
    expect(heldOff([{ rule: rules[0]!, action: "mail_k3" }], held(true), marks).map((o) => o.what)).toEqual(["mark"]);
    const kept = [{ ...rules[0]!, limits: [{ ...day, most: 9, past: "asks" as const }, ...rules[0]!.limits!] }];
    expect(marksIn(kept as never, { rules, marks })).toEqual([{ tool: "read_mail", limit: 1, words: "three times a day" }]);
  });
});

describe("what KIFF's Cards hold against what was agreed", () => {
  const rules = [{ rule: REFUND, action: "refund_charge_k3f9" }, { rule: READ, action: "read_charge_k3f9" }];
  const holds = (change: (h: HeldTool[]) => void = () => {}): HeldTool[] => {
    const h: HeldTool[] = [{ action: "read_charge_k3f9", each_call: "runs", limits: [] }, { action: "refund_charge_k3f9", each_call: "runs", limits: structuredClone(REFUND.limits!) }];
    change(h);
    return h;
  };
  const off = (change: (h: HeldTool[]) => void, r = rules) => heldOff(r, holds(change), []).map((o) => `${o.tool} ${o.what}`);

  it("finds nothing where the Cards say what was agreed, in any order, and KIFF asking of some calls is no difference", () => {
    expect(off(() => {})).toEqual([]);
    expect(off((h) => { h.reverse(); h[0]!.limits.reverse(); })).toEqual([]);
    expect(off((h) => { h[0]!.each_call = "some"; })).toEqual([]);
  });

  it("finds a Card that says anything else", () => {
    expect(off((h) => { h[1]!.limits[0]!.most = 50000; })).toEqual(["refund_charge limit", "refund_charge extra_limit"]);
    expect(off((h) => { h[1]!.limits[1]!.window = "rolling_7d"; })).toEqual(["refund_charge limit", "refund_charge extra_limit"]);
    expect(off((h) => { h[1]!.limits[1]!.past = "asks"; })).toEqual(["refund_charge limit", "refund_charge extra_limit"]);
    expect(off((h) => { h[1]!.limits[0]!.currency = "USD"; })).toEqual(["refund_charge limit", "refund_charge extra_limit"]);
    expect(off((h) => { h[1]!.limits.pop(); })).toEqual(["refund_charge limit"]);
    expect(off((h) => { h[0]!.limits.push({ of: "count", most: 5, window: "calendar_day", past: "refused" }); })).toEqual(["read_charge extra_limit"]);
    expect(off((h) => { h.pop(); })).toEqual(["refund_charge no_card"]);
    expect(off((h) => { h.push({ action: "delete_customer_k3f9", each_call: "asks", limits: [] }); })).toEqual(["delete_customer_k3f9 no_rule"]);
    expect(off((h) => { h[0]!.each_call = "refused"; })).toEqual(["read_charge each_call"]);
  });

  it("tells apart a tool agreed to run that asks each time, and never takes one agreed to ask that runs, or asks of some", () => {
    expect(off((h) => { h[1]!.each_call = "asks"; h[1]!.limits.shift(); })).toEqual(["refund_charge asks"]);
    const asks = [{ rule: { ...READ, each_call: "asks" as const }, action: "read_charge_k3f9" }];
    for (const each_call of ["runs", "some", "refused"]) expect(heldOff(asks, [{ action: "read_charge_k3f9", each_call, limits: [] }], []).map((o) => o.what)).toEqual(["each_call"]);
    expect(heldOff(asks, [{ action: "read_charge_k3f9", each_call: "asks", limits: [] }], [])).toEqual([]);
  });

  it("holds the wait they asked for, and the marks, one missing or one too many", () => {
    const wait = [{ rule: { tool: "send", each_call: "asks" as const, wait: "1h30m" }, action: "send" }];
    expect(heldOff(wait, [{ action: "send", each_call: "asks", limits: [], wait_seconds: 5400 }], [])).toEqual([]);
    expect(heldOff(wait, [{ action: "send", each_call: "asks", limits: [], wait_seconds: 600 }], []).map((o) => o.what)).toEqual(["wait"]);
    expect(heldOff(rules, holds(), [{ tool: "refund_charge", limit: 1 }]).map((o) => o.what)).toEqual(["mark"]);
    expect(heldOff(rules, holds((h) => { h[1]!.limits[1]!.suggested = true; }), [{ tool: "refund_charge", limit: 1 }])).toEqual([]);
    expect(heldOff(rules, holds((h) => { h[0]!.suggested = true; }), []).map((o) => o.what)).toEqual(["mark"]);
  });

  it("holds a purchase to its ways in order, its kinds of shop and its currency", () => {
    const rule: CardRule = { tool: "browse_pay", each_call: "asks", purchase: { currency: "EUR", ways: ["card_on_page", "shop_system"], categories: ["book_stores", "toy_stores"] },
      limits: [{ of: "sum(total)", most: 3000, currency: "EUR", window: "each", past: "asks" }, { of: "sum(total)", most: 9000, currency: "EUR", window: "calendar_day", past: "refused" }] };
    const buys = (change: Partial<HeldTool> = {}): HeldTool => ({ action: "browse_pay", each_call: "asks", limits: [rule.limits![1]!], purchase: { ...rule.purchase!, categories: ["toy_stores", "book_stores"] }, ...change });
    const what = (h: HeldTool) => heldOff([{ rule, action: "browse_pay" }], [h], []).map((o) => o.what);
    expect(what(buys())).toEqual([]);
    expect(what(buys({ each_call: "runs" }))).toEqual(["each_call", "limit"]);
    expect(what(buys({ limits: [] }))).toEqual(["limit"]);
    expect(what(buys({ purchase: { ...rule.purchase!, ways: ["shop_system", "card_on_page"] } }))).toEqual(["purchase"]);
    expect(what(buys({ purchase: { ...rule.purchase!, categories: ["book_stores"] } }))).toEqual(["purchase"]);
    expect(what(buys({ purchase: undefined }))).toEqual(["purchase"]);
  });

  // Category: money. Attack: a Card that buys by itself passes on a yes to "ask me each time", or up to another figure than
  // theirs, or past one they said is never passed; or they agree to "€100 a week, by yourself" and sign a Card that always asks.
  it("lets a purchase go by itself only inside the total they agreed, up to their figure for one where they gave it", () => {
    const upTo = { of: "sum(total)", most: 3000, currency: "EUR", window: "each", past: "asks" } as const;
    const month = { of: "sum(total)", most: 20000, currency: "EUR", window: "rolling_30d", past: "asks" } as const;
    const purchase = { currency: "EUR", ways: ["card_on_page"], categories: ["book_stores"] };
    const what = (agreed: Partial<CardRule>, held: Partial<HeldTool>) => heldOff([{ rule: { tool: "browse_pay", each_call: "runs", purchase, limits: [upTo, month], ...agreed }, action: "browse_pay" }],
      [{ action: "browse_pay", each_call: "runs", purchase, limits: [upTo, month], ...held }], []).map((o) => o.what);
    expect(what({}, {})).toEqual([]);
    expect(what({}, { each_call: "some" })).toEqual([]);
    expect(what({ each_call: "asks" }, {})).toEqual(["each_call"]);
    // Which figures let one go by itself is KIFF's to say: their total alone does, and where none does, they hear that each asks.
    expect(what({ limits: [month] }, { limits: [month] })).toEqual([]);
    expect(what({ limits: [month] }, { each_call: "asks", limits: [] })).toEqual(["asks"]);
    expect(what({ limits: [month] }, { limits: [{ ...month, most: 30000 }] })).toEqual(["limit", "extra_limit"]);
    expect(what({ limits: [upTo] }, { each_call: "asks", limits: [] })).toEqual(["asks"]);
    expect(what({ limits: [] }, { each_call: "asks", limits: [] })).toEqual(["asks"]);
    expect(what({}, { limits: [{ ...upTo, most: 5000 }, month] })).toEqual(["limit", "extra_limit"]);
    expect(what({}, { limits: [{ ...upTo, currency: "USD" }, month] })).toEqual(["limit", "extra_limit"]);
    expect(what({}, { limits: [upTo] })).toEqual(["limit"]);
    expect(what({ limits: [{ ...upTo, past: "refused" }, month] }, {})).toEqual(["limit", "extra_limit"]);
    // "Never more than €30 each, and €100 in all": KIFF says whether one goes, and a figure that never gives way is held as it is.
    const never = { ...upTo, past: "refused" } as const;
    expect(what({ limits: [never, month] }, { limits: [never, month] })).toEqual([]);
    expect(what({ limits: [never, month] }, { each_call: "asks", limits: [never] })).toEqual(["asks"]);
    expect(what({ limits: [never, month] }, { limits: [month] })).toEqual(["limit"]);
    // KIFF pays none by itself for this account: they hear that each asks, before they agree.
    expect(what({}, { each_call: "asks", limits: [] })).toEqual(["asks"]);
    expect(what({ each_call: "asks" }, { each_call: "asks", limits: [] })).toEqual([]);
  });

  it("reads KIFF's holds whole or not at all", () => {
    const raw = [{ action: "a", each_call: "runs", limits: [{ of: "count", most: 3, window: "calendar_day", past: "asks", wait_seconds: 86400 }], opens: [], ceiling: true }];
    expect(heldTools(raw)?.[0]?.limits).toEqual([{ of: "count", most: 3, window: "calendar_day", past: "asks" }]);
    for (const bad of [undefined, null, {}, [{ action: "a", each_call: "runs" }], [{ ...raw[0], limits: [{ of: "count" }] }], [...raw, 3], [...raw, { ...raw[0], action: "A" }], [{ ...raw[0], runs_under: 3000 }], [{ ...raw[0], purchase: { currency: "EUR", categories: ["book_stores"], alone: 3000 } }]]) expect(heldTools(bad)).toBeUndefined();
  });
});

describe("one total over several tools", () => {
  const ALL = { of: "sum(amount)", most: 41000, currency: "EUR", window: "calendar_day", past: "refused" as const };
  const DEPOSIT: CardRule = { tool: "deposit", each_call: "runs", limits: [{ ...ALL, with: [{ tool: "invoice" }, { tool: "book", on: "Büro" }] }] };
  const INVOICE: CardRule = { tool: "invoice", each_call: "runs" }, BOOK: CardRule = { tool: "book", on: "Büro", each_call: "runs" };
  const over = (...names: unknown[]) => ({ ...DEPOSIT, limits: [{ ...ALL, with: names }] });

  it("puts two totals that differ only in what they count in one order, whichever came first", () => {
    const two = [{ ...ALL, with: [{ tool: "invoice" }] }, { ...ALL, with: [{ tool: "book", on: "Büro" }] }, { ...ALL, with: [{ tool: "book", on: "Büro" }, { tool: "invoice" }] }, ALL];
    const digests = [two, [...two].reverse(), [two[2]!, two[0]!, two[3]!, two[1]!]].map((limits) => rulesDigest([{ ...DEPOSIT, limits }]));
    expect(new Set(digests).size).toBe(1);
  });

  it("is a figure on one rule that names the others, in the digest in one order, and in no digest where there's none", () => {
    const read = cardRulesOf(notice(DEPOSIT, INVOICE, BOOK))!;
    expect(read).toEqual([DEPOSIT, INVOICE, BOOK]);
    expect(rulesDigest([over({ on: "Büro", tool: "book" }, { tool: "invoice" }) as CardRule, BOOK, INVOICE])).toBe(rulesDigest(read));
    expect(rulesDigest(read)).toBe(createHash("sha256").update('kiff.rules.v1\n[{"each_call":"runs","on":"Büro","tool":"book"},'
      + '{"each_call":"runs","limits":[{"currency":"EUR","most":41000,"of":"sum(amount)","past":"refused","window":"calendar_day","with":[{"on":"Büro","tool":"book"},{"tool":"invoice"}]}],"tool":"deposit"},'
      + '{"each_call":"runs","tool":"invoice"}]').digest("hex"));
    expect(rulesDigest([{ ...DEPOSIT, limits: [ALL] }, INVOICE, BOOK])).not.toBe(rulesDigest(read));
  });

  it("counts other rules of the same notice over a time, each once, or the whole notice isn't read", () => {
    const bad: unknown[] = [over(), over({ tool: "deposit" }), over({ tool: "invoice" }, { tool: "invoice" }), over({ tool: "refund" }), over({ tool: "book" }), over("invoice"), over({ tool: "invoice", most: 5 }),
      { ...DEPOSIT, limits: [{ ...ALL, with: { tool: "invoice" } }] }, { ...DEPOSIT, limits: [{ ...ALL, window: "each", past: "asks", with: [{ tool: "invoice" }] }] }];
    for (const b of bad) expect([b, cardRulesOf(notice(b, INVOICE, BOOK))]).toEqual([b, undefined]);
  });

  const rules = [{ rule: DEPOSIT, action: "deposit_k3f9" }, { rule: INVOICE, action: "INVOICE_k3f9" }, { rule: BOOK, action: "book_b2" }];
  const names = rules.map((r) => r.action);
  const holds = (change: (h: HeldTool[]) => void = () => {}, more = {}) => {
    const h = heldTools(names.map((action) => ({ action, each_call: "runs", limits: [{ ...ALL, wait_seconds: 60, with: names.filter((n) => n !== action), ...more }] })))!;
    change(h);
    return h;
  };
  const off = (change: (h: HeldTool[]) => void) => heldOff(rules, holds(change), []).map((o) => `${o.tool} ${o.what}`);

  it("is held on every tool it counts, naming the others, and on no other", () => {
    expect(off(() => {})).toEqual([]);
    expect(off((h) => { h[0]!.limits[0]!.with!.reverse(); h.reverse(); })).toEqual([]);
    // On one tool alone, the others would run past the total they agreed.
    expect(off((h) => { h[1]!.limits = []; })).toEqual(["invoice limit"]);
    // A total of its own for each tool is as many times the total they agreed.
    expect(off((h) => { for (const x of h) delete x.limits[0]!.with; })).toEqual(["deposit limit", "deposit extra_limit", "invoice limit", "invoice extra_limit", "book limit", "book extra_limit"]);
    expect(off((h) => { h[2]!.limits[0]!.with = ["deposit_k3f9"]; })).toEqual(["book limit", "book extra_limit"]);
    expect(off((h) => { h[2]!.limits[0]!.most = 82000; })).toEqual(["book limit", "book extra_limit"]);
    // One total for each, agreed, and one over them all, held.
    expect(heldOff(rules.map((r) => ({ ...r, rule: { ...r.rule, limits: [ALL] } })), holds(), []).map((o) => o.what)).toEqual(["limit", "extra_limit", "limit", "extra_limit", "limit", "extra_limit"]);
  });

  it("holds a rule for one tool on two connections to its figures on both, and a total over a time to one over the two", () => {
    const two = (limit: RuleLimit, held: HeldTool["limits"][]) => {
      const rule: CardRule = { ...DEPOSIT, limits: [limit] };
      return heldOff([{ rule, action: "deposit_a1" }, { rule, action: "deposit_b2" }], held.map((limits, i) => ({ action: ["deposit_a1", "deposit_b2"][i]!, each_call: "runs", limits })), []).map((o) => `${o.tool} ${o.what}`);
    };
    const { with: _with, ...TOTAL } = DEPOSIT.limits![0]!, EACH: RuleLimit = { ...TOTAL, window: "each" };
    expect(two(EACH, [[EACH], [EACH]])).toEqual([]);
    // Held on either one of the two alone, the other would take any figure.
    expect(two(EACH, [[], [EACH]])).toEqual(["deposit limit"]);
    expect(two(EACH, [[EACH], []])).toEqual(["deposit limit"]);
    // A count of its own on each lets through twice what they agreed.
    expect(two(TOTAL, [[TOTAL], [TOTAL]])).toEqual(["deposit limit", "deposit extra_limit", "deposit limit", "deposit extra_limit"]);
    expect(two(TOTAL, [[{ ...TOTAL, with: ["deposit_b2"] }], [{ ...TOTAL, with: ["deposit_a1"] }]])).toEqual([]);
  });

  it("was one person's or Coach's idea on each tool it counts, and keeps its place where KIFF has the figures in another order", () => {
    const mark = [{ tool: "deposit", limit: 0 }];
    expect(heldOff(rules, holds(() => {}, { suggested: true }), mark)).toEqual([]);
    expect(heldOff(rules, holds(), mark).map((o) => `${o.tool} ${o.what}`)).toEqual(["deposit mark", "invoice mark", "book mark"]);
    const own = { ...DEPOSIT, limits: [...DEPOSIT.limits!, ALL] }, kept = { ...DEPOSIT, limits: [ALL, { ...ALL, with: [...DEPOSIT.limits![0]!.with!].reverse() }] };
    expect(marksIn([kept], { rules: [own], marks: mark })).toEqual([{ tool: "deposit", limit: 1 }]);
  });

  it("isn't read off a Card in a form this doesn't know", () => {
    for (const other of [[], [""], [{ tool: "invoice" }], "invoice_k3f9"]) expect([other, heldTools([{ action: "deposit", each_call: "runs", limits: [{ ...ALL, with: other }] }])]).toEqual([other, undefined]);
  });
});
