import { describe, expect, it } from "vitest";
import { MONEY_UNBUILT, type ApprovalGrant } from "../src/cloud/approval.js";
import { GRAMMAR } from "../src/cloud/card-grammar.js";
import { cardsFromRules, cardsKeepRule, moneyCardsOf, moneyCardsOff, rulesAgreement, rulesMismatch, rulesUnnamedFigures, unreadFields, type AgreedRule, type MoneyCard } from "../src/cloud/rules.js";

// A phone test, 25 Nov: "every refund waits for you, a refund over €50 is refused, €200
// a day at most". Coach drafted the refund's Cards by hand eleven times, KIFF or tafs cloud refused each, and Coach went
// on to ask the owner to change their rules. The Cards are built from the agreed rules now (rules.ts, cardsFromRules).
const AGENT = "refund-requests-x7";
const stripe: ApprovalGrant = { id: "grt_Refunds0001", status: "connected", digest: "d", request: { agent: AGENT, tools: [
  { tool: "create_refund", name: "create_refund", title: "Refund a charge in EUR" },
  { tool: "list_charges", name: "list_charges", title: "List charges", read_only: true },
  { tool: "read_charge", name: "read_charge", title: "Read one charge", read_only: true },
] } };
const reads = [{ tool: "list_charges", over: "ask" as const }, { tool: "read_charge", over: "ask" as const }];
const EACH = { quantity: "sum(amount)", window: "call", limit: 5000, over: "refuse" as const };
const DAY = { quantity: "sum(amount)", window: "calendar_day", limit: 20000, over: "refuse" as const };
const EVERY_ONE = { quantity: "count", window: "calendar_day", limit: 0, over: "ask" as const };

/** The rules the owner agreed, as each notice carried them: seq 47 (rules1), 114 (rules3), 155 (rules4), 181 (rules5). */
const RULES: Record<string, AgreedRule[]> = {
  rules1: [{ tool: "create_refund", over: "ask", limits: [EVERY_ONE, EACH, DAY] }, ...reads],
  rules3: [{ tool: "create_refund", over: "ask", limits: [EACH, DAY] }, ...reads],
  rules4: [{ tool: "create_refund", over: "ask", limits: [EACH, EVERY_ONE] }, ...reads],
  rules5: [{ tool: "create_refund", over: "ask", limits: [EACH, DAY] }, ...reads],
};

const readsCard = { id: `${AGENT}-reads`, subject: AGENT, domain: "gateway", grants: [{ action: "list_charges" }, { action: "read_charge" }], aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day" }] };
const limitsCard = (day: Record<string, unknown> = { quantity: "sum(amount)", limit: 20000, window: "calendar_day" }) => ({ id: `${AGENT}-limits`, subject: AGENT, domain: "gateway",
  grants: [{ action: "create_refund", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [day], on_exceed: "refuse" });
const holdCard = (grant: Record<string, unknown>, aggregates: unknown[]) => ({ id: `${AGENT}-hold`, subject: AGENT, domain: "gateway", grants: [{ action: "create_refund", opens: [{ class: "money", within: true }], ...grant }], aggregates, on_exceed: "owner" });
const cap = (max: number) => ({ per_action_max: [{ quantity: "sum(amount)", max }] });
const kiffsCount = { quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" };

/** Coach's drafts as it submitted them (kiff_draft), by seq, with the rules agreed when it did, and what answered. */
const DRAFTS: Array<{ seq: number; rules: string; cards: unknown[]; answered: string }> = [
  { seq: 55, rules: "rules1", cards: [readsCard, limitsCard(), holdCard({}, [{ quantity: "count", limit: 0, window: "calendar_day" }])], answered: "KIFF 400: a call count alone lets each call move any amount" },
  { seq: 59, rules: "rules1", cards: [readsCard, limitsCard(), holdCard(cap(0), [kiffsCount])], answered: "KIFF 400: the per-action limit must be above zero" },
  { seq: 63, rules: "rules1", cards: [readsCard, limitsCard(), holdCard(cap(1), [kiffsCount])], answered: "rules_on_exceed (mixed), seq 71" },
  { seq: 74, rules: "rules1", cards: [readsCard, limitsCard(), holdCard({}, [{ quantity: "sum(amount)", limit: 1, window: "calendar_day" }])], answered: "day_total_twice, seq 82" },
  { seq: 85, rules: "rules1", cards: [readsCard, limitsCard(), holdCard(cap(1), [kiffsCount])], answered: "rules_on_exceed (mixed), seq 93" },
  { seq: 124, rules: "rules3", cards: [readsCard, limitsCard(), holdCard(cap(1), [kiffsCount])], answered: "rules_on_exceed, seq 132" },
  { seq: 163, rules: "rules4", cards: [readsCard, limitsCard(kiffsCount), holdCard({}, [{ quantity: "count", limit: 0, window: "calendar_day" }])], answered: "KIFF 400, seq 164" },
  { seq: 167, rules: "rules4", cards: [readsCard, limitsCard(kiffsCount), holdCard(cap(1), [kiffsCount])], answered: "count_on_amount, seq 175" },
  { seq: 189, rules: "rules5", cards: [readsCard, limitsCard(), holdCard(cap(1), [{ quantity: "sum(amount)", limit: 20000, window: "calendar_day" }])], answered: "day_total_twice, seq 197" },
  { seq: 200, rules: "rules5", cards: [readsCard, limitsCard(), holdCard(cap(1), [kiffsCount])], answered: "rules_on_exceed, seq 208" },
  { seq: 228, rules: "rules5", cards: [readsCard, limitsCard()], answered: "submitted; never approved" },
];

const REFUSED: MoneyCard = { id: `${AGENT}-create_refund-refused`, subject: AGENT, domain: "gateway",
  grants: [{ action: "create_refund", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }],
  aggregates: [{ quantity: "sum(amount)", limit: 20000, window: "calendar_day" }], on_exceed: "refuse" };
const HELD: MoneyCard = { id: `${AGENT}-create_refund-held`, subject: AGENT, domain: "gateway",
  grants: [{ action: "create_refund", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }],
  aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }], on_exceed: "owner" };

/**
 * What KIFF does with a call under these Cards (kiff/cloud, mandate/authorizer.go): every Card covering the action is
 * drawn on, conjunctively; past a refusing Card's limit the call is refused, and approving an exception never waives it
 * ("refuse takes precedence"); past only a held Card's, it waits for the owner. `used` is the day's sum and count so far.
 */
function kiffDecides(cards: unknown[], action: string, amount: number, used = { sum: 0, count: 0 }): "runs" | "held" | "refused" {
  let held = false;
  for (const raw of cards) {
    const c = raw as { grants: Array<{ action: string; per_action_max?: Array<{ quantity: string; max: number }> }>; aggregates: Array<{ quantity: string; limit: number; window: string }>; on_exceed?: string };
    const g = c.grants.find((x) => x.action === action);
    if (!g) continue;
    const past = (g.per_action_max ?? []).some((m) => m.quantity === "sum(amount)" && amount > m.max) ||
      c.aggregates.some((a) => a.window === "calendar_day" && (a.quantity === "count" ? used.count + 1 > a.limit : used.sum + amount > a.limit));
    if (!past) continue;
    if (c.on_exceed !== "owner") return "refused";
    held = true;
  }
  return held ? "held" : "runs";
}

describe("a money tool's Cards are built from the rules the owner agreed (cardsFromRules)", () => {
  it("every refund held, over €50 refused, €200 a day: a refused Card and a held one carrying the same €50 cap", () => {
    expect(cardsFromRules([stripe], RULES.rules1, AGENT)).toEqual([{ tool: "Refund a charge in EUR", action: "create_refund", cards: [REFUSED, HELD] }]);
  });

  it("opens every money Card within its limits, the one shape KIFF runs a money call under", () => {
    const opens = (cardsFromRules([stripe], RULES.rules1, AGENT)[0] as { cards: MoneyCard[] }).cards.map((c) => c.grants[0].opens);
    expect(opens).toEqual([[{ class: "money", within: true }], [{ class: "money", within: true }]]);
  });

  it("the built Cards pass every check tafs cloud makes of a draft", () => {
    const cards = [readsCard, REFUSED, HELD];
    expect(moneyCardsOff([stripe], cards, RULES.rules1, AGENT)).toBeUndefined();
    expect(rulesMismatch([stripe], cards, RULES.rules1)).toBeUndefined();
    expect(rulesUnnamedFigures([stripe], cards, RULES.rules1)).toEqual([]);
  });

  // KIFF's Cards are conjunctive: a refund the held Card would hold but over €50 is refused, never held for the owner.
  it("conjunctive: within the held Card but over €50 is refused; under €50 waits for the owner; past €200 a day is refused", () => {
    const cards = [readsCard, REFUSED, HELD];
    expect(kiffDecides(cards, "create_refund", 6000)).toBe("refused");
    expect(kiffDecides(cards, "create_refund", 5001)).toBe("refused");
    expect(kiffDecides(cards, "create_refund", 5000)).toBe("held");
    expect(kiffDecides(cards, "create_refund", 100)).toBe("held");
    expect(kiffDecides(cards, "create_refund", 2000, { sum: 19000, count: 4 })).toBe("refused");
    expect(kiffDecides(cards, "list_charges", 0)).toBe("runs");
  });

  for (const d of DRAFTS) {
    it(`seq ${d.seq} (${d.answered}): answered with the Cards the rules give, never a piece at a time`, () => {
      const built = cardsFromRules([stripe], RULES[d.rules]!, AGENT)[0]!;
      const off = moneyCardsOff([stripe], d.cards, RULES[d.rules]!, AGENT);
      if (d.rules === "rules3" || d.rules === "rules5") {
        // rules3 and rules5 say the refund asks (`over: "ask"`) with no figure that asks: the refused Card alone, since KIFF
        // asks before every refund under it all the same (seq 228 drafted that, and it passes).
        expect("cards" in built && built.cards.every((c) => c.on_exceed === "refuse")).toBe(true);
        if (off) expect(off).toEqual(built);
      } else expect(off).toEqual(built);
      // And Coach drafting what it hears passes.
      if ("cards" in built) expect(moneyCardsOff([stripe], [readsCard, ...built.cards], RULES[d.rules]!, AGENT)).toBeUndefined();
    });
  }

  // The owner's rule: money runs alone only inside a total the person signed, and with none every call asks. So no
  // total is an answer, where the person agreed that every call asks: the stop refuses past its cap with no total, and the
  // held Card asks below it, the cap copied so it limits an amount (KIFF needs every money Card to). KIFF takes the stop's
  // Card with no total once kiff/cloud's mandate.Validate accepts a Card whose every grant holds a per-call limit.
  it("seq 155's rules (over €50 refused, every refund held, no day's total): the stop with no total, and every call below it asks", () => {
    const got = cardsFromRules([stripe], RULES.rules4!, AGENT)[0]!;
    expect(got).toEqual({ tool: "Refund a charge in EUR", action: "create_refund", cards: [
      { id: `${AGENT}-create_refund-refused`, subject: AGENT, domain: "gateway", grants: [{ action: "create_refund", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [], on_exceed: "refuse" },
      { id: `${AGENT}-create_refund-held`, subject: AGENT, domain: "gateway", grants: [{ action: "create_refund", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }], aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }], on_exceed: "owner" },
    ] });
    // With a day's total of theirs that asks past it, the held Card carries that total, and the stop still has none.
    const withTotal = cardsFromRules([stripe], [{ tool: "create_refund", over: "refuse", limits: [EACH, { ...DAY, over: "ask" }] }, ...reads], AGENT)[0] as { cards?: Array<{ on_exceed: string; aggregates: unknown[] }> };
    expect(withTotal.cards?.map((c) => [c.on_exceed, c.aggregates])).toEqual([["refuse", []], ["owner", [{ quantity: DAY.quantity, limit: DAY.limit, window: DAY.window }]]]);
    // A limit for each item that asks isn't "ask me each time": never above €50 and a second refund on a charge asking says
    // nothing of what a day can move. It builds nothing, and Coach asks.
    const once = { quantity: "count", window: "lifetime", limit: 1, per: "charge", over: "ask" as const };
    expect(cardsFromRules([stripe], [{ tool: "create_refund", over: "refuse", limits: [EACH, once] }, ...reads], AGENT)).toEqual([{ tool: "Refund a charge in EUR", action: "create_refund", unbuilt: "refused_total" }]);
    // "Ask me each time" beside a refused total for each customer, and no cap on a call: nothing stops a call by its amount,
    // so the refused Card would hold no limit KIFF takes. It builds nothing, in the rules' own words.
    const eachTime = { quantity: "count", window: "calendar_day", limit: 0, over: "ask" as const };
    expect(cardsFromRules([stripe], [{ tool: "create_refund", over: "refuse", limits: [{ ...DAY, per: "customer" }, eachTime] }, ...reads], AGENT)).toEqual([{ tool: "Refund a charge in EUR", action: "create_refund", unbuilt: "refused_total" }]);
    // The same stop with nothing that asks below it says neither a total nor "ask me each time": no Card, and Coach asks.
    expect(cardsFromRules([stripe], [{ tool: "create_refund", over: "refuse", limits: [EACH] }, ...reads], AGENT)).toEqual([{ tool: "Refund a charge in EUR", action: "create_refund", unbuilt: "refused_total" }]);
  });

  // KIFF adds no count for each item, so a money Card that carries one marked as KIFF's holds a term nobody agreed: refused.
  it("a drafted money Card with a count marked \"data\" beside the agreed terms isn't the Cards the rules give", () => {
    const built = (cardsFromRules([stripe], RULES.rules1!, AGENT)[0] as { cards: MoneyCard[] }).cards;
    expect(moneyCardsOff([stripe], built, RULES.rules1!, AGENT)).toBeUndefined();
    const once = { quantity: "count", limit: 1, window: "lifetime", per: "charge", origin: "data" };
    for (const i of built.keys()) {
      const drafted = built.map((c, j) => (j === i ? { ...c, aggregates: [...c.aggregates, once] } : c));
      expect(moneyCardsOff([stripe], drafted, RULES.rules1!, AGENT), built[i]!.on_exceed).toBeDefined();
    }
  });

  it("ask past €5 a refund, refuse past €50 a day: the held Card has its own cap and no total (KIFF adds its count), the refused one the day's total", () => {
    const split: AgreedRule[] = [{ tool: "create_refund", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 500, over: "ask" }, { quantity: "sum(amount)", window: "calendar_day", limit: 5000 }] }, ...reads];
    const got = cardsFromRules([stripe], split, AGENT)[0]!;
    expect(got).toEqual({ tool: "Refund a charge in EUR", action: "create_refund", cards: [
      { id: `${AGENT}-create_refund-refused`, subject: AGENT, domain: "gateway", grants: [{ action: "create_refund", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 5000, window: "calendar_day" }], on_exceed: "refuse" },
      { id: `${AGENT}-create_refund-held`, subject: AGENT, domain: "gateway", grants: [{ action: "create_refund", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 500 }] }], aggregates: [], on_exceed: "owner" },
    ] });
    const cards = [readsCard, ...("cards" in got ? got.cards : [])];
    expect(rulesMismatch([stripe], cards, split)).toBeUndefined();
    expect(rulesUnnamedFigures([stripe], cards, split)).toEqual([]);
    expect(kiffDecides(cards, "create_refund", 400)).toBe("runs");
    expect(kiffDecides(cards, "create_refund", 600)).toBe("held");
    expect(kiffDecides(cards, "create_refund", 400, { sum: 4800, count: 9 })).toBe("refused");
  });

  it("refuse past €50 a refund and €200 a day, nothing held: one refused Card, and KIFF refuses every refund", () => {
    const refuse: AgreedRule[] = [{ tool: "create_refund", over: "refuse", limits: [{ ...EACH, over: undefined }, { ...DAY, over: undefined }] }];
    // No held Card takes the ask, so KIFF refuses every refund: the draft stops at ask_refused_rules (approval.test.ts).
    expect(cardsFromRules([stripe], refuse, AGENT)).toEqual([{ tool: "Refund a charge in EUR", action: "create_refund", cards: [REFUSED] }]);
    // A figure that asks beside them puts a held Card over the call.
    const held: AgreedRule[] = [{ tool: "create_refund", over: "refuse", limits: [{ ...EACH, over: "ask" }, { ...DAY, over: undefined }] }];
    const built = cardsFromRules([stripe], held, AGENT)[0]!;
    const cards = "cards" in built ? built.cards : [];
    expect(cards).toHaveLength(2);
    // By the figures: past €50 asks, past €200 a day is refused (and KIFF asks before every call the held Card covers).
    expect(kiffDecides(cards, "create_refund", 5001)).toBe("held");
    expect(kiffDecides(cards, "create_refund", 2000, { sum: 19000, count: 4 })).toBe("refused");
  });

  it("rules that give no Cards KIFF signs say what they lack", () => {
    const of = (limits: AgreedRule["limits"], over: "ask" | "refuse" = "ask") => cardsFromRules([stripe], [{ tool: "create_refund", over, limits }], AGENT)[0];
    // Every refund held and €200 a day refused, no cap on each: the held Card would limit no amount.
    expect(of([EVERY_ONE, DAY])).toMatchObject({ unbuilt: "held_bound" });
    // Ask past €5 a refund, nothing else: no total for the held Card, and no refused day's total for KIFF's count.
    expect(of([{ quantity: "sum(amount)", window: "call", limit: 500, over: "ask" }])).toMatchObject({ unbuilt: "held_total" });
    // The same figure saying nothing of its own over, under a rule that asks, takes the rule's ask: as above, no total.
    expect(of([{ quantity: "sum(amount)", window: "call", limit: 500 }])).toMatchObject({ unbuilt: "held_total" });
    // A count of a money tool's calls that asks past it, with no cap on each amount: the held Card would limit no amount.
    expect(of([{ quantity: "count", window: "calendar_day", limit: 3 }, DAY])).toMatchObject({ unbuilt: "held_bound" });
    // KIFF's count goes on the held Card only beside a refused total over all items: one with a figure, not one per item.
    const ASK_EACH = { quantity: "sum(amount)", window: "call", limit: 500, over: "ask" as const };
    expect(of([ASK_EACH, { ...DAY, per: "customer" }], "refuse")).toMatchObject({ unbuilt: "refused_total" });
    expect(of([ASK_EACH, { ...DAY, limit: 0 }], "refuse")).toMatchObject({ unbuilt: "held_total" });
    expect(of([ASK_EACH, DAY], "refuse")).not.toHaveProperty("unbuilt");
  });

  // The owner's Refunds example: "€50 each, 5 a day". KIFF bounds a money call by a cap on its amount and an owner's total
  // over a window that counts it, a count or a sum (kiff/cloud BoundedMoney), so a count of refunds a day is that total.
  it("builds a count of a money tool's calls as its day's total, beside the cap on each: €50 each, 5 a day", () => {
    const five = { quantity: "count", window: "calendar_day", limit: 5, over: "refuse" as const };
    const built = cardsFromRules([stripe], [{ tool: "create_refund", over: "refuse", limits: [EACH, five] }], AGENT)[0] as { cards: MoneyCard[] };
    expect(built.cards).toEqual([{
      id: `${AGENT}-create_refund-refused`, subject: AGENT, domain: "gateway",
      grants: [{ action: "create_refund", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }],
      aggregates: [{ quantity: "count", limit: 5, window: "calendar_day" }], on_exceed: "refuse",
    }]);
    // The first five within €50 run; a sixth is refused, and so is one over €50.
    expect(kiffDecides(built.cards, "create_refund", 5000, { sum: 0, count: 4 })).toBe("runs");
    expect(kiffDecides(built.cards, "create_refund", 100, { sum: 0, count: 5 })).toBe("refused");
    expect(kiffDecides(built.cards, "create_refund", 5001)).toBe("refused");
    // Asked past instead: the held Card holds the cap and the count, and the sixth waits for the owner.
    const asked = cardsFromRules([stripe], [{ tool: "create_refund", over: "ask", limits: [{ ...EACH, over: "ask" }, { ...five, over: "ask" }] }], AGENT)[0] as { cards: MoneyCard[] };
    expect(asked.cards.map((c) => [c.on_exceed, c.aggregates])).toEqual([["owner", [{ quantity: "count", limit: 5, window: "calendar_day" }]]]);
    expect(kiffDecides(asked.cards, "create_refund", 100, { sum: 0, count: 5 })).toBe("held");
    // Approve takes the count only as the owner agreed it: the tool, the window and the figure. Another figure or window
    // on the same tool is still a count nobody agreed.
    const agreed = [{ tool: "create_refund", over: "refuse" as const, limits: [EACH, five] }];
    const withCount = (aggregates: unknown[]) => built.cards.map((c) => ({ ...c, aggregates }));
    expect(rulesUnnamedFigures([stripe], built.cards, agreed)).toEqual([]);
    expect(rulesMismatch([stripe], withCount([{ quantity: "count", limit: 50, window: "calendar_day" }]), agreed)).toMatchObject({ kind: "figure", agreed: 5, drafted: 50 });
    expect(rulesUnnamedFigures([stripe], withCount([{ quantity: "count", limit: 5, window: "rolling_1h" }]), agreed)).toMatchObject([{ limit: 5, window: "rolling_1h" }]);
    expect(rulesUnnamedFigures([stripe], built.cards, [{ tool: "create_refund", over: "refuse", limits: [EACH] }])).toMatchObject([{ limit: 5, window: "calendar_day" }]);
    // "5 a day" alone, refused, with no most for each refund: no Card KIFF would take (it limits no amount), so the rules
    // say what's missing and Coach asks the owner, never a Card error at KIFF's draft.
    expect(moneyCardsOf({ tool: "create_refund", over: "refuse", limits: [five] }, "create_refund", AGENT)).toBe("refused_bound");
    // As the rules reach it: asking past €50 each, refused past 5 a day. The refused Card would hold the count alone.
    expect(cardsFromRules([stripe], [{ tool: "create_refund", over: "refuse", limits: [{ ...EACH, over: "ask" }, five] }], AGENT)).toMatchObject([{ action: "create_refund", unbuilt: "refused_bound" }]);
    expect(MONEY_UNBUILT.refused_bound).toContain("a most for each call");
  });

  it("reads, and writes whose rules have no amount, are the other checks' alone", () => {
    expect(cardsFromRules([stripe], [{ tool: "create_refund", over: "ask", limits: [EVERY_ONE] }, ...reads], AGENT)).toEqual([]);
    expect(cardsFromRules([stripe], reads, AGENT)).toEqual([]);
  });
});

// The rebuild's second try, 25 Nov: Coach agreed "every refund waits for you" as a count of 0 for each call. Read as 0 a
// day (rules.ts, limitsOf), it builds the same two Cards KIFF signs, never a per-call count KIFF refuses.
describe("every refund held, written as 0 for each call", () => {
  it("builds the refused Card and the held one, as 0 a day", () => {
    const shown = { type: "notice", id: "rules-1", text: "Every refund waits for your approval first. Over 50 EUR refused, 200 EUR a day.", rules: [
      { tool: "create_refund", over: "ask", limits: [{ quantity: "count", window: "call", limit: 0, over: "ask" }, { ...EACH }, { ...DAY }] }, ...reads] };
    const agreement = rulesAgreement([{ kind: "component", run: "r1", body: shown },
      { kind: "component", run: "r1", body: { type: "confirm", id: "agree-1", agrees: "rules-1", options: [{ value: "agree" }] } },
      { kind: "answered", run: "r1", body: { id: "agree-1", type: "confirm", answer: "agree" } }]);
    expect(agreement.state).toBe("agreed");
    const rules = agreement.state === "agreed" ? agreement.rules : [];
    expect(cardsFromRules([stripe], rules, AGENT)).toEqual([{ tool: "Refund a charge in EUR", action: "create_refund", cards: [REFUSED, HELD] }]);
    expect(JSON.stringify(cardsFromRules([stripe], rules, AGENT))).not.toContain('"quantity":"count","max"');
  });
});

describe("a draft's money Cards are the built ones, compared on what limits them (moneyCardsOff)", () => {
  const ok = (cards: unknown[]) => expect(moneyCardsOff([stripe], [readsCard, ...cards], RULES.rules1, AGENT)).toBeUndefined();
  const off = (cards: unknown[]) => expect(moneyCardsOff([stripe], [readsCard, ...cards], RULES.rules1, AGENT)).toMatchObject({ action: "create_refund", cards: [REFUSED, HELD] });

  it("ids, order and a title aside, and a measure only as KIFF's default for its quantity", () => {
    ok([{ ...HELD, id: "h" }, { ...REFUSED, id: "r" }]);
    ok([{ ...REFUSED, title: "Refunds", aggregates: [{ ...REFUSED.aggregates[0], measure: "effects" }] },
      { ...HELD, aggregates: [{ ...HELD.aggregates[0], measure: "attempts" }] }]);
  });

  // A field the comparison doesn't read could widen a Card: compared on an allowlist, failing closed.
  it("any field it doesn't name, another subject or domain, or another measure is refused", () => {
    off([{ ...REFUSED, aggregates: [{ ...REFUSED.aggregates[0], extra_room: [{ amount: 10000 }] }] }, HELD]);
    off([{ ...REFUSED, aggregates: [{ ...REFUSED.aggregates[0], measure: "attempts" }] }, HELD]);
    off([REFUSED, { ...HELD, aggregates: [{ ...HELD.aggregates[0], measure: "effects" }] }]);
    off([{ ...REFUSED, subject: "another-agent" }, HELD]);
    off([{ ...REFUSED, subjects: [AGENT, "another-agent"] }, HELD]);
    const { domain: _, ...noDomain } = REFUSED;
    off([noDomain, HELD]);
    off([{ ...REFUSED, domain: "stripe" }, HELD]);
    off([REFUSED, { ...HELD, environment: "test" }]);
    off([REFUSED, { ...HELD, hold_expiry: "720h" }]);
    off([REFUSED, { ...HELD, grants: [{ ...HELD.grants[0], resources: { parameter: "charge", values: ["ch_1"] } }] }]);
    off([REFUSED, { ...HELD, grants: [{ ...HELD.grants[0], per_action_max: [{ quantity: "sum(amount)", max: 5000, per: "charge" }] }] }]);
    off([REFUSED, { ...HELD, on_exceed: "keep" }]);
  });

  // KIFF answers a money call by its Cards' bounds only where each covering money opening says `within` (kiff/cloud
  // BoundedMoney), the rules the owner agreed before signing: a draft without it would ask on every call
  // under figures the rules say run on their own, so it isn't the Cards the rules give.
  it("each money opening says within, and a draft without it, or with another value, isn't the built Cards", () => {
    for (const c of [REFUSED, HELD]) expect(c.grants[0].opens).toEqual([{ class: "money", within: true }]);
    const opens = (o: unknown[]) => ({ ...HELD, grants: [{ ...HELD.grants[0], opens: o }] });
    off([REFUSED, opens([{ class: "money" }])]);
    off([REFUSED, opens([{ class: "money", within: false }])]);
    off([REFUSED, opens([{ class: "money", within: "yes" }])]);
    off([{ ...REFUSED, grants: [{ ...REFUSED.grants[0], opens: [{ class: "money" }] }] }, HELD]);
    ok([REFUSED, opens([{ within: true, class: "money" }])]);
  });

  it("on_exceed unsaid is owner, as KIFF reads a new Card's", () => {
    const { on_exceed: _, ...unsaid } = HELD;
    ok([REFUSED, unsaid]);
    off([REFUSED, { ...HELD, on_exceed: "Owner" }]);
  });

  it("any other figure, a stricter one too, is another Card: the person signs what they agreed", () => {
    off([REFUSED, { ...HELD, grants: [{ action: "create_refund", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 4000 }] }] }]);
    off([{ ...REFUSED, aggregates: [{ quantity: "sum(amount)", limit: 10000, window: "calendar_day" }] }, HELD]);
    off([REFUSED, { ...HELD, aggregates: [...HELD.aggregates, { quantity: "sum(amount)", limit: 1, window: "rolling_1h" }] }]);
  });

  it("a Card missing, one more, or one over the refund and another tool, isn't the built ones", () => {
    off([REFUSED]);
    off([REFUSED, HELD, HELD]);
    off([REFUSED, { ...HELD, grants: [...HELD.grants, { action: "list_charges" }] }]);
  });

  // Card counts 1c: KIFF's count on a held Card is KIFF's to add (2.4 (b)), so the built Card has none, and a draft KIFF
  // already gave it, exactly as KIFF marks it, is the same Card. Drafted with no origin, or as the owner's, KIFF stores it
  // as theirs, and the Card's lines show 10,000 refunds a day as a limit they set.
  it("KIFF's count on a held Card is KIFF's (origin guard): built with none, and with no origin, the owner's, or any other, it isn't the built one", () => {
    const split: AgreedRule[] = [{ tool: "create_refund", over: "refuse", limits: [{ quantity: "sum(amount)", window: "call", limit: 500, over: "ask" }, { quantity: "sum(amount)", window: "calendar_day", limit: 5000 }] }, ...reads];
    const built = cardsFromRules([stripe], split, AGENT)[0]!;
    const [refused, held] = "cards" in built ? built.cards : [];
    expect(held!.aggregates).toEqual([]);
    expect(moneyCardsOff([stripe], [readsCard, refused, held], split, AGENT)).toBeUndefined();
    const drafted = (origin?: unknown) => moneyCardsOff([stripe], [readsCard, refused, { ...held, aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", ...(origin === undefined ? {} : { origin }) }] }], split, AGENT);
    expect(drafted("guard")).toBeUndefined();
    for (const origin of [undefined, "owner", "Guard", " guard", "kiff"]) expect(drafted(origin), String(origin)).toMatchObject({ action: "create_refund", cards: [refused, held] });
    // A guard mark on a count of another shape isn't KIFF's own count: it still keys, so it isn't the built Card.
    for (const other of [{ limit: 500 }, { window: "rolling_24h" }, { quantity: "sum(amount)" }, { per: "customer" }]) {
      const aggregates = [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard", ...other }];
      expect(moneyCardsOff([stripe], [readsCard, refused, { ...held, aggregates }], split, AGENT), JSON.stringify(other)).toMatchObject({ action: "create_refund" });
    }
    // The owner's own figure stays theirs: a guard mark on it isn't the Card the rules give either.
    expect(moneyCardsOff([stripe], [readsCard, { ...refused, aggregates: [{ ...refused!.aggregates[0], origin: "guard" }] }, held], split, AGENT)).toMatchObject({ action: "create_refund" });
    expect(moneyCardsOff([stripe], [readsCard, { ...refused, aggregates: [{ ...refused!.aggregates[0], origin: "owner" }] }, held], split, AGENT)).toBeUndefined();
  });

  // A total KIFF marks as its safety ceiling is never the owner's count beside an amount, on whichever Card it sits.
  it("a count KIFF marks as its ceiling is never a figure of the draft's; the same count unmarked is", () => {
    const day = { quantity: "sum(amount)", limit: 5000, window: "calendar_day" };
    const rules: AgreedRule[] = [{ tool: "create_refund", over: "refuse", limits: [EACH, { ...DAY, limit: 5000 }] }];
    const extra = (count: Record<string, unknown>) => rulesUnnamedFigures([stripe], [readsCard, { ...limitsCard(day), aggregates: [day, count] }], rules);
    expect(extra(kiffsCount)).toEqual([]);
    const { origin: _, ...plain } = kiffsCount;
    expect(extra(plain)).toMatchObject([{ limit: 10000, window: "calendar_day" }]);
    // The mark reads only on KIFF's own shape: an owner's 5 a day, or 10,000 an hour, marked as the guard is still a count.
    expect(extra({ ...kiffsCount, limit: 5 })).toMatchObject([{ limit: 5, window: "calendar_day" }]);
    expect(extra({ ...kiffsCount, window: "rolling_1h" })).toMatchObject([{ limit: 10000, window: "rolling_1h" }]);
  });
});

describe("a held Card may carry the refused Card's cap on each call (rulesMismatch)", () => {
  it("the same figure, on a held Card beside a refusing one that carries it: allowed", () => {
    expect(rulesMismatch([stripe], [readsCard, REFUSED, HELD], RULES.rules1)).toBeUndefined();
  });

  it("with no refusing Card carrying it, or at another figure, it is still the refused figure on a held Card", () => {
    const refusedNoCap = { ...REFUSED, grants: [{ action: "create_refund", opens: [{ class: "money", within: true }] }] };
    expect(rulesMismatch([stripe], [readsCard, refusedNoCap, HELD], RULES.rules1)?.kind).toBe("mixed");
    const lower = { ...HELD, grants: [{ action: "create_refund", opens: [{ class: "money", within: true }], per_action_max: [{ quantity: "sum(amount)", max: 4000 }] }] };
    expect(rulesMismatch([stripe], [readsCard, REFUSED, lower], RULES.rules1)?.kind).toBe("mixed");
  });
});

// The apple@ rebuild, 25 Nov 22:43: "Every refund asks you first. A refund over 50 EUR is refused. Refunds past 200 EUR in a
// day are refused", agreed as `over: "ask"` beside the two refused figures and nothing that asks. tafs cloud refused the
// refused Card alone then, as if every refund under €50 would run unasked; KIFF asks before every money call whatever the
// Card holds (Eval 49994267521, 17 Dec), so the refused Card alone is what the owner agreed.
describe("a rule that asks with only refused figures is its refused Card alone", () => {
  const agreed: AgreedRule[] = [{ tool: "create_refund", over: "ask", limits: [EACH, DAY] }, ...reads];

  it("builds the refused Card alone", () => {
    expect(cardsFromRules([stripe], agreed, AGENT)).toEqual([{ tool: "Refund a charge in EUR", action: "create_refund", cards: [REFUSED] }]);
  });

  it("passes the refused Card alone, and answers Coach's €0.01 held cap beside it with the Card to draft", () => {
    expect(moneyCardsOff([stripe], [readsCard, limitsCard()], agreed, AGENT)).toBeUndefined();
    expect(moneyCardsOff([stripe], [readsCard, limitsCard(), holdCard(cap(1), [kiffsCount])], agreed, AGENT)).toEqual({ tool: "Refund a charge in EUR", action: "create_refund", cards: [REFUSED] });
  });

  it("with \"every refund asks\" as a count of 0 a day, gives the held Card beside the refused one, and nothing under €50 runs", () => {
    const named: AgreedRule[] = [{ tool: "create_refund", over: "ask", limits: [EVERY_ONE, EACH, DAY] }, ...reads];
    const built = cardsFromRules([stripe], named, AGENT)[0]!;
    expect(built).toEqual({ tool: "Refund a charge in EUR", action: "create_refund", cards: [REFUSED, HELD] });
    const cards = "cards" in built ? built.cards : [];
    for (const amount of [1, 100, 4999]) expect(kiffDecides(cards, "create_refund", amount)).toBe("held");
    expect(kiffDecides(cards, "create_refund", 5001)).toBe("refused");
  });

  it("with nothing asking (over: refuse), the refused Card alone is what was agreed", () => {
    const refused: AgreedRule[] = [{ tool: "create_refund", over: "refuse", limits: [EACH, DAY] }, ...reads];
    expect(cardsFromRules([stripe], refused, AGENT)).toEqual([{ tool: "Refund a charge in EUR", action: "create_refund", cards: [REFUSED] }]);
  });
});

// tafs cloud reads a draft's Cards as KIFF shows them (GET /v1/me/agent-drafts/{id}), and KIFF writes words on each for the
// owner to read: its lines, each grant's tool title, and on each total and cap what it counts and its amount's unit. Read
// as terms, they made every money draft differ from the built Cards, the ones the refusal prescribes included, so Coach
// drafted exactly what it was told and was refused again, every time.
describe("a draft's money Cards as KIFF shows them are compared on their terms alone", () => {
  // "A refund over 5 EUR comes to me first; 50 EUR a day at most", agreed as each call's figure that asks and a day's that's refused.
  const agreed: AgreedRule[] = [{ tool: "create_refund", over: "ask", limits: [
    { quantity: "sum(amount)", window: "call", limit: 500, over: "ask" },
    { quantity: "sum(amount)", window: "calendar_day", limit: 5000, over: "refuse" },
  ] }, ...reads];
  const line = (l: Record<string, unknown>) => ({ ...l, quantity_of: { kind: "sum", parameter: "amount" }, ...(l.quantity === "count" ? {} : { unit: "EUR", scale: 2 }) });
  /** A Card as KIFF's draft read shows it: its terms as drafted, with the words KIFF writes on it. */
  const shown = (c: MoneyCard | Record<string, unknown>) => {
    const card = c as { grants: Array<Record<string, unknown>>; aggregates: Array<Record<string, unknown>>; on_exceed?: string };
    return { ...card, on_exceed: card.on_exceed ?? "owner", lines: ["Refund a charge", "Up to 50.00 EUR a day"],
      grants: card.grants.map((g) => ({ ...g, title: "Refund a charge in EUR", ...(Array.isArray(g.per_action_max) ? { per_action_max: (g.per_action_max as Array<Record<string, unknown>>).map(line) } : {}) })),
      aggregates: card.aggregates.map(line) };
  };
  const built = () => {
    const m = cardsFromRules([stripe], agreed, AGENT)[0]!;
    if (!("cards" in m)) throw new Error(`no Cards built: ${JSON.stringify(m)}`);
    return m.cards;
  };

  it("the Cards a refusal prescribes, drafted and read back from KIFF, pass", () => {
    const prescribed = built();
    expect(prescribed.map((c) => c.on_exceed).sort()).toEqual(["owner", "refuse"]);
    expect(moneyCardsOff([stripe], [shown(readsCard), ...prescribed.map(shown)], agreed, AGENT)).toBeUndefined();
    // Through the JSON a draft is sent and read as, ids KIFF keeps and order aside.
    const roundTrip = JSON.parse(JSON.stringify([...prescribed].reverse().map(shown))) as unknown[];
    expect(moneyCardsOff([stripe], roundTrip, agreed, AGENT)).toBeUndefined();
  });

  it("the Cards a refusal prescribes pass as KIFF shows them today, with each grant's class, floor, kind mark and app", () => {
    const kiffMarks = (c: MoneyCard) => {
      const card = shown(c) as Record<string, unknown> & { grants: Array<Record<string, unknown>> };
      return { ...card, grants: card.grants.map((g) => ({ ...g, tool_class: "money", kind_floor: "money", kind_choices: ["money"], kind_known: true, app: "stripe", kind_unknown: true })) };
    };
    expect(moneyCardsOff([stripe], [shown(readsCard), ...built().map(kiffMarks)], agreed, AGENT)).toBeUndefined();
    // A Card that lowers a kind carries KIFF's kinds_said beside its lines: set aside on the Card, where KIFF writes it.
    const said = (c: MoneyCard) => ({ ...kiffMarks(c), kinds_said: "create_refund: read" });
    expect(moneyCardsOff([stripe], [shown(readsCard), ...built().map(said)], agreed, AGENT)).toBeUndefined();
    // On a grant, where KIFF never writes it, it's a term like any other, and refused.
    const onGrant = built().map(kiffMarks).map((c) => ({ ...c, grants: c.grants.map((g) => ({ ...g, kinds_said: "create_refund: read" })) }));
    expect(moneyCardsOff([stripe], [shown(readsCard), ...onGrant], agreed, AGENT)).toMatchObject({ action: "create_refund" });
    // Only the marks are set aside: a term beside them, an opening other than money's alone, or a kind on the money grant,
    // still differs.
    for (const term of [{ opens: [{ class: "delete" }] }, { opens: [{ class: "money" }, { class: "irreversible" }] }, { opens: [] }, { kind: "irreversible" }]) {
      const cards = built().map(kiffMarks).map((c) => ({ ...c, grants: c.grants.map((g) => ({ ...g, ...term })) }));
      expect(moneyCardsOff([stripe], [shown(readsCard), ...cards], agreed, AGENT), JSON.stringify(term)).toMatchObject({ action: "create_refund" });
    }
  });

  // Since kiff/cloud#656 and #664, KIFF's draft read also writes what it does with each grant's calls, for the apps' "may
  // do" row (gate, gate_why, gate_else, gate_when, gate_from, gate_limit). Read as terms, they refused every money draft as money_cards,
  // the prescribed Cards included: the Eval's Setup chat over the refunds taf (agents run 49720116756) looped on it.
  it("the Cards a refusal prescribes pass as KIFF shows them with each grant's gate", () => {
    const gated = (c: MoneyCard) => {
      const card = shown(c) as Record<string, unknown> & { grants: Array<Record<string, unknown>> };
      return { ...card, grants: card.grants.map((g) => ({ ...g, tool_class: "money", kind_floor: "money", kind_known: true, app: "stripe",
        gate: "limits", gate_why: "over_limit", gate_else: "owner", gate_when: "when it asks", gate_from: "person_read", gate_limit: "guard", gate_within: [0] })) };
    };
    expect(moneyCardsOff([stripe], [shown(readsCard), ...built().map(gated)], agreed, AGENT)).toBeUndefined();
    // Each alone, too: a gate field KIFF writes is never a term.
    for (const f of ["gate", "gate_why", "gate_else", "gate_when", "gate_from", "gate_limit", "gate_within", "kind_choices"]) {
      const one = built().map(shown).map((c) => ({ ...c, grants: (c as { grants: Array<Record<string, unknown>> }).grants.map((g) => ({ ...g, [f]: "x" })) }));
      expect(moneyCardsOff([stripe], [shown(readsCard), ...one], agreed, AGENT), f).toBeUndefined();
    }
    // Only where KIFF writes them: on the Card itself, a gate is a term like any other, and refused.
    expect(moneyCardsOff([stripe], [shown(readsCard), ...built().map((c) => ({ ...gated(c), gate: "limits" }))], agreed, AGENT)).toMatchObject({ action: "create_refund" });
  });

  // What KIFF shows beside a tool that nobody reviewed: whether its person may say something of it, and whether what they
  // said still holds. Read as terms, each would refuse every payment's Card.
  it("a payment's Card still equals its draft where KIFF shows what may be said of a tool", () => {
    const said = (more: Record<string, unknown>) => built().map(shown).map((c) => ({ ...c, grants: (c as { grants: Array<Record<string, unknown>> }).grants.map((g) => ({ ...g, ...more })) }));
    const all = { may_say_alone: true, said_stands: false };
    for (const [f, v] of [...Object.entries(all), ["all", undefined] as const]) {
      const cards = said(v === undefined ? all : { [f]: v });
      expect(moneyCardsOff([stripe], [shown(readsCard), ...cards], agreed, AGENT), f).toBeUndefined();
      expect(unreadFields(cards), f).toEqual([]);
    }
    // On the Card itself KIFF writes none of them, so there each is a term, and refused.
    for (const f of Object.keys(all)) expect(moneyCardsOff([stripe], [shown(readsCard), ...built().map(shown).map((c) => ({ ...c, [f]: true }))], agreed, AGENT), f).toMatchObject({ action: "create_refund" });
  });

  // What the person did say is signed, and lets the tool's calls run. So it's compared, alone or beside its kind, and a
  // payment's Card that differs from its draft on it alone is refused.
  it("a payment's Card that differs on what its person said of a tool is refused", () => {
    for (const more of [{ said_of: "create_refund_k3f9" }, { kind: "write" }, { kind: "write", said_of: "create_refund_k3f9" }, { said_of: "create_refund_k3f9", may_say_alone: true, said_stands: true }]) {
      const cards = built().map(shown).map((c) => ({ ...c, grants: (c as { grants: Array<Record<string, unknown>> }).grants.map((g) => ({ ...g, ...more })) }));
      expect(moneyCardsOff([stripe], [shown(readsCard), ...cards], agreed, AGENT), JSON.stringify(more)).toMatchObject({ action: "create_refund" });
      expect(unreadFields(cards), JSON.stringify(more)).toEqual(["kind", "said_of"].filter((f) => f in more));
    }
  });

  // Since kiff/cloud#935 KIFF writes how long a question waits on each new Card that asks. Read as a field of its own kind, it
  // refused every draft that moves money and asks, the prescribed Cards included.
  it("the Cards a refusal prescribes pass with the wait KIFF writes on the ones that ask", () => {
    const waits = (c: MoneyCard) => { const card = shown(c); return card.on_exceed === "owner" ? { ...card, hold_expiry: "24h" } : card; };
    expect(built().map(waits).filter((c) => "hold_expiry" in c)).toHaveLength(1);
    expect(moneyCardsOff([stripe], [shown(readsCard), ...built().map(waits)], agreed, AGENT)).toBeUndefined();
    expect(unreadFields(built().map(waits))).toEqual([]);
    // Any wait KIFF takes, and none it doesn't.
    for (const [wait, ok] of [["10m", true], ["1h30m", true], ["168h", true], ["169h", false], ["59s", false], ["a day", false], [86_400, false]] as const) {
      const cards = built().map(waits).map((c) => ("hold_expiry" in c ? { ...c, hold_expiry: wait } : c));
      expect(moneyCardsOff([stripe], [shown(readsCard), ...cards], agreed, AGENT) === undefined, String(wait)).toBe(ok);
    }
    // The wait excuses nothing else: a limit changed beside it is still refused.
    const wider = built().map(waits).map((c) => ({ ...c, aggregates: c.aggregates.map((l) => ({ ...l, limit: 999_999 })) }));
    expect(moneyCardsOff([stripe], [shown(readsCard), ...wider], agreed, AGENT)).toMatchObject({ action: "create_refund" });
  });

  // What KIFF's grammar bounds on a Card, each decided on here: a bound KIFF adds has no answer yet, and fails this test
  // before it refuses a person's yes.
  it("every bound KIFF's grammar has is of a field this comparison has decided on", () => {
    const decided: Record<string, "known" | "refused" | "no field"> = {
      hold_expiry_min_seconds: "known", hold_expiry_max_seconds: "known", hold_expiry_default_seconds: "known", title_max_characters: "known",
      grants_min: "known", totals_min: "known", per_action_max_min: "known", opens_max: "known", opening_value_max_bytes: "known",
      zero_count_asks_every_call_on: "no field", holders_max: "refused", resource_values_max: "refused", resource_value_max_bytes: "refused",
    };
    expect(Object.keys(GRAMMAR.bounds).filter((b) => !(b in decided))).toEqual([]);
    const off = (edit: (c: Record<string, unknown> & { grants: Array<Record<string, unknown>> }) => void) => {
      const cards = built().map(shown) as unknown as Array<Record<string, unknown> & { grants: Array<Record<string, unknown>> }>;
      for (const c of cards) edit(c);
      return moneyCardsOff([stripe], [shown(readsCard), ...cards], agreed, AGENT) !== undefined;
    };
    expect(off((c) => { c.title = "Refunds"; c.hold_expiry = "24h"; })).toBe(false);
    expect(off((c) => { c.subjects = [AGENT]; })).toBe(true);
    expect(off((c) => { c.grants[0]!.resources = { parameter: "charge", values: ["ch_1"] }; })).toBe(true);
  });

  it("a Card's field neither known nor set aside is refused, and named", () => {
    const next = built().map(shown).map((c) => ({ ...c, valid_until: "2027-01-01T00:00:00Z" }));
    expect(moneyCardsOff([stripe], [shown(readsCard), ...next], agreed, AGENT)).toMatchObject({ action: "create_refund" });
    expect(unreadFields(next)).toEqual(["valid_until"]);
  });

  it("a grant field neither read nor set aside is named, never set aside: the next one KIFF adds shows by name", () => {
    const gated = built().map(shown).map((c) => ({ ...c, grants: (c as { grants: Array<Record<string, unknown>> }).grants.map((g) => ({ ...g, gate: "limits", tool_class: "money" })) }));
    expect(unreadFields(gated)).toEqual([]);
    // `opens` is read (a money write's grant opens money, as the built Cards do), so it's never named.
    const next = gated.map((c) => ({ ...c, grants: c.grants.map((g) => ({ ...g, may_do: "asks", widens: true })) }));
    expect(unreadFields(next)).toEqual(["may_do", "widens"]);
    // Still refused: a field the check doesn't read is never let through, whatever it's called.
    expect(moneyCardsOff([stripe], [shown(readsCard), ...next], agreed, AGENT)).toMatchObject({ action: "create_refund" });
  });

  it("the names it logs are a short list, whatever the draft holds: at most 10, each cut to 40 characters", () => {
    // The draft's keys are the model's, so 50 long ones still make one short line.
    const keys = Array.from({ length: 50 }, (_, i) => `field_${String(i).padStart(2, "0")}_${"x".repeat(100)}`);
    const wide = built().map(shown).map((c) => ({ ...c, grants: (c as { grants: Array<Record<string, unknown>> }).grants.map((g) => ({ ...g, ...Object.fromEntries(keys.map((k) => [k, 1])) })) }));
    const names = unreadFields(wide);
    expect(names).toHaveLength(10);
    expect(names.every((n) => n.length <= 40)).toBe(true);
    expect(names[0]).toBe(keys[0].slice(0, 40));
    // Still refused, every one of the 50.
    expect(moneyCardsOff([stripe], [shown(readsCard), ...wide], agreed, AGENT)).toMatchObject({ action: "create_refund" });
  });

  it("a revision's Card, shown beside the one it revises, passes on its own terms", () => {
    const [first, second] = built();
    const revision = { ...shown(first!), revises: first!.id, unchanged: true, current: shown({ ...first!, aggregates: [{ quantity: "sum(amount)", limit: 1, window: "calendar_day" }] }) };
    expect(moneyCardsOff([stripe], [revision, shown(second!)], agreed, AGENT)).toBeUndefined();
  });

  it("any term changed is still refused, read through KIFF's words: a limit, a cap, a window, on_exceed, the action, a subject", () => {
    const refused = built().find((c) => c.on_exceed === "refuse")!;
    const held = built().find((c) => c.on_exceed === "owner")!;
    const g = (c: MoneyCard) => c.grants[0]!;
    const changed: Array<[string, MoneyCard, MoneyCard]> = [
      ["the day's limit", { ...refused, aggregates: [{ ...refused.aggregates[0]!, limit: 50000 }] }, held],
      ["the day's window", { ...refused, aggregates: [{ ...refused.aggregates[0]!, window: "calendar_month" }] }, held],
      ["each call's cap", refused, { ...held, grants: [{ ...g(held), per_action_max: [{ quantity: "sum(amount)", max: 5000 }] }] }],
      ["on_exceed", { ...refused, on_exceed: "owner" }, held],
      ["the action", refused, { ...held, grants: [{ ...g(held), action: "create_payout" }] }],
      ["the subject", { ...refused, subject: "another-agent" }, held],
    ];
    for (const [what, r, h] of changed) {
      expect(moneyCardsOff([stripe], [shown(r), shown(h)], agreed, AGENT), what).toMatchObject({ action: "create_refund" });
    }
  });

  it("only KIFF's own words are set aside, each where KIFF writes it: a term KIFF reads, or its words anywhere else, is refused", () => {
    const [first, second] = built();
    const s = () => [shown(first!), shown(second!)] as Array<Record<string, unknown> & { grants: Array<Record<string, unknown>>; aggregates: Array<Record<string, unknown>> }>;
    const cases: Array<[string, (cards: ReturnType<typeof s>) => void]> = [
      ["hold_expiry", (c) => { c[0]!.hold_expiry = "720h"; }],
      ["environment", (c) => { c[0]!.environment = "test"; }],
      ["subjects", (c) => { c[0]!.subjects = [AGENT, "another-agent"]; }],
      ["valid_until", (c) => { c[0]!.valid_until = "2099-01-01T00:00:00Z"; }],
      ["a grant's resources", (c) => { c[0]!.grants[0]!.resources = { parameter: "charge", values: ["ch_1"] }; }],
      ["a total's extra room", (c) => { c[0]!.aggregates[0]!.extra_room = [{ amount: 10000 }]; }],
      ["lines on a grant", (c) => { c[0]!.grants[0]!.lines = ["x"]; }],
      ["a unit on the Card", (c) => { c[0]!.unit = "EUR"; }],
    ];
    for (const [what, edit] of cases) {
      const cards = s();
      edit(cards);
      expect(moneyCardsOff([stripe], cards, agreed, AGENT), what).toMatchObject({ action: "create_refund" });
    }
  });
});

describe("the Card is the rule: a connection set up in the chat (on_demand) gets the rules' Cards, no hidden term", () => {
  // The setup Eval at 082b4cb (agents run 50027493494), the rules agreed: over €5 a refund asks, past €50 a day refused, 1
  // refund per charge ever. Its held Card had a count of 0 a day no rule stated (tafs#3633), and the owner read "a refund
  // over €5 asks you first" (run 50053833520). KIFF's own ask on each money call is KIFF's (kiff/cloud
  // proposals_class.go), never a term of the Card.
  const rules: AgreedRule[] = [{ tool: "create_refund", over: "ask", limits: [
    { quantity: "sum(amount)", window: "call", limit: 500, over: "ask" },
    { quantity: "sum(amount)", window: "calendar_day", limit: 5000, over: "refuse" },
    { quantity: "count", window: "lifetime", limit: 1, per: "charge", over: "refuse" },
  ] }, ...reads];
  const onDemand: ApprovalGrant = { ...stripe, on_demand: true };
  const cardsOf = (g: ApprovalGrant, r = rules) => cardsFromRules([g], r, AGENT).flatMap((m) => ("cards" in m ? m.cards : []));
  const refused = { on_exceed: "refuse", aggregates: [{ quantity: "sum(amount)", limit: 5000 }, { quantity: "count", limit: 1, window: "lifetime", per: "charge" }] };
  const zeroADay = { quantity: "count", limit: 0, window: "calendar_day" };

  it("on demand, the Cards are the ones any connection gets: €5 each held, no total of its own, no 0 a day", () => {
    const cards = cardsOf(onDemand);
    expect(cards).toEqual(cardsOf(stripe));
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject(refused);
    expect(cards[1]).toMatchObject({ on_exceed: "owner", grants: [{ per_action_max: [{ quantity: "sum(amount)", max: 500 }] }] });
    expect(cards[1]!.aggregates).toEqual([]);
    expect(moneyCardsOff([onDemand], [readsCard, ...cards], rules, AGENT)).toBeUndefined();
  });

  it("a held Card with a 0 a day no rule states is refused, on demand or not, with the rules' Cards", () => {
    for (const g of [onDemand, stripe]) {
      const cards = cardsOf(g);
      expect(moneyCardsOff([g], [readsCard, cards[0], { ...cards[1], aggregates: [zeroADay] }], rules, AGENT)).toMatchObject({ action: "create_refund", cards });
    }
  });

  it("a count of 0 a day the owner agreed is the owner's: kept once, on demand or not; a rule whose figures all refuse is unchanged", () => {
    const withZero: AgreedRule[] = [{ ...rules[0]!, limits: [...rules[0]!.limits!, { quantity: "count", window: "calendar_day", limit: 0, over: "ask" }] }, ...reads];
    expect(cardsOf(onDemand, withZero)[1]!.aggregates).toEqual([zeroADay]);
    expect(cardsOf(onDemand, withZero)).toEqual(cardsOf(stripe, withZero));
    const allRefused: AgreedRule[] = [{ tool: "create_refund", over: "refuse", limits: [EACH, DAY] }, ...reads];
    expect(cardsOf(onDemand, allRefused)).toEqual(cardsOf(stripe, allRefused));
    expect(cardsOf(onDemand, allRefused)).toHaveLength(1);
  });
});

describe("the Cards hold every figure the rules state, with its own over, and no other", () => {
  // Each rule a money tool has had in a test or a run, on demand and not.
  const cases: Array<[string, AgreedRule]> = [
    // rules4 (a refused cap with no refused total) gives no Cards KIFF signs: refused_total, tested above.
    ...Object.entries(RULES).filter(([k]) => k !== "rules4").map(([k, r]) => [k, r[0]!] as [string, AgreedRule]),
    ["the setup Eval", { tool: "create_refund", over: "ask", limits: [
      { quantity: "sum(amount)", window: "call", limit: 500, over: "ask" },
      { quantity: "sum(amount)", window: "calendar_day", limit: 5000, over: "refuse" },
      { quantity: "count", window: "lifetime", limit: 1, per: "charge", over: "refuse" }] }],
    ["held each and a day, refused each and a day", { tool: "create_refund", over: "ask", limits: [
      { quantity: "sum(amount)", window: "call", limit: 500 }, { quantity: "sum(amount)", window: "calendar_day", limit: 2000 },
      { ...EACH }, { ...DAY }] }],
    ["all refused", { tool: "create_refund", over: "refuse", limits: [EACH, DAY] }],
  ];
  const termsOf = (cards: MoneyCard[], onExceed: "refuse" | "owner") => cards.filter((c) => c.on_exceed === onExceed).flatMap((c) => [
    ...(c.grants[0].per_action_max ?? []).map((m) => `call ${m.quantity} ${m.max}`),
    ...c.aggregates.filter((a) => a.origin !== "guard").map((a) => `${a.window} ${a.quantity} ${a.limit}${a.per ? ` per ${a.per}` : ""}`),
  ]);
  const stated = (r: AgreedRule, over: "refuse" | "ask") => (r.limits ?? []).filter((l) => (l.over ?? r.over) === over)
    .map((l) => (l.window === "call" ? `call ${l.quantity} ${l.limit}` : `${l.window} ${l.quantity} ${l.limit}${l.per ? ` per ${l.per}` : ""}`));

  for (const [name, rule] of cases) {
    for (const g of [stripe, { ...stripe, on_demand: true }]) {
      it(`${name}${g.on_demand ? ", on demand" : ""}`, () => {
        const built = cardsFromRules([g], [rule, ...reads], AGENT)[0]!;
        if (!("cards" in built)) return expect.fail(`unbuilt: ${built.unbuilt}`);
        const refused = termsOf(built.cards, "refuse");
        const held = termsOf(built.cards, "owner");
        // Every figure stated is on the Card of its over.
        expect(refused.sort()).toEqual(stated(rule, "refuse").sort());
        for (const t of stated(rule, "ask")) expect(held).toContain(t);
        // The held Card's other terms are the refused Card's caps on each call, copied (KIFF needs every money Card to
        // bound its amount; past it the refused Card wins), and nothing else.
        for (const t of held.filter((h) => !stated(rule, "ask").includes(h))) expect(stated(rule, "refuse")).toContain(t);
        // A guard is KIFF's own count alone.
        for (const c of built.cards) for (const a of c.aggregates.filter((x) => x.origin === "guard")) expect(a).toEqual(kiffsCount);
      });
    }
  }

  it("a stated figure the Cards don't hold refuses the build (cardsKeepRule)", () => {
    const rule = cases.find(([n]) => n === "the setup Eval")![1];
    const built = cardsFromRules([stripe], [rule, ...reads], AGENT)[0]! as { cards: MoneyCard[] };
    expect(cardsKeepRule(rule, built.cards)).toBe(true);
    const capLeftOut = built.cards.map((c) => (c.on_exceed === "owner" ? { ...c, grants: [{ ...c.grants[0], per_action_max: [] }] as MoneyCard["grants"] } : c));
    expect(cardsKeepRule(rule, capLeftOut)).toBe(false);
    const dayLeftOut = built.cards.map((c) => (c.on_exceed === "refuse" ? { ...c, aggregates: c.aggregates.slice(1) } : c));
    expect(cardsKeepRule(rule, dayLeftOut)).toBe(false);
    const askedAsRefused = built.cards.map((c) => ({ ...c, on_exceed: "refuse" as const }));
    expect(cardsKeepRule(rule, askedAsRefused)).toBe(false);
    const zeroAdded = built.cards.map((c) => (c.on_exceed === "owner" ? { ...c, aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] } : c));
    expect(cardsKeepRule(rule, zeroAdded)).toBe(false);
  });

  it("a guard is KIFF's own count and nothing else: any other figure marked as a guard refuses the build (cardsKeepRule)", () => {
    const rule = cases.find(([n]) => n === "the setup Eval")![1];
    const built = cardsFromRules([stripe], [rule, ...reads], AGENT)[0]! as { cards: MoneyCard[] };
    const held = built.cards.find((c) => c.on_exceed === "owner")!;
    expect(held.aggregates).toEqual([]);
    const guarded = (a: MoneyCard["aggregates"][number]) => built.cards.map((c) => (c === held ? { ...c, aggregates: [a] } : c));
    // Every call asking, under KIFF's name: the hidden term again.
    expect(cardsKeepRule(rule, guarded({ quantity: "count", limit: 0, window: "calendar_day", origin: "guard" }))).toBe(false);
    // Another ceiling, window, quantity or per, marked as KIFF's.
    expect(cardsKeepRule(rule, guarded({ ...kiffsCount, limit: 100 } as MoneyCard["aggregates"][number]))).toBe(false);
    expect(cardsKeepRule(rule, guarded({ ...kiffsCount, window: "rolling_1h" } as MoneyCard["aggregates"][number]))).toBe(false);
    expect(cardsKeepRule(rule, guarded({ ...kiffsCount, quantity: "sum(amount)" } as MoneyCard["aggregates"][number]))).toBe(false);
    expect(cardsKeepRule(rule, guarded({ ...kiffsCount, per: "charge" } as MoneyCard["aggregates"][number]))).toBe(false);
    // KIFF's own count, exactly, keeps the rule.
    expect(cardsKeepRule(rule, guarded({ ...kiffsCount } as MoneyCard["aggregates"][number]))).toBe(true);
  });
});

describe("a total alone, with no limit for each payment", () => {
  it.each(["refuse", "ask"] as const)("is one Card holding that total and nothing of ours, past it: %s", (over) => {
    const cards = moneyCardsOf({ tool: "pay", over, limits: [{ quantity: "sum(amount)", window: "rolling_7d", limit: 27000 }] }, "pay", "taf");
    expect(cards).toEqual([{
      id: `taf-pay-${over === "refuse" ? "refused" : "held"}`, subject: "taf", domain: "gateway",
      grants: [{ action: "pay", opens: [{ class: "money", within: true }] }],
      aggregates: [{ quantity: "sum(amount)", limit: 27000, window: "rolling_7d" }], on_exceed: over === "refuse" ? "refuse" : "owner",
    }]);
  });

  it("is what a rule with a count and no amount is told it may add, beside a most for each call", () => {
    expect(moneyCardsOf({ tool: "pay", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 3 }] }, "pay", "taf")).toBe("refused_bound");
    for (const said of [MONEY_UNBUILT.refused_bound, MONEY_UNBUILT.held_bound]) expect(said).toContain("a total over a window or");
    // A total that only refuses leaves the held Card with no amount, so the refusal says so and Coach never goes round.
    expect(MONEY_UNBUILT.held_bound).toContain("a total that only refuses isn't enough here");
  });
});
