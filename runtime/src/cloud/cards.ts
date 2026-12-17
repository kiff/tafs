/**
 * The one Card builder (task force 3.2; design: work#1319, Coach's side work#1318). tafs cloud builds a taf's Cards from
 * its brief, facts that someone other than the model decided, never from Coach's draft. This first version builds one
 * case, the money lookups' Card, beside today's path: the precheck still runs, and Coach still drafts, until the drafting
 * switch (work#1319 §7 step 4). Its golden test holds it to the Card the precheck prescribes (moneyLookupsOff).
 */
import { KIFF_COUNT_A_DAY } from "./rules.js";

/** One of the taf's tools, as its grants list it, with KIFF's class for it (never read from its name). */
export interface BriefTool {
  /** The tool's name as planque lists it for this taf's grant, letter for letter. */
  name: string;
  /** planque's mark: the tool only reads. */
  readOnly: boolean;
  /** KIFF's served class for the tool: read, write, irreversible, delete or money. Unset when KIFF hasn't served one. */
  kiffClass?: string;
}

export interface Brief {
  /** The taf's KIFF agent, each Card's subject. */
  agent: string;
  tools: readonly BriefTool[];
}

export interface BuiltGrant { action: string; opens: Array<{ class: string }> }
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
 * nothing else with no cap, KIFF's own count its only total (never shown to the owner), and held for the owner, since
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
    aggregates: [{ quantity: "count", limit: KIFF_COUNT_A_DAY, window: "calendar_day", origin: "guard" }],
  };
}

/** The Cards this version builds from the brief: the money lookups' Card, when the taf has a lookup. */
export function cardsFor(brief: Brief): BuiltCard[] {
  const lookups = lookupsCard(brief);
  return lookups ? [lookups] : [];
}
