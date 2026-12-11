/**
 * The hosted browser's choice, kept by tafs cloud with the account (docs/chrome.md "The hosted browser's choice"): one
 * record per account, beside each paired Chrome's (chrome-choices.ts), with the same words and version, asked up front
 * where the Chrome's is. The hosted browser is no paired Chrome, so a yes to "this Chrome" never covers it.
 *
 * `ask_no_sale`: the hosted browser's tabs for this account's tafs send Global Privacy Control (`Sec-GPC: 1`,
 * `navigator.globalPrivacyControl`), asking each site not to sell or share the person's data. planque reads it with its
 * own key before a hosted session starts (GET /v1/planque/gpc/{tenant}), and sends the signal only with a signed yes to
 * the current words. A cookie banner stays the person's to answer, whatever it reads.
 *
 * Turning it on widens what the account's runs do, so it takes the phone's approval key behind its fingerprint and
 * someone who manages the account's tafs; turning it off only narrows, so anyone's session does.
 */
import type { CoachStore } from "./coach.js";
import { CHROME_CHOICES_VERSION } from "./chrome-choices.js";
import { CONSENT_KEPT_MS } from "./consent.js";

export const HOSTED_CHOICES = ["ask_no_sale"] as const;
export type HostedChoice = typeof HOSTED_CHOICES[number];
export type HostedChoices = Record<HostedChoice, boolean>;

/** The same words, so the same version: a new version of the Chrome's words asks here again too. */
export const HOSTED_CHOICES_VERSION = CHROME_CHOICES_VERSION;

/** The record: as a Chrome's (chrome-choices.ts `Kept`), `changed_at` moves with every change, `at` and `version` are the last signed yes. */
interface Kept { choices: HostedChoices; changed_at: string; at?: string; version?: string; rev: number; earlier?: Array<{ choices: HostedChoices; changed_at: string; at?: string; version?: string }> }

function key(tenant: string): string { return `${tenant}#hosted-choices`; }

function choicesOf(v: unknown): HostedChoices | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const out = {} as HostedChoices;
  for (const c of HOSTED_CHOICES) out[c] = o[c] === true;
  return out;
}

/** The account's record, or undefined when nobody has answered. */
export async function hostedChoicesOf(store: CoachStore, tenant: string): Promise<Kept | undefined> {
  const kept = await store.get(key(tenant)).catch(() => undefined) as Partial<Kept> | undefined;
  const choices = choicesOf(kept?.choices);
  if (!kept || !choices || typeof kept.changed_at !== "string" || typeof kept.rev !== "number") return undefined;
  return { choices, changed_at: kept.changed_at, rev: kept.rev, ...(typeof kept.at === "string" ? { at: kept.at } : {}), ...(typeof kept.version === "string" ? { version: kept.version } : {}),
    ...(Array.isArray(kept.earlier) ? { earlier: kept.earlier } : {}) };
}

/** Whether the record holds a signed yes to the current words. */
export function hostedAnswered(kept: Kept | undefined): boolean {
  return !!kept?.at && kept.version === HOSTED_CHOICES_VERSION;
}

/** Whether planque sends Global Privacy Control in this account's hosted tabs: a signed yes to the current words, with the choice on. */
export function hostedSendsGPC(kept: Kept | undefined): boolean {
  return hostedAnswered(kept) && kept!.choices.ask_no_sale;
}

/** What the record answers: its choice and when it was given, or `answered: false` and nothing sent. */
export function hostedChoicesView(kept: Kept | undefined) {
  const changed = kept ? { changed_at: kept.changed_at } : { changed_at: null };
  return hostedAnswered(kept)
    ? { answered: true, answered_at: kept!.at, version: HOSTED_CHOICES_VERSION, ...changed, choices: kept!.choices }
    : { answered: false, version: HOSTED_CHOICES_VERSION, ...changed, choices: { ask_no_sale: false } };
}

/** A PUT's body: every choice named, as booleans, at the current words. "bad" for anything else, "stale" for other words. */
export function parseHostedChoices(body: Record<string, unknown>): { choices: HostedChoices; after: string | null } | "bad" | "stale" {
  if (body.version !== HOSTED_CHOICES_VERSION) return "stale";
  if (body.after !== null && typeof body.after !== "string") return "bad";
  const c = body.choices;
  if (!c || typeof c !== "object" || Array.isArray(c)) return "bad";
  const o = c as Record<string, unknown>;
  if (Object.keys(o).some((k) => !(HOSTED_CHOICES as readonly string[]).includes(k))) return "bad";
  if (HOSTED_CHOICES.some((k) => typeof o[k] !== "boolean")) return "bad";
  return { choices: choicesOf(o)!, after: body.after as string | null };
}

/** Whether going from `from` to `to` turns the choice on: then it widens, and takes the fingerprint. */
export function hostedWidens(from: HostedChoices | undefined, to: HostedChoices): boolean {
  return HOSTED_CHOICES.some((c) => to[c] && !(from?.[c] ?? false));
}

/**
 * Keeps the new choice over `before`, the record the PUT read, in one conditional write from its revision: undefined,
 * and nothing written, when anything changed it since. A signed change records the yes; an unsigned one keeps the last.
 */
export async function keepHostedChoices(store: CoachStore, tenant: string, before: Kept | undefined, choices: HostedChoices, signed: boolean, now: Date): Promise<Kept | undefined> {
  const { earlier: older, rev: _rev, ...last } = before ?? ({} as Partial<Kept>);
  const earlier = before ? [last as NonNullable<Kept["earlier"]>[number], ...(older ?? [])].slice(0, 20) : [];
  const yes = signed ? { at: now.toISOString(), version: HOSTED_CHOICES_VERSION } : { ...(before?.at ? { at: before.at } : {}), ...(before?.version ? { version: before.version } : {}) };
  const from = before?.rev ?? 0;
  const kept: Kept = { choices, changed_at: now.toISOString(), ...yes, rev: from + 1, ...(earlier.length ? { earlier } : {}) };
  return (await store.putAt(key(tenant), kept, new Date(now.getTime() + CONSENT_KEPT_MS), from)) ? kept : undefined;
}
