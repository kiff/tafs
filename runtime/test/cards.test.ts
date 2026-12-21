import { describe, expect, it } from "vitest";
import { browserActCard, browserActCardID, cardsFor, lookupsCard, lookupsCardID, moneyWriteCards, payCard, payCardID, type Brief, type BuiltCard } from "../src/cloud/cards.js";
import { cardsFromRules, grantSuffix, moneyCardsOff, payRulesOff, payShapeOff, type AgreedRule } from "../src/cloud/rules.js";
import { browseOpensOff, moneyLookupsOff, type ApprovalGrant } from "../src/cloud/approval.js";

// The Eval's Setup (runs 50160754833, 50168392323): a refund server and planque's managed Stripe read. read_charge is the
// lookup (planque read-only, KIFF money); list_charges is a plain read; create_refund moves money.
const BRIEF: Brief = { agent: "refunds-x", tools: [
  { name: "read_charge", readOnly: true, kiffClass: "money" },
  { name: "list_charges", readOnly: true, kiffClass: "read" },
  { name: "create_refund", readOnly: false, kiffClass: "money" },
] };
const GRANTS = [{ id: "g1", status: "connected", digest: "d", request: { tools: BRIEF.tools.map((t) => ({ name: t.name, read_only: t.readOnly })) } }] as unknown as ApprovalGrant[];
/** A Card as KIFF's draft view shows it to the precheck: each grant with KIFF's class. */
const asKiffShows = (card: BuiltCard) => ({ ...card, grants: card.grants.map((g) => ({ ...g, tool_class: BRIEF.tools.find((t) => t.name === g.action)?.kiffClass })) });
const REFUND = { id: "refund", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "create_refund", tool_class: "money", opens: [{ class: "money", within: true }] }], aggregates: [{ quantity: "sum(amount)", limit: 5000, window: "calendar_day" }] };
const READS = { id: "reads", subject: "refunds-x", on_exceed: "refuse", grants: [{ action: "list_charges", tool_class: "read" }], aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day", origin: "guard" }] };

describe("the one Card builder: the money lookups' Card (cards.ts)", () => {
  it("builds the Card the precheck prescribes, so the draft passes moneyLookupsOff as built", () => {
    const built = cardsFor(BRIEF);
    expect(built).toEqual([{ id: lookupsCardID("refunds-x"), subject: "refunds-x", domain: "gateway", on_exceed: "owner",
      grants: [{ action: "read_charge", opens: [{ class: "money" }] }],
      // No total of its own: KIFF adds its count on accept, bound by the openings digest the owner signs (2.4 (b)).
      aggregates: [] }]);
    // The Eval's draft, with the built lookups' Card in place of Coach's: nothing for the lookup check to refuse.
    expect(moneyLookupsOff([REFUND, READS, ...built.map(asKiffShows)], GRANTS)).toBeUndefined();
  });

  it("takes only the lookups: a plain read and a money write stay off its Card, and a taf with none gets no Card", () => {
    expect(lookupsCard(BRIEF)!.grants.map((g) => g.action)).toEqual(["read_charge"]);
    expect(cardsFor({ agent: "a", tools: BRIEF.tools.filter((t) => t.name !== "read_charge") })).toEqual([]);
    // A tool KIFF serves no class for is never taken as a lookup: the class is KIFF's, never read from a name.
    expect(cardsFor({ agent: "a", tools: [{ name: "read_charge", readOnly: true }] })).toEqual([]);
    // Two lookups share the one Card, each its own grant.
    const two = lookupsCard({ agent: "a", tools: [...BRIEF.tools, { name: "read_payment", readOnly: true, kiffClass: "Money" }] })!;
    expect(two.grants.map((g) => g.action)).toEqual(["read_charge", "read_payment"]);
  });

  // Each of the precheck's four findings, planted on the built Card: the golden test above would have caught each.
  it("each way off the prescribed Card is what the precheck refuses", () => {
    const built = asKiffShows(lookupsCard(BRIEF)!);
    const off = (card: Record<string, unknown>) => moneyLookupsOff([REFUND, READS, card], GRANTS)?.kind;
    expect(off({ ...built, grants: built.grants.map((g) => ({ ...g, per_action_max: [{ quantity: "count", max: 1 }] })) })).toBe("opens");
    expect(off({ ...built, grants: [...built.grants, READS.grants[0]] })).toBe("shared");
    expect(off({ ...built, aggregates: [{ quantity: "count", limit: 50, window: "calendar_day" }] })).toBe("count");
    expect(off({ ...built, on_exceed: "refuse" })).toBe("on_exceed");
  });

  it("builds the browser's fill and click Card the browser check prescribes: irreversible opened, every call asked", () => {
    const brief: Brief = { agent: "shop-x", tools: [
      { name: "browse_read", readOnly: true, kiffClass: "read" },
      { name: "browse_act_hxqb", readOnly: false, kiffClass: "irreversible" },
      { name: "browse_pay", readOnly: false, kiffClass: "money" },
    ] };
    const act = browserActCard(brief)!;
    expect(act).toEqual({ id: browserActCardID("shop-x"), subject: "shop-x", domain: "gateway", on_exceed: "owner",
      grants: [{ action: "browse_act_hxqb", opens: [{ class: "irreversible" }] }],
      aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] });
    expect(cardsFor(brief).map((c) => c.id)).toEqual([browserActCardID("shop-x")]);
    expect(browseOpensOff([act])).toBeUndefined();
    // Each way off it is what the browser check refuses.
    expect(browseOpensOff([{ ...act, on_exceed: "refuse" }])?.kind).toBe("act");
    expect(browseOpensOff([{ ...act, aggregates: [] }])?.kind).toBe("act");
    expect(browseOpensOff([{ ...act, grants: [{ action: "browse_act_hxqb", opens: [{ class: "irreversible" }, { class: "money" }] }] }])?.kind).toBe("act");
    // A plain read, a pay or a lookup never lands on it.
    expect(cardsFor({ agent: "a", tools: [{ name: "browse_actor_list", readOnly: true, kiffClass: "read" }] })).toEqual([]);
  });

  // The pay Card: built from the agreed rule (its fields) and the owner's answers, held to what payRulesOff and payShapeOff
  // prescribe. The grant id's suffix is how a rule for browse_pay names browse_pay_k3.
  const PAY_GRANTS = [{ id: "grt_k3zz", status: "connected", digest: "d", request: { tools: [{ tool: "browse_pay", name: "browse_pay_k3zz", title: "Pay a checkout" }] } }] as unknown as ApprovalGrant[];
  const payBrief = (rules: AgreedRule[]): Brief => ({ agent: "shop-x", suffix: grantSuffix("grt_k3zz"),
    tools: [{ name: "browse_pay_k3zz", readOnly: false, kiffClass: "money" }], rules,
    pay: { currency: "EUR", categories: ["stationery_stores_office_and_school_supply_stores"] } });
  const within: AgreedRule = { tool: "browse_pay", over: "refuse", ways: ["card_on_page", "shop_system"], limits: [
    { quantity: "sum(amount)", window: "call", limit: 5000 }, { quantity: "sum(amount)", window: "calendar_day", limit: 20000 }, { quantity: "count", window: "calendar_day", limit: 3 }] };

  it("builds a pay's Card from its agreed rule and answers, the Card both pay checks prescribe", () => {
    const brief = payBrief([within]);
    const built = cardsFor(brief);
    expect(built).toEqual([{ id: payCardID("shop-x", "browse_pay_k3zz"), subject: "shop-x", domain: "gateway", on_exceed: "owner",
      grants: [{ action: "browse_pay_k3zz", opens: [{ class: "money" }], purchase: { mode: "within_limits", currency: "EUR",
        categories: ["stationery_stores_office_and_school_supply_stores"], per_purchase: 5000, per_day: 20000, purchases_per_day: 3, ways: ["card_on_page", "shop_system"] } }],
      aggregates: [] }]);
    expect(payRulesOff(PAY_GRANTS, built, [within], ["card_on_page", "shop_system"])).toBeUndefined();
    expect(payShapeOff(built)).toBeUndefined();
    expect(browseOpensOff(built)).toBeUndefined();
    // A rule that asks makes every purchase ask.
    const asks = cardsFor(payBrief([{ ...within, over: "ask", limits: [] }]));
    expect((asks[0]!.grants[0]!.purchase as { mode: string }).mode).toBe("ask_each_time");
    expect(payRulesOff(PAY_GRANTS, asks, [{ ...within, over: "ask", limits: [] }], ["card_on_page", "shop_system"])).toBeUndefined();
  });

  it("builds no pay Card without a rule, without ways, or with a figure a purchase can't hold; the rule's ways are Coach's pick", () => {
    const tool = { name: "browse_pay_k3zz", readOnly: false, kiffClass: "money" };
    expect(payCard(payBrief([]), tool)).toMatchObject({ kind: "missing" });
    expect(payCard(payBrief([{ ...within, ways: [] }]), tool)).toMatchObject({ kind: "ways" });
    // The ways on the rule are Coach's pick for the job, signed on the Card, with no question asked.
    expect(payCard(payBrief([within]), tool)).toMatchObject({ card: expect.anything() });
    expect(payCard(payBrief([{ ...within, limits: [{ quantity: "sum(amount)", window: "calendar_week", limit: 1 }] }]), tool)).toMatchObject({ kind: "unheld" });
    // A figure for each item is no purchase rule's: never read as a purchase's or a day's figure.
    expect(payCard(payBrief([{ ...within, limits: [{ quantity: "sum(amount)", window: "call", limit: 5000, per: "item" }] }]), tool)).toMatchObject({ kind: "unheld" });
    expect(payCard(payBrief([{ ...within, limits: [{ quantity: "sum(amount)", window: "calendar_day", limit: 5000, per: "item" }] }]), tool)).toMatchObject({ kind: "unheld" });
    // With its rule agreed but no currency or categories answered, no pay Card: those are the person's.
    const asked = payBrief([within]);
    for (const unanswered of [{ ...asked, pay: { ...asked.pay!, currency: "" } }, { ...asked, pay: { ...asked.pay!, currency: " " } }]) {
      expect(payCard(unanswered, tool)).toMatchObject({ kind: "purchase" });
      expect(cardsFor(unanswered)).toEqual([]);
    }
    // A pay is never given a money write's pair, whatever figures its rule has: its Card is its purchase rule alone.
    expect(moneyWriteCards(payBrief([within]))).toEqual([]);
    expect(cardsFor(payBrief([]))).toEqual([]);
  });

  it("each way off the built pay Card is what the pay checks refuse", () => {
    const card = cardsFor(payBrief([within]))[0]!;
    const g = card.grants[0]!;
    const off = (c: unknown) => payRulesOff(PAY_GRANTS, [c], [within], ["card_on_page", "shop_system"])?.kind;
    expect(off({ ...card, grants: [{ ...g, per_action_max: [{ quantity: "count", max: 1 }] }] })).toBe("purchase");
    expect(off({ ...card, aggregates: [...card.aggregates, { quantity: "count", limit: 6, window: "calendar_day" }] })).toBe("total");
    expect(off({ ...card, grants: [{ ...g, purchase: { ...g.purchase, purchases_per_day: 6 } }] })).toBe("purchase");
    expect(off({ ...card, grants: [{ ...g, purchase: { ...g.purchase, ways: ["shop_page"] } }] })).toBe("purchase");
    expect(payShapeOff([{ ...card, aggregates: [{ quantity: "count", limit: 6, window: "calendar_day" }] }])?.kind).toBe("total");
  });

  // A money write's pair: the phone test's refunds (25 Nov; money-cards.test.ts), each agreed notice as it was carried.
  const AGENT = "refund-requests-x7";
  const STRIPE = { id: "grt_Refunds0001", status: "connected", digest: "d", request: { agent: AGENT, tools: [
    { tool: "create_refund", name: "create_refund", title: "Refund a charge in EUR" },
    { tool: "list_charges", name: "list_charges", title: "List charges", read_only: true },
  ] } } as unknown as ApprovalGrant;
  const EACH = { quantity: "sum(amount)", window: "call", limit: 5000, over: "refuse" as const };
  const DAY = { quantity: "sum(amount)", window: "calendar_day", limit: 20000, over: "refuse" as const };
  const EVERY_ONE = { quantity: "count", window: "calendar_day", limit: 0, over: "ask" as const };
  const READ_RULES = [{ tool: "list_charges", over: "ask" as const }];
  const NOTICES: Record<string, AgreedRule[]> = {
    "every one asks, €50 each and €200 a day refused": [{ tool: "create_refund", over: "ask", limits: [EVERY_ONE, EACH, DAY] }, ...READ_RULES],
    "€50 each and €200 a day refused": [{ tool: "create_refund", over: "ask", limits: [EACH, DAY] }, ...READ_RULES],
    "€50 each refused, every one asks": [{ tool: "create_refund", over: "ask", limits: [EACH, EVERY_ONE] }, ...READ_RULES],
  };
  const refundsBrief = (rules: AgreedRule[]): Brief => ({ agent: AGENT, suffix: grantSuffix(STRIPE.id), rules, tools: [
    { name: "create_refund", readOnly: false, kiffClass: "money" }, { name: "list_charges", readOnly: true, kiffClass: "read" }] });
  const readsCard = { id: `${AGENT}-reads`, subject: AGENT, domain: "gateway", grants: [{ action: "list_charges" }], aggregates: [{ quantity: "count", limit: 10000, window: "calendar_day" }] };

  for (const [said, rules] of Object.entries(NOTICES)) {
    it(`builds a money write's Cards as the rules check does, byte for byte: ${said}`, () => {
      // Built or not, the builder says what cardsFromRules says: the same Cards, or the same reason there are none.
      const { tool: _tool, ...want } = cardsFromRules([STRIPE], rules, AGENT)[0]!;
      expect(moneyWriteCards(refundsBrief(rules))).toEqual([want]);
      if ("cards" in want) expect(moneyCardsOff([STRIPE], [readsCard, ...cardsFor(refundsBrief(rules))], rules, AGENT)).toBeUndefined();
    });
  }

  // KIFF fills one refund per charge from the tool's data, marked its own (kiff/cloud draftOnePerObject, origin "data"): the
  // Cards it serves still are the ones the rules give. The same count unmarked is a figure, and the mark on another shape
  // is no fill of KIFF's.
  it("reads KIFF's one-per-object count, in KIFF's shape and mark, as KIFF's: never a figure the Cards must match", () => {
    const rules = NOTICES["€50 each and €200 a day refused"]!;
    const built = cardsFor(refundsBrief(rules));
    const withKIFFs = (total: Record<string, unknown>) => built.map((c) => (c as { on_exceed?: string }).on_exceed === "refuse"
      ? { ...(c as object), aggregates: [...((c as { aggregates: unknown[] }).aggregates), total] } : c);
    const once = { quantity: "count", limit: 1, window: "lifetime", per: "charge", origin: "data" };
    expect(moneyCardsOff([STRIPE], [readsCard, ...withKIFFs(once)], rules, AGENT)).toBeUndefined();
    expect(moneyCardsOff([STRIPE], [readsCard, ...withKIFFs({ ...once, origin: undefined })], rules, AGENT)).toBeDefined();
    expect(moneyCardsOff([STRIPE], [readsCard, ...withKIFFs({ ...once, limit: 2 })], rules, AGENT)).toBeDefined();
  });

  it("reads each tool's rule by its own grant's suffix: a taf on two apps builds both apps' Cards", () => {
    // Two grants, each its own suffix: each refund tool's name ends in its grant's, and the rules name them before it.
    const rules: AgreedRule[] = [{ tool: "create_refund", over: "refuse", limits: [EACH, DAY] }, { tool: "refund_payment", over: "refuse", limits: [EACH, DAY] }];
    const brief: Brief = { agent: AGENT, rules, tools: [
      { name: "create_refund_aaaa", readOnly: false, kiffClass: "money", suffix: grantSuffix("grt_aaaa1") },
      { name: "refund_payment_bbbb", readOnly: false, kiffClass: "money", suffix: grantSuffix("grt_bbbb1") }] };
    expect(moneyWriteCards(brief).map((m) => [m.action, "cards" in m])).toEqual([["create_refund_aaaa", true], ["refund_payment_bbbb", true]]);
    // With one suffix for both, as before, the second app's tool finds no rule and builds nothing.
    const one: Brief = { ...brief, suffix: grantSuffix("grt_aaaa1"), tools: brief.tools.map(({ suffix: _s, ...t }) => t) };
    expect(moneyWriteCards(one).map((m) => m.action)).toEqual(["create_refund_aaaa"]);
  });

  it("builds a money write's Cards only from an agreed figure on its amount, and says why when its figures give none", () => {
    expect(moneyWriteCards(refundsBrief([{ tool: "create_refund", over: "ask" }, ...READ_RULES]))).toEqual([]);
    expect(moneyWriteCards(refundsBrief([]))).toEqual([]);
    // A count alone on a write is no money write's figure, and a read-only tool is never one, whatever its rule says.
    expect(moneyWriteCards(refundsBrief([{ tool: "create_refund", over: "refuse", limits: [{ quantity: "count", window: "calendar_day", limit: 5 }] }]))).toEqual([]);
    expect(moneyWriteCards(refundsBrief([{ tool: "list_charges", over: "refuse", limits: [EACH] }]))).toEqual([]);
    // A tool the setup reads is never a money write, whatever its rule says.
    const setup: Brief = { ...refundsBrief(NOTICES["€50 each and €200 a day refused"]!), tools: [{ name: "create_refund", readOnly: false, kiffClass: "money", setupReads: true }] };
    expect(moneyWriteCards(setup)).toEqual([]);
    // A count of a money tool's calls beside the cap on each: the Card's day total, as KIFF bounds money by a count too.
    const counted: AgreedRule[] = [{ tool: "create_refund", over: "refuse", limits: [EACH, { quantity: "count", window: "calendar_day", limit: 10, over: "refuse" }] }];
    const built = moneyWriteCards(refundsBrief(counted));
    expect(built).toHaveLength(1);
    expect((built[0] as { cards: Array<{ aggregates: unknown[] }> }).cards[0]!.aggregates).toEqual([{ quantity: "count", limit: 10, window: "calendar_day" }]);
  });

  // KIFF's ceiling is KIFF's to add (2.4 (b)): on accept, where its rules put it, bound by the openings digest the owner
  // signs. tafs cloud writes it on no Card it builds, so its copy can never drift from KIFF's rules.
  it("carries no ceiling of KIFF's on any Card it builds: KIFF adds it on accept", () => {
    const guarded = (c: { aggregates: Array<Record<string, unknown>> }) => c.aggregates.some((a) => a.origin === "guard");
    const shop: Brief = { ...payBrief([within]), tools: [...payBrief([within]).tools, { name: "browse_act", readOnly: false, kiffClass: "irreversible" }, { name: "read_charge", readOnly: true, kiffClass: "money" }] };
    const verdicts = Object.fromEntries(cardsFor(shop).map((c) => [c.id, guarded(c as { aggregates: Array<Record<string, unknown>> })]));
    expect(verdicts).toEqual({ [lookupsCardID("shop-x")]: false, [browserActCardID("shop-x")]: false, [payCardID("shop-x", "browse_pay_k3zz")]: false });
  });
});
