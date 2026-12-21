import { createHash } from "node:crypto";
import type { CoachStore } from "../coach.js";
import { canonical } from "../jcs.js";
import { hasOwnWords, wordsIn, type Lang } from "../words/index.js";
import { en, type Words } from "../words/en.js";
import { offerNumbers, PHONE_LINES, PHONE_OFFER_MINUTES, PhoneLineError, type PhoneLines } from "./phone.js";
import { HOLD_EXPIRY_DEFAULT } from "../card-grammar.js";

/**
 * A phone line proposed, signed and claimed (design/2026-12-15-phone-door.md §0 and §0b, steps 1 to 3): Coach proposes
 * a line for a taf from the search, the person confirms the callers' notice and signs the taf's phone Card, and the taf
 * claims the number that Card names. The claim itself is the relay's (phone.ts): KIFF decides it. In these steps it's
 * asked every call; in the one approval (`phoneApproveDraft`) the one claim runs within its Card's bounds.
 *
 * - **The proposal** is tafs cloud's, never Coach's words: the first number the search offered this account for the
 *   line, its month in credits as KIFF prices it, kept for the offer's own 30 minutes. Proposing again replaces it.
 * - **`phone_connect`**, on the taf's doors read while a proposal is live: the notice to confirm first, then the two
 *   connections the account's tafs cloud serves (`phone_number_claim` and `phone_number_release`, named exactly as
 *   KIFF's class table and credit hold name them, one each per account), then the taf's phone Card, drafted here.
 * - **The Card** (these steps' own, never the one approval's) opens money on both tools for this taf alone, asks every call (a count of 0 a calendar day, held for
 *   the owner), and names the one number on `number`, so a claim of any other number is refused by KIFF whatever a
 *   run's words say. The claim's credits are capped at the line's month.
 */

/**
 * Whether phone lines are offered to this account (`TAFS_PHONE_TENANTS`): `on` for every account, or the accounts it's on
 * for, joined with `+` (or `;`). Unset or `off`, no account: the doors secret's phone settings
 * turn the relay on, and this says for whom. Every phone path reads it beside them: Coach's proposal, the search, the
 * steps, the claim and the relay's own calls.
 */
export function phoneLinesOn(tenant?: string): boolean {
  const v = (process.env.TAFS_PHONE_TENANTS ?? "").trim();
  if (v === "on") return true;
  if (!v || v === "off" || !tenant) return false;
  return v.split(/[+;,]/).map((t) => t.trim()).filter(Boolean).includes(tenant);
}

/**
 * Whether a phone line is approved once (`TAFS_PHONE_ONE_APPROVAL`, accounts as `TAFS_PHONE_TENANTS` takes them): one
 * sheet and one signature for the notice, the relay's connections and the line's Cards, then the claim tafs cloud starts.
 * Every other account keeps today's steps.
 */
export function phoneOneApprovalOn(tenant?: string): boolean {
  const v = (process.env.TAFS_PHONE_ONE_APPROVAL ?? "").trim();
  if (v === "on") return true;
  if (!v || v === "off" || !tenant) return false;
  return v.split(/[+;,]/).map((t) => t.trim()).filter(Boolean).includes(tenant);
}

/** The month of a line in credits, as KIFF prices it (cloud's `phone_lines.json`): KIFF refuses a claim naming any other. */
export const PHONE_LINE_CREDITS: Readonly<Record<(typeof PHONE_LINES)[number], number>> = { "CO:local": 2000, "EC:local": 4000, "CO:toll_free": 5000 };

/** The relay's two tools, as KIFF's class table names them: one connection each on the account. */
export const PHONE_CONNECT_TOOLS = ["phone_number_claim", "phone_number_release"] as const;
export type PhoneConnectTool = (typeof PHONE_CONNECT_TOOLS)[number];

/** A line proposed for a taf: what its Card names and the claim sends. */
export interface PhoneProposal {
  number: string;
  country: string;
  type: string;
  credits: number;
  /** When the offer lapses: after it, the search runs again. */
  until: string;
  /** When the person confirmed the callers' notice, for this proposal. */
  notice_confirmed?: string;
  /** The notice's version the one approval confirmed (PHONE_NOTICE_V), with its words in what was signed. */
  notice_v?: number;
}

const proposalKey = (tenant: string, taf: string) => `${tenant}#phone#proposal#${taf}`;

/** The taf's phone Card's id: one per taf, so drafting it again revises the same Card. */
export function phoneCardID(tafID: string): string {
  return `phone-line-${tafID.replace(/^taf-/, "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40)}`;
}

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

/** The person confirmed the callers' notice for the taf's live proposal: kept on it, until it lapses. */
export async function confirmPhoneNotice(store: CoachStore, tenant: string, taf: string, now: Date): Promise<PhoneProposal | undefined> {
  const p = await phoneProposal(store, tenant, taf, now);
  if (!p) return undefined;
  const confirmed = { ...p, notice_confirmed: now.toISOString() };
  await store.put(proposalKey(tenant, taf), confirmed, new Date(p.until));
  return confirmed;
}

/**
 * The one approval confirmed the notice of this version for the taf's live proposal: kept on it, until it lapses. Its
 * time is this approval's, never an earlier press of the step-by-step flow's notice, which confirmed another version.
 */
export async function approvedPhoneNotice(store: CoachStore, tenant: string, taf: string, now: Date): Promise<PhoneProposal | undefined> {
  const p = await phoneProposal(store, tenant, taf, now);
  if (!p) return undefined;
  const approved = { ...p, notice_confirmed: now.toISOString(), notice_v: PHONE_NOTICE_V };
  await store.put(proposalKey(tenant, taf), approved, new Date(p.until));
  return approved;
}

/** Where a proposal's claim is kept once started: its number and offer, so a line proposed again is claimed afresh. */
export function phoneClaimKey(tenant: string, taf: string, p: Pick<PhoneProposal, "number" | "until">): string {
  return `${tenant}#phone#claimrun#${taf}#${p.number}#${p.until}`;
}

/** The taf's phone Card, as tafs cloud drafts it for the person to sign, never Coach. */
export function phoneCardDraft(taf: { id: string; name: string; kiffAgent: string }, p: PhoneProposal): { agent_id: string; label: string; cards: unknown[] } {
  return {
    agent_id: taf.kiffAgent,
    label: taf.name,
    cards: [{
      id: phoneCardID(taf.id), subject: taf.kiffAgent, domain: "gateway", on_exceed: "owner", hold_expiry: HOLD_EXPIRY_DEFAULT,
      grants: [
        { action: "phone_number_claim", opens: [{ class: "money" }], resources: { parameter: "number", values: [p.number] },
          per_action_max: [{ quantity: "sum(credits)", max: p.credits }] },
        { action: "phone_number_release", opens: [{ class: "money" }], resources: { parameter: "number", values: [p.number] } },
      ],
      aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }],
    }],
  };
}

/** The callers' notice's version, signed with its words: 2 is the notice the one approval confirms. */
export const PHONE_NOTICE_V = 2;

/**
 * The one approval's claim Card's id: never the step-by-step flow's (`phoneCardID`), so a Card signed in that flow is
 * never read as the one approval's signature, which also confirmed the callers' notice.
 */
export function phoneClaimCardID(tafID: string): string {
  return `phone-claim-${tafID.replace(/^taf-/, "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40)}`;
}

/** The taf's release Card's id: release has its own Card, asked every call, which the claim Card never opens. */
export function phoneReleaseCardID(tafID: string): string {
  return `phone-release-${tafID.replace(/^taf-/, "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 40)}`;
}

/**
 * The line's two Cards for the one approval. The claim Card allows one claim of the named number, within the month's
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
        // per the number: KIFF refuses a lifetime count on a write with no per (lifetimeCapOnWrite); the number is pinned,
        // so it is still the one claim.
        aggregates: [{ quantity: "count", limit: 1, window: "lifetime", per: "number" }] },
      { id: phoneReleaseCardID(taf.id), subject: taf.kiffAgent, domain: "gateway", on_exceed: "owner", hold_expiry: HOLD_EXPIRY_DEFAULT,
        grants: [{ action: "phone_number_release", opens: [{ class: "money" }], resources: number }],
        aggregates: [{ quantity: "count", limit: 0, window: "calendar_day" }] },
    ],
  };
}

/** The relay's connections the account doesn't have at this server yet, as KIFF's control batch takes them. */
function relayConnections(url: string, there: ReadonlyArray<{ name: string; url?: string }>): unknown[] {
  return PHONE_CONNECT_TOOLS.filter((t) => !there.some((c) => c.name === t && c.url === url)).map((t) => ({
    name: t, url, tool: t, mode: "verify", audience: url, control: true, idempotency_argument: "op", resource_argument: "number",
    ...(t === "phone_number_claim" ? { amount_argument: "credits", amount_unit: "credits" } : {}),
  }));
}

/** The digest of the notice as shown: the sha256 of the JCS of `{lang, text, v}`. */
export function phoneNoticeDigest(notice: { text: string; v: number; lang: string }): string {
  return createHash("sha256").update(canonical({ lang: notice.lang, text: notice.text, v: notice.v }), "utf8").digest("hex");
}

/** `phone_connect`'s one step: everything the person agrees to, on one sheet, signed once. */
export interface PhoneApproveStep {
  step: "approve";
  words: { title: string; intro: string; claim_button: string };
  line: { number: string; last4: string; country: string; type: string; credits: number; until: string };
  notice: { text: string; v: number; lang: string };
  lines: string[];
  connect?: { connections: unknown[] };
  draft: { agent_id: string; label: string; cards: unknown[] };
  /**
   * What the one signature covers: KIFF's batch with the draft and the notice beside it, sent as `method` to `path` at
   * KIFF's gateway with `request` as the body, byte for byte (RFC 8785 JCS), and `digest` its sha256, as the device's
   * approval header signs a body.
   */
  sign: { method: "POST"; path: "/v1/connections/batch"; request: string; digest: string };
}

/**
 * The one approval for a taf's proposed line: the callers' notice in full, the line, the Cards' lines, the batch for the
 * relay's tools the account lacks at this server, and the Cards, with what the phone signs once over all of them. The
 * notice's words and version are inside what is signed, so the record shows which words were agreed.
 */
export function phoneApproveStep(taf: { id: string; name: string; kiffAgent: string }, url: string, there: ReadonlyArray<{ name: string; url?: string }>, p: PhoneProposal, lang: Lang,
  kiff: { contract_digest?: string; openings_digest?: string } = {}, w: PhoneConnectWords = wordsIn(lang)): PhoneApproveStep {
  const connections = relayConnections(url, there);
  // KIFF's digests from its preview of this batch and draft: at the batch KIFF words them again and refuses any change.
  const draft = { ...phoneApproveDraft(taf, p), ...(kiff.openings_digest ? { openings_digest: kiff.openings_digest } : {}), ...(kiff.contract_digest ? { contract_digest: kiff.contract_digest } : {}) };
  // The notice records the language its text is in: a language with no phone words of its own shows English, and that's
  // what the person signs.
  const notice = { text: w.pl_one_notice, v: PHONE_NOTICE_V, lang: hasOwnWords(lang, "pl_one_notice") ? lang : "en" };
  // The notice's words reach KIFF as their digest beside their version: the app shows `notice` and recomputes it.
  const request = canonical({ connections, draft, notice: { v: notice.v, digest: phoneNoticeDigest(notice) } });
  return {
    step: "approve",
    words: { title: w.pl_title(taf.name), intro: w.pl_one_intro(p.credits, taf.name), claim_button: w.pl_claim_button },
    line: { number: p.number, last4: p.number.slice(-4), country: p.country, type: p.type, credits: p.credits, until: p.until },
    notice,
    lines: [w.pl_one_claim(taf.name, p.credits), w.pl_release],
    ...(connections.length ? { connect: { connections } } : {}),
    draft,
    sign: { method: "POST", path: "/v1/connections/batch", request, digest: createHash("sha256").update(request, "utf8").digest("hex") },
  };
}

type PhoneConnectWords = Pick<Words, "pl_title" | "pl_intro" | "pl_notice" | "pl_claim" | "pl_release" | "pl_confirm" | "pl_claim_button" | "pl_one_intro" | "pl_one_notice" | "pl_one_claim" | "pl_claim_failed">;

/**
 * What a taf with a live proposal still needs before its claim (`phone_connect`, docs/doors.md): the notice while it
 * isn't confirmed; then `connect`, the batch for the tools the account doesn't have at this server yet; then `card`
 * names the Card to draft, unless KIFF holds it in force; then nothing but `claim`, the step that starts the claim.
 */
export function phoneLineConnect(taf: { id: string; name: string }, url: string, there: ReadonlyArray<{ name: string; url?: string }>, p: PhoneProposal, w: PhoneConnectWords = en):
  { words: { title: string; intro: string; confirm: string; claim: string }; line: { number: string; country: string; type: string; credits: number; until: string }; notice?: string; connect?: { body: { connections: unknown[] }; lines: string[] }; card?: true } {
  const words = { title: w.pl_title(taf.name), intro: w.pl_intro(p.credits), confirm: w.pl_confirm, claim: w.pl_claim_button };
  const line = { number: p.number, country: p.country, type: p.type, credits: p.credits, until: p.until };
  if (!p.notice_confirmed) return { words, line, notice: w.pl_notice };
  const missing = PHONE_CONNECT_TOOLS.filter((t) => !there.some((c) => c.name === t && c.url === url));
  if (missing.length) {
    return {
      words, line,
      connect: {
        body: { connections: missing.map((t) => ({
          name: t, url, tool: t, mode: "verify", audience: url, control: true, idempotency_argument: "op", resource_argument: "number",
          ...(t === "phone_number_claim" ? { amount_argument: "credits", amount_unit: "credits" } : {}),
        })) },
        lines: missing.map((t) => (t === "phone_number_claim" ? w.pl_claim : w.pl_release)),
      },
    };
  }
  return { words, line, card: true };
}
