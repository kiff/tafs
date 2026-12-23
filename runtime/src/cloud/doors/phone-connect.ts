import type { CoachStore } from "../coach.js";
import { HOLD_EXPIRY_DEFAULT } from "../card-grammar.js";
import { canonical } from "../jcs.js";
import { isKiffsGuard } from "../rules.js";
import { offerNumbers, PHONE_LINES, PHONE_OFFER_MINUTES, PhoneLineError, type PhoneLines } from "./phone.js";

/**
 * A phone line proposed, approved and claimed (design/2026-12-15-phone-door.md): Coach proposes a line for a taf from the
 * search and drafts the line's Cards exactly as tafs cloud answered them, the person approves that draft on the one card in
 * the chat, and tafs cloud then starts the one claim the signed Card names. The claim itself is the relay's (phone.ts), and
 * KIFF decides it.
 *
 * - **The proposal** is tafs cloud's, never Coach's words: the first number the search offered this account for the
 *   line, its month in credits as KIFF prices it, kept for the offer's own 30 minutes. Proposing again replaces it.
 * - **The Cards** are one for the claim (this number, once, within the month's credits, until the offer lapses) and one for
 *   the release, asked every time. A draft that holds a phone Card is signed only when every term of it is the live
 *   proposal's (`asProposed`), so no word of a run can put another number or price under the person's yes.
 * - **The relay's two tools** are connected by tafs cloud after the yes (`relayConnections`), before the claim starts.
 */

/**
 * Whether phone lines are offered to this account (`TAFS_PHONE_TENANTS`): `on` for every account, or the accounts it's on
 * for, joined with `+` (or `;`). Unset or `off`, no account: the doors secret's phone settings
 * turn the relay on, and this says for whom. Every phone path reads it beside them: Coach's proposal, the search, the
 * approval, the claim and the relay's own calls.
 */
export function phoneLinesOn(tenant?: string): boolean {
  const v = (process.env.TAFS_PHONE_TENANTS ?? "").trim();
  if (v === "on") return true;
  if (!v || v === "off" || !tenant) return false;
  return v.split(/[+;,]/).map((t) => t.trim()).filter(Boolean).includes(tenant);
}

/** The month of a line in credits, as KIFF prices it (cloud's `phone_lines.json`): KIFF refuses a claim naming any other. */
export const PHONE_LINE_CREDITS: Readonly<Record<(typeof PHONE_LINES)[number], number>> = { "CO:local": 2000, "EC:local": 4000, "CO:toll_free": 5000 };

/** The relay's two tools, as KIFF's class table names them: one connection each on the account. */
export const PHONE_CONNECT_TOOLS = ["phone_number_claim", "phone_number_release"] as const;

/** A line proposed for a taf: what its Card names and the claim sends. */
export interface PhoneProposal {
  number: string;
  country: string;
  type: string;
  credits: number;
  /** When the offer lapses: after it, the search runs again. */
  until: string;
}

const proposalKey = (tenant: string, taf: string) => `${tenant}#phone#proposal#${taf}`;

/**
 * Proposes a line for a taf: the search's first number for it, its month in credits, kept as the offer is. Refused for a
 * line KIFF doesn't price; an empty search proposes nothing.
 */
export async function proposePhoneLine(cfg: { lines: PhoneLines; store: CoachStore; now: () => Date }, tenant: string, taf: string, country: string, type: string): Promise<PhoneProposal | undefined> {
  const line = `${country}:${type}` as (typeof PHONE_LINES)[number];
  const credits = PHONE_LINE_CREDITS[line];
  if (credits === undefined) throw new PhoneLineError("refused", `KIFF has no phone line for a ${type} number in ${country}`);
  const [number] = await offerNumbers(cfg, tenant, country, type);
  if (!number) return undefined;
  const until = new Date(cfg.now().getTime() + PHONE_OFFER_MINUTES * 60_000);
  const proposal: PhoneProposal = { number, country, type, credits, until: until.toISOString() };
  await cfg.store.put(proposalKey(tenant, taf), proposal, until);
  return proposal;
}

/** The taf's live proposal, or nothing once its offer lapsed. */
export async function phoneProposal(store: CoachStore, tenant: string, taf: string, now: Date): Promise<PhoneProposal | undefined> {
  const p = (await store.get(proposalKey(tenant, taf))) as PhoneProposal | undefined;
  return p && Date.parse(p.until) > now.getTime() ? p : undefined;
}

/** Where a proposal's claim is kept once started: its number and offer, so a line proposed again is claimed afresh. */
export function phoneClaimKey(tenant: string, taf: string, p: Pick<PhoneProposal, "number" | "until">): string {
  return `${tenant}#phone#claimrun#${taf}#${p.number}#${p.until}`;
}

/** What an approved line's claim has come to: under way, with the card's line; the taf's number; or why it didn't go through. */
export type LineClaim = { state: "claiming"; note: string } | { state: "in" } | { state: "failed"; answer: `failed: ${string}`; note: string };

/** The number a line's claim Card names and when its offer lapses, read from the draft; nothing for a draft with no such Card. */
export function signedClaim(draft: { cards?: unknown[] }): { number: string; until: string } | undefined {
  for (const card of (draft.cards ?? []).map(record)) {
    const claim = list(card.grants).map(record).find((g) => g.action === "phone_number_claim");
    const [number] = list(record(claim?.resources).values);
    const until = Date.parse(String(card.valid_until));
    if (typeof number === "string" && !Number.isNaN(until)) return { number, until: new Date(until).toISOString() };
  }
  return undefined;
}

/** The taf's claim Card's id: one per taf, so a line proposed again revises the same Card. */
export function phoneClaimCardID(tafID: string): string {
  return `phone-claim-${tafID.replace(/^taf-/, "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40)}`;
}

/** The taf's release Card's id: release has its own Card, asked every call, which the claim Card never opens. */
export function phoneReleaseCardID(tafID: string): string {
  return `phone-release-${tafID.replace(/^taf-/, "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40)}`;
}

/**
 * The line's two Cards, as Coach drafts them and the person signs them. The claim Card allows one claim of the named number, within the month's
 * credits, over its whole life (`lifetime`, which never resets), and ends when the offer lapses (`valid_until`): past
 * either, the owner is asked, so a claim that failed and runs again asks. Its count is the owner's, never KIFF's guard.
 * Release is on its own Card, asked every call, until a Card can hold a count per grant.
 */
export function phoneApproveDraft(taf: { id: string; name: string; kiffAgent: string }, p: PhoneProposal): { agent_id: string; label: string; cards: unknown[] } {
  const number = { parameter: "number", values: [p.number] };
  return {
    agent_id: taf.kiffAgent,
    label: taf.name,
    cards: [
      { id: phoneClaimCardID(taf.id), subject: taf.kiffAgent, domain: "gateway", on_exceed: "owner", hold_expiry: HOLD_EXPIRY_DEFAULT, valid_until: p.until,
        // within: the owner signs that the claim runs on its own within the Card's two bounds (KIFF's BoundedMoney: the
        // month's credits on the call, and the one claim over its life). A money opening without it asks every call.
        grants: [{ action: "phone_number_claim", opens: [{ class: "money", within: true }], resources: number, per_action_max: [{ quantity: "sum(credits)", max: p.credits }] }],
        // One claim in the Card's whole life. Counted by the number it would bound no money as a whole, and KIFF would ask again.
        aggregates: [{ quantity: "count", limit: 1, window: "lifetime" }] },
      { id: phoneReleaseCardID(taf.id), subject: taf.kiffAgent, domain: "gateway", on_exceed: "owner", hold_expiry: HOLD_EXPIRY_DEFAULT,
        grants: [{ action: "phone_number_release", opens: [{ class: "money" }], resources: number }],
        aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] },
    ],
  };
}

/** The relay's connections the account doesn't have at this server yet, as KIFF's control batch takes them. */
export function relayConnections(url: string, there: ReadonlyArray<{ name: string; url?: string }>): unknown[] {
  return PHONE_CONNECT_TOOLS.filter((t) => !there.some((c) => c.name === t && c.url === url)).map((t) => ({
    name: t, url, tool: t, mode: "verify", audience: url, control: true, idempotency_argument: "op", resource_argument: "number",
    ...(t === "phone_number_claim" ? { amount_argument: "credits", amount_unit: "credits" } : {}),
  }));
}

/**
 * Whether a draft is a phone line's: one of its Cards names a phone tool. It's then signed only as tafs cloud proposed it
 * (`asProposed`), whatever else the draft holds.
 */
export function isPhoneLine(draft: { cards?: unknown[] } | undefined): boolean {
  return (draft?.cards ?? []).some((c) => list(record(c).grants).some((g) => PHONE_CONNECT_TOOLS.some((t) => t === record(g).action)));
}

/**
 * Whether a draft is exactly the line proposed: this taf's agent, the line's two Cards and nothing else, each term equal. A
 * term is what KIFF enforces (kiff/cloud contract.Card); what KIFF writes beside one for the person to read (a title, a
 * class) is none. KIFF's own ceiling, exactly as KIFF marks it, is KIFF's to place, and only narrows.
 */
export function asProposed(draft: { agent: string; cards?: unknown[]; retires?: boolean; job?: unknown }, taf: { id: string; name: string; kiffAgent: string }, p: PhoneProposal): boolean {
  const terms = (cards: unknown[]) => canonical(cards.map(cardTerms).sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1)));
  return draft.agent === taf.kiffAgent && !draft.retires && !draft.job && terms(draft.cards ?? []) === terms(phoneApproveDraft(taf, p).cards);
}

const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** The terms of a Card, of what it grants and of its totals, by KIFF's names for them (contract.Card's fields). */
const CARD_TERMS = ["id", "subject", "subjects", "domain", "environment", "valid_from", "valid_until", "location", "revoked_at", "on_exceed", "hold_expiry"];
const GRANT_TERMS = ["action", "entity_states", "resources", "next_steps", "opens", "purchase", "kind", "kind_from"];
const CAP_TERMS = ["quantity", "max"];
const TOTAL_TERMS = ["quantity", "limit", "window", "measure", "per", "actions", "origin"];

const pick = (v: unknown, names: readonly string[]) => Object.fromEntries(names.map((n) => [n, record(v)[n]] as const).filter(([, x]) => x !== undefined && x !== null));

function cardTerms(raw: unknown): Record<string, unknown> {
  const card = pick(raw, CARD_TERMS);
  const until = Date.parse(String(card.valid_until));
  return {
    ...card, ...(Number.isNaN(until) ? {} : { valid_until: new Date(until).toISOString() }),
    grants: list(record(raw).grants).map((g) => ({ ...pick(g, GRANT_TERMS), per_action_max: list(record(g).per_action_max).map((c) => pick(c, CAP_TERMS)) })),
    aggregates: list(record(raw).aggregates).filter((a) => !isKiffsGuard(a)).map((a) => pick(a, TOTAL_TERMS)),
  };
}
