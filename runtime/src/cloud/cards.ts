/**
 * The one Card builder (task force 3.2; design: work#1319, Coach's side work#1318). tafs cloud builds a taf's Cards from
 * its brief, facts that someone other than the model decided, never from Coach's draft. This version builds four cases,
 * a money write's refused and held Cards, the money lookups' Card, the browser's fill and click Card and a browser's pay
 * Card, beside today's path: the precheck still runs, and Coach
 * still drafts, until the drafting switch (work#1319 §7 step 4). Its golden test holds each to the Card the precheck
 * prescribes (moneyCardsOff, moneyLookupsOff, browseOpensOff, payRulesOff and payShapeOff).
 */
import type { Way } from "./buy-route.js";
import { ITEM_ACTIONS } from "./items-mcp.js";
import { type AgreedRule, asksEachTime, grantSuffix as grantSuffixOf, isCheckoutPay, kiffShownAside, type MoneyCard, moneyCardsOf, type MoneyUnbuilt, type PayOff, type PayPurchase, purchaseOf, ruleOf } from "./rules.js";
import { showsWords } from "./plain.js";

/** One of the taf's tools, as its grants list it, with KIFF's class for it (never read from its name). */
export interface BriefTool {
  /** The tool's name as planque lists it for this taf's grant, letter for letter. */
  name: string;
  /** planque's mark: the tool only reads. */
  readOnly: boolean;
  /** KIFF's served class for the tool: read, write, irreversible, delete or money. Unset when KIFF hasn't served one. */
  kiffClass?: string;
  /** planque's mark: a tool the taf's setup reads, never one it runs on its own. */
  setupReads?: boolean;
  /** The suffix of the grant this tool is on, so a rule names it before it (browse_pay for browse_pay_k3): each grant has its own. */
  suffix?: string;
}

export interface Brief {
  /** The taf's KIFF agent, each Card's subject. */
  agent: string;
  tools: readonly BriefTool[];
  /** The rules the owner agreed, as the notice's fields carry them (never its words). */
  rules?: readonly AgreedRule[];
  /** The suffix for a tool that carries none of its own (a taf on one grant). */
  suffix?: string;
  /** A pay's answers: the ways the owner ticked on the ways question, in order, and its currency and categories. */
  pay?: { ticked?: readonly Way[]; currency: string; categories: readonly string[] };
}

export interface BuiltGrant { action: string; opens?: Array<{ class: string }>; purchase?: Record<string, unknown> }
export interface BuiltCard {
  id: string;
  subject: string;
  domain: "gateway";
  on_exceed: "owner" | "refuse";
  grants: BuiltGrant[];
  aggregates: Array<Record<string, unknown>>;
}

const fold = (v: string | undefined) => (v ?? "").trim().toLowerCase();

/** A money lookup: planque marks it read-only, and KIFF classes it money (its answers carry payments and their links). */
export function isMoneyLookup(t: BriefTool): boolean {
  return t.readOnly && fold(t.kiffClass) === "money";
}

/** The lookups' Card's id: one per taf. */
export const lookupsCardID = (agent: string) => `${agent}-money-lookups`;

/**
 * The money lookups' Card: the taf's lookups alone, never a refund's or any other tool's, each grant opening money and
 * nothing else with no cap, no total of its own (KIFF adds its count on accept, never shown to the owner), and held for the owner, since
 * KIFF asks before each money-class call and a Card set to refuse would refuse that ask. Undefined with no lookup.
 */
export function lookupsCard(brief: Brief): BuiltCard | undefined {
  const lookups = brief.tools.filter(isMoneyLookup);
  if (!lookups.length) return undefined;
  return {
    id: lookupsCardID(brief.agent),
    subject: brief.agent,
    domain: "gateway",
    on_exceed: "owner",
    grants: lookups.map((t) => ({ action: t.name, opens: [{ class: "money" }] })),
    // No total of its own: KIFF adds its count on accept (its rule 2), bound by the openings digest the owner signs.
    aggregates: [],
  };
}

/** A browser's fill and click: browse_act, or a hosted browser's browse_act_<suffix>. The name is tafs's own tool, not a vendor's. */
export const isBrowserAct = (t: BriefTool) => /^browse_act(_[a-z0-9]+)?$/.test(fold(t.name));

/** The fill and click Card's id: one per taf. */
export const browserActCardID = (agent: string) => `${agent}-browser-acts`;

/**
 * The browser's fill and click Card: KIFF classes a fill or click irreversible until its class is reviewed, and holds each
 * one for the owner. So its grant opens irreversible calls and nothing else, and its Card asks for every call (a count of
 * 0 a calendar day, held for the owner), with no guard of KIFF's beside it: never a count that lets fills run on their own.
 */
export function browserActCard(brief: Brief): BuiltCard | undefined {
  const acts = brief.tools.filter(isBrowserAct);
  if (!acts.length) return undefined;
  return {
    id: browserActCardID(brief.agent),
    subject: brief.agent,
    domain: "gateway",
    on_exceed: "owner",
    grants: acts.map((t) => ({ action: t.name, opens: [{ class: "irreversible" }] })),
    // Its count of 0 is the owner's own total, so KIFF puts no guard beside it (cloud's kiffWantsGuard), and refuses a
    // signed or issued Card that carries one where it puts none.
    aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }],
  };
}

/** The asking Card's id: one per taf. */
export const askingCardID = (agent: string) => `${agent}-asks-each-time`;

/** What a grant built here opens for a tool of KIFF's class: a class KIFF closes until opened, alone; nothing for a read or a write, which KIFF runs by default. */
const openingFor = (kiffClass: string): Array<{ class: string }> | undefined => (["delete", "irreversible"].includes(kiffClass) ? [{ class: kiffClass }] : undefined);

/** A write this builder may build from its class: classed by KIFF write, delete or irreversible, never money (its figures are moneyWriteCards'), a pay, a fill and click or an item tool. */
function plainWrite(t: BriefTool): boolean {
  const cls = fold(t.kiffClass);
  return !t.readOnly && !t.setupReads && ["write", "delete", "irreversible"].includes(cls) && !isCheckoutPay({ name: t.name }) && !isBrowserAct(t) && !ITEM_ACTIONS.includes(fold(t.name));
}

/**
 * A money write the owner agreed asks them each time, with no amount figure: KIFF holds every call of it (BoundedMoney needs
 * the owner's cap and total), so on the asking Card it opens money, never `within` (bench 18 and 20, 20 Dec: "Refund
 * duplicates" was left on Coach's own Card, which Coach redrafted through seven refusals). The Card moneyUnopened and
 * askUnheld sign. A rule with an amount figure is moneyWriteCards', and a pay, a fill and click or an item tool is never one.
 */
function askedMoneyWrite(t: BriefTool, rule: AgreedRule | undefined): boolean {
  return !t.readOnly && !t.setupReads && fold(t.kiffClass) === "money" && !isCheckoutPay({ name: t.name }) && !isBrowserAct(t)
    && !ITEM_ACTIONS.includes(fold(t.name)) && !!rule && asksEachTime(rule) && !(rule.limits ?? []).some((l) => l.quantity.startsWith("sum("));
}

/**
 * The tools the owner agreed ask them each time (a Setup Eval, 18 Dec: a charge read agreed "asks you each time" was
 * signed on a Card KIFF ran unasked; an app set up on the owner's pick: "every change asks you until you open it"), on one
 * Card that asks every call: a count of 0 a calendar day, held for the owner, which KIFF serves as asking (kiff/cloud#847),
 * with no guard beside it. A read: only one KIFF classes read, opening nothing. A write: one KIFF classes write, delete or
 * irreversible, opening delete or irreversible where KIFF closes it. A money write agreed as asking each time with no
 * amount figure (askedMoneyWrite), opening money. A tool planque marks read-only that KIFF classes otherwise, a money tool
 * with figures (moneyWriteCards) or a money lookup (its own Card), and a tool KIFF serves no class for are never built
 * here: Coach's draft check refuses those unproved.
 */
export function askingCard(brief: Brief): BuiltCard | undefined {
  const ruleFor = (t: BriefTool) => ruleOf({ name: t.name }, t.suffix ?? brief.suffix ?? "", brief.rules ?? []);
  const asks = brief.tools.filter((t) => ((t.readOnly ? !t.setupReads && fold(t.kiffClass) === "read" : plainWrite(t)) && asksEachTime(ruleFor(t)))
    || askedMoneyWrite(t, ruleFor(t)));
  if (!asks.length) return undefined;
  return {
    id: askingCardID(brief.agent),
    subject: brief.agent,
    domain: "gateway",
    on_exceed: "owner",
    grants: asks.map((t) => { const opens = fold(t.kiffClass) === "money" ? [{ class: "money" }] : openingFor(fold(t.kiffClass)); return opens ? { action: t.name, opens } : { action: t.name }; }),
    aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }],
  };
}

/**
 * A write's daily counts, as the owner agreed them (draft-the-card: a tool that changes data but moves no money is limited
 * by calls, counted by `measure: effects`, so a call KIFF knows did nothing doesn't use the day's room): its refused counts
 * on one Card, `on_exceed: "refuse"`, its asked counts on another, `on_exceed: "owner"`, each figure exactly as agreed.
 * Only for a write whose every figure is a count (an amount is a money tool's), never one agreed as asking each time
 * (askingCard).
 */
export function countWriteCards(brief: Brief): BuiltCard[] {
  const out: BuiltCard[] = [];
  for (const t of brief.tools) {
    if (!plainWrite(t)) continue;
    const rule = ruleOf({ name: t.name }, t.suffix ?? brief.suffix ?? "", brief.rules ?? []);
    const limits = rule?.limits ?? [];
    if (!rule || !limits.length || asksEachTime(rule) || !limits.every((l) => fold(l.quantity) === "count")) continue;
    const opens = openingFor(fold(t.kiffClass));
    for (const [kind, over] of [["refused", "refuse"], ["held", "ask"]] as const) {
      const figures = limits.filter((l) => (l.over ?? rule.over) === over);
      if (!figures.length) continue;
      out.push({
        id: `${brief.agent}-${t.name}-${kind}`, subject: brief.agent, domain: "gateway", on_exceed: over === "refuse" ? "refuse" : "owner",
        grants: [opens ? { action: t.name, opens } : { action: t.name }],
        aggregates: figures.map((l) => ({ quantity: "count", limit: l.limit, window: l.window, measure: "effects", ...(l.per ? { per: l.per } : {}) })),
      });
    }
  }
  return out;
}

/** The pay Card's id: one per pay. */
export const payCardID = (agent: string, tool: string) => `${agent}-pay-${fold(tool)}`;

/**
 * The browser's pay Card, one per pay: its grant opens money and carries the purchase rule the owner's agreed rule gives
 * (purchaseOf), with their currency and categories, and nothing else: no per_action_max, and no total (KIFF adds its own count on accept),
 * since a pay's describe and its pay are each a call and a count of calls stops purchases before the rule is read. Held
 * for the owner. With no rule, no ways, ways they didn't tick or a figure a purchase rule can't hold, it builds nothing
 * and says why: those are the person's to answer (work#1319 §4), never the builder's.
 */
export function payCard(brief: Brief, tool: BriefTool): { card: BuiltCard } | PayOff {
  const rule = ruleOf({ name: tool.name }, tool.suffix ?? brief.suffix ?? "", brief.rules ?? []);
  const got = purchaseOf(rule, tool.name, brief.pay?.ticked);
  if ("kind" in got) return got;
  if (!brief.pay || !showsWords(brief.pay.currency)) return { kind: "purchase", tool: tool.name, want: got.want };
  const want: PayPurchase = got.want;
  const { mode, ways, ...limits } = want;
  return { card: {
    id: payCardID(brief.agent, tool.name),
    subject: brief.agent,
    domain: "gateway",
    on_exceed: "owner",
    grants: [{ action: tool.name, opens: [{ class: "money" }], purchase: { mode, currency: brief.pay.currency, categories: [...brief.pay.categories], ...limits, ways } }],
    // No total of its own: KIFF adds its count on accept (its rule 4), bound by the openings digest the owner signs.
    aggregates: [],
  } };
}

/**
 * A money write's Cards: a write (not a lookup, a setup read or a pay) whose agreed rule puts a figure on an amount gets
 * the refused and held pair its figures give, as cardsFromRules builds them today (moneyCardsOf, one reading). A rule
 * whose figures give no Card KIFF signs builds none and says why (MoneyUnbuilt): that's the person's figure to change.
 */
export function moneyWriteCards(brief: Brief): Array<{ action: string; cards: MoneyCard[] } | { action: string; unbuilt: MoneyUnbuilt }> {
  const out: Array<{ action: string; cards: MoneyCard[] } | { action: string; unbuilt: MoneyUnbuilt }> = [];
  for (const t of brief.tools) {
    if (t.readOnly || t.setupReads || isCheckoutPay({ name: t.name }) || out.some((m) => fold(m.action) === fold(t.name))) continue;
    const rule = ruleOf({ name: t.name }, t.suffix ?? brief.suffix ?? "", brief.rules ?? []);
    if (!rule?.limits?.some((l) => l.quantity.startsWith("sum("))) continue;
    const built = moneyCardsOf(rule, t.name, brief.agent);
    out.push(typeof built === "string" ? { action: t.name, unbuilt: built } : { action: t.name, cards: built });
  }
  return out;
}

/**
 * The Cards this version builds from the brief: each money write's pair, the money lookups' Card, the reads agreed as
 * asking each time and the writes so agreed on one asking Card, each write's agreed counts, the browser's fill and
 * click Card, and each pay's Card that its answers give, each when the taf has one. A pay still to be answered, or a
 * money write whose figures give no Card, builds none (payCard and moneyWriteCards say why).
 */
export function cardsFor(brief: Brief): Array<BuiltCard | MoneyCard> {
  const writes = moneyWriteCards(brief).flatMap((m) => ("cards" in m ? m.cards : []));
  const pays = brief.tools.filter((t) => isCheckoutPay({ name: t.name })).map((t) => payCard(brief, t)).flatMap((r) => ("card" in r ? [r.card] : []));
  return [...writes, ...[lookupsCard(brief), askingCard(brief), browserActCard(brief), ...pays].filter((c): c is BuiltCard => c !== undefined), ...countWriteCards(brief)];
}

/** A grant as tafs cloud reads it from planque: its id (whose suffix names its tools) and the tools it connects, with planque's marks. */
export interface BriefGrant {
  id: string;
  request: { agent?: string; tools?: Array<{ name?: string; tool?: string; read_only?: boolean; setup_reads?: boolean }> };
}

/**
 * The brief tafs cloud builds a taf's Cards from, read from what it holds and never from Coach's draft: each grant's tools
 * with planque's read-only and setup-read marks and their own grant's suffix; each tool's class as KIFF serves it
 * (`classes`, by the tool's KIFF name, folded), left unset where KIFF served none, so no tool is taken for a lookup or a
 * write by its name; and the rules the owner agreed, as the notice's fields carry them. A tool on two grants is read once.
 */
export function briefOf(agent: string, grants: readonly BriefGrant[], classes: ReadonlyMap<string, string>, rules: readonly AgreedRule[], pay?: Brief["pay"]): Brief {
  const tools: BriefTool[] = [];
  for (const g of grants) {
    const suffix = grantSuffixOf(g.id);
    for (const t of g.request.tools ?? []) {
      const name = (t.name || t.tool || "").trim();
      if (!name || tools.some((x) => fold(x.name) === fold(name))) continue;
      const kiffClass = classes.get(fold(name));
      tools.push({ name, readOnly: t.read_only === true, ...(t.setup_reads ? { setupReads: true } : {}), ...(kiffClass ? { kiffClass } : {}), suffix });
    }
  }
  return { agent, tools, rules, ...(pay ? { pay } : {}) };
}

/**
 * A drafted Card set with the built Cards in place of every grant they cover: the built Cards replace, never sit beside,
 * since KIFF applies every Card that covers a call, and a drafted grant left for a tool the builder covers would be
 * another Card on it (a lookup's leftover reads as shared, the same cause as the Setup Eval's third run). A drafted Card
 * left with no grant goes; a drafted Card over other tools keeps them.
 */
export function withBuilt(drafted: readonly unknown[], built: ReadonlyArray<{ grants: ReadonlyArray<{ action: string }> }>): unknown[] {
  const covered = new Set(built.flatMap((c) => c.grants.map((g) => fold(g.action))));
  const kept = drafted.flatMap((raw) => {
    const card = (raw ?? {}) as { grants?: unknown };
    if (!Array.isArray(card.grants)) return [raw];
    const grants = card.grants.filter((g) => !covered.has(fold((g as { action?: unknown })?.action as string | undefined)));
    if (!grants.length) return [];
    return [grants.length === card.grants.length ? raw : { ...card, grants }];
  });
  return [...kept, ...built];
}

/**
 * The request the phone signs at Approve to make the taf's KIFF draft from the built set (3.2 step 4, way (ii): one
 * signature over the draft and its confirm, `kiff.request.v1`, as Coach's own start does). Its body is tafs cloud's bytes
 * alone: the taf's agent, its name as the owner reads it, and the Cards built. KIFF works out what the draft revises.
 */
export function builtDraftRequest(agent: string, label: string, cards: readonly unknown[], replaces?: { draft: string; version: string }): { id: "draft"; method: "POST"; path: "/v1/me/agent-drafts"; body: { agent_id: string; label: string; cards: unknown[]; replaces?: { draft: string; version: string } } } {
  // A Card of Coach's draft kept beside the built ones comes as KIFF's draft view served it, with KIFF's own words (lines, a
  // grant's gate, class and title): KIFF reads every Card it's sent strictly and refuses those, so they're set aside here, and
  // only here. The checks read the set as served, KIFF's gate included (bench, 20 Dec: every built step read again, KIFF's
  // preview refusing a kept Card's served fields).
  // Coach's waiting draft this set replaces, at the version checked, inside the bytes the phone signs: KIFF moves that draft's
  // claim to the new one, so the taf is made from Coach's draft as before (the owner, item 11, 20 Dec: (2)).
  return { id: "draft", method: "POST", path: "/v1/me/agent-drafts", body: { agent_id: agent, label, cards: cards.map(kiffShownAside), ...(replaces ? { replaces } : {}) } };
}
