/**
 * A paired Chrome's choices, kept with the account (work#604, frame 6; docs/chrome.md "Its choices"): one record per Chrome,
 * read by the extension, the apps, Coach and a run's start, and changed from any of them. They are the Chrome's, for every
 * taf; a taf's own part stays on its Card. Reading the page in front is each person's own (page consent), never here.
 *
 * A Chrome with no record, or one given to other words, hasn't answered: it keeps today's behaviour (Resume after a touch, cookie banners left alone)
 * until the person says yes in Coach or Account › This Chrome. Turning a choice on widens what runs may do there, so it
 * takes the phone's approval key behind its fingerprint; turning one off only narrows, so the session alone does.
 */
import type { CoachStore } from "./coach.js";
import { CONSENT_KEPT_MS } from "./consent.js";

/** The choices, each on or off. A new one starts off for a Chrome that answered before it existed. */
// `ask_no_sale`: the taf's own tabs send Global Privacy Control (`Sec-GPC: 1`, `navigator.globalPrivacyControl`), asking
// each site not to sell or share the person's data. A cookie banner stays the person's to answer, whatever it reads.
export const CHROME_CHOICES = ["ask_no_sale", "go_on_after_you"] as const;
export type ChromeChoice = typeof CHROME_CHOICES[number];
export type Choices = Record<ChromeChoice, boolean>;

/**
 * The words' version the person read; a new version asks again (409 with the current words). "2": the cookie choice's
 * words became "asks the site not to sell or share your data" (GPC), so a yes to "1" isn't carried over.
 */
export const CHROME_CHOICES_VERSION = "2";

/** What a yes in Coach sets, the owner's defaults (work#604, frame 2): asking sites not to sell, and going on after you stop. */
export const CHROME_DEFAULTS: Choices = { ask_no_sale: true, go_on_after_you: true };

/** planque's id for a paired Chrome. */
const CHROME_ID = /^chr_[A-Za-z0-9_-]{1,64}$/;
export function chromeIdOk(id: string): boolean { return CHROME_ID.test(id); }

/**
 * One Chrome's record. `changed_at` moves with every change, and a PUT names the one it read (`after`), so an old
 * signed yes can't be sent again after a later change. `at` and `version` are the last signed yes: only a PUT the
 * phone's approval key signed writes them, so no unsigned call records the person agreeing to words.
 */
interface Kept { choices: Choices; changed_at: string; at?: string; version?: string; rev: number; earlier?: Array<{ choices: Choices; changed_at: string; at?: string; version?: string }> }

function key(tenant: string, chrome: string): string { return `${tenant}#chrome-choices#${chrome}`; }

function choicesOf(v: unknown): Choices | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const out = {} as Choices;
  for (const c of CHROME_CHOICES) out[c] = o[c] === true;
  return out;
}

/** The record kept for one Chrome, or undefined when it hasn't answered. */
export async function chromeChoicesOf(store: CoachStore, tenant: string, chrome: string): Promise<Kept | undefined> {
  const kept = await store.get(key(tenant, chrome)).catch(() => undefined) as Partial<Kept> | undefined;
  const choices = choicesOf(kept?.choices);
  if (!kept || !choices || typeof kept.changed_at !== "string" || typeof kept.rev !== "number") return undefined;
  return { choices, changed_at: kept.changed_at, rev: kept.rev, ...(typeof kept.at === "string" ? { at: kept.at } : {}), ...(typeof kept.version === "string" ? { version: kept.version } : {}),
    ...(Array.isArray(kept.earlier) ? { earlier: kept.earlier } : {}) };
}

/** Whether a record holds a signed yes to the current words: a yes to other words isn't carried over. */
export function answered(kept: Kept | undefined): boolean {
  return !!kept?.at && kept.version === CHROME_CHOICES_VERSION;
}

/** What a Chrome's record answers: its choices and when they were given, or `answered: false` and today's behaviour. */
export function chromeChoicesView(chrome: { chrome_id: string; name: string }, kept: Kept | undefined) {
  const changed = kept ? { changed_at: kept.changed_at } : { changed_at: null };
  return answered(kept)
    ? { chrome_id: chrome.chrome_id, name: chrome.name, answered: true, answered_at: kept!.at, version: CHROME_CHOICES_VERSION, ...changed, choices: kept!.choices }
    : { chrome_id: chrome.chrome_id, name: chrome.name, answered: false, version: CHROME_CHOICES_VERSION, ...changed, choices: { ask_no_sale: false, go_on_after_you: false } };
}

/**
 * Reads a PUT's body: every choice named, as booleans, at the current words. "bad" for a body that isn't that, "stale"
 * for other words.
 */
export function parseChoices(body: Record<string, unknown>): { choices: Choices; after: string | null } | "bad" | "stale" {
  if (body.version !== CHROME_CHOICES_VERSION) return "stale";
  if (body.after !== null && typeof body.after !== "string") return "bad";
  const c = body.choices;
  if (!c || typeof c !== "object" || Array.isArray(c)) return "bad";
  const o = c as Record<string, unknown>;
  if (Object.keys(o).some((k) => !(CHROME_CHOICES as readonly string[]).includes(k))) return "bad";
  if (CHROME_CHOICES.some((k) => typeof o[k] !== "boolean")) return "bad";
  return { choices: choicesOf(o)!, after: body.after as string | null };
}

/** Whether going from `from` to `to` turns any choice on: then it widens, and takes the fingerprint. */
export function widens(from: Choices | undefined, to: Choices): boolean {
  return CHROME_CHOICES.some((c) => to[c] && !(from?.[c] ?? false));
}

/**
 * Keeps the Chrome's new choices over `before`, the record the PUT read, in one conditional write from its revision:
 * undefined, and nothing written, when anything changed it since (so a narrowing racing another change is never
 * overwritten). The ones before stay in the record, as proof of what was given when. A signed change records the yes
 * (`at`, `version`); an unsigned one keeps the last signed yes.
 */
export async function keepChromeChoices(store: CoachStore, tenant: string, chrome: string, before: Kept | undefined, choices: Choices, signed: boolean, now: Date): Promise<Kept | undefined> {
  const { earlier: older, rev: _rev, ...last } = before ?? ({} as Partial<Kept>);
  const earlier = before ? [last as NonNullable<Kept["earlier"]>[number], ...(older ?? [])].slice(0, 20) : [];
  const yes = signed ? { at: now.toISOString(), version: CHROME_CHOICES_VERSION } : { ...(before?.at ? { at: before.at } : {}), ...(before?.version ? { version: before.version } : {}) };
  const from = before?.rev ?? 0;
  const kept: Kept = { choices, changed_at: now.toISOString(), ...yes, rev: from + 1, ...(earlier.length ? { earlier } : {}) };
  return (await store.putAt(key(tenant, chrome), kept, new Date(now.getTime() + CONSENT_KEPT_MS), from)) ? kept : undefined;
}
