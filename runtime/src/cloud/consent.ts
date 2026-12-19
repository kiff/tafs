/**
 * The AI-data consent (docs/accounts.md, "Your data and the AI"): before anything a person writes reaches the
 * model, they allow it, once, on a screen that names the provider, what's sent and what never is. tafs cloud keeps
 * the answer per person and refuses every route that would start a model turn for them until it's given
 * (`ai_consent_required`). The apps only draw the words and send the answer. A new `AI_CONSENT_VERSION` (the words
 * changed in substance) asks again.
 */
import { type AISource, AgentsError } from "./agents.js";
import type { CoachStore } from "./coach.js";
import { type Lang, wordsIn } from "./words/index.js";

/**
 * The consent's version: raised when what's sent, or to whom, changes, so everyone is asked again. "2": the words name
 * Claude's maker and point to the subprocessors page for who runs it (Anthropic, or Amazon Web Services, Google Cloud or
 * Microsoft Azure, one at a time) and where, deleting it within 30 days unless it's flagged or the law requires keeping
 * it. Moving between providers already on that list
 * is a configuration change, not a new consent; adding a provider to the list, or changing these words, raises it.
 */
export const AI_CONSENT_VERSION = "5";

/**
 * The versions a yes still lets through: "5" names what connected apps return to Coach for the reads the person
 * approves, which each read already asked them for, so a yes at "4" means what "5" says; "4" names the text and
 * pictures of websites a taf or Coach opens; "3" named
 * the pictures alone, though the text was read then too, so a yes at "3" means what "4" says. A yes at "2" keeps every
 * taf working as it did: the person is shown what's new once, and Not now keeps their yes where it was (its words:
 * "tafs keep working without them"). Only "3" and "4" let a browser connection take pictures.
 */
const STILL_GIVEN: ReadonlySet<string> = new Set(["2", "3", "4", AI_CONSENT_VERSION]);

/**
 * The versions whose yes named pictures of websites: 3, the first to. A later version that still names them joins it, so
 * a yes at 3 keeps allowing pictures after the next version ships.
 */
const PICTURES_GIVEN: ReadonlySet<string> = new Set(["3", "4", AI_CONSENT_VERSION]);

/** Whether a yes lets a browser connection send the AI pictures of websites (planque's `look`). */
export function allowsPictures(consent: AIConsent | undefined): boolean {
  return consent !== undefined && PICTURES_GIVEN.has(consent.version);
}

/** Kept for the account's life (the store's records expire; this one far off). */
/** How long a consent record is kept from its last change (tafs Privacy: 10 years). */
export const CONSENT_KEPT_MS = 10 * 365 * 24 * 3600_000;

/** Where one person's answer is kept. */
export const aiConsentKey = (tenant: string, subject: string) => `${tenant}#ai-consent#${subject}`;
/**
 * A person's Not now on what's new, apart from their consent record: only this route writes it, so it never races the
 * yes or a withdrawal (a whole-record write could put back the yes a withdrawal just ended), and never moves the record's
 * own expiry.
 */
export const upgradeSeenKey = (tenant: string, subject: string) => `${tenant}#ai-consent-upgrade-seen#${subject}`;

/** One person's consent, as kept. */
export interface AIConsent {
  at: string;
  version: string;
  /** The version whose what's new the person answered Not now (markUpgradeSeen): it isn't shown again for that version. */
  upgrade_seen?: string;
}

/**
 * What's kept: the consent now, and each one given before it with when it was withdrawn. A withdrawal never deletes
 * the record, so tafs cloud can still show who allowed what, for which version, and from when to when.
 */
interface Kept extends Partial<AIConsent> { withdrawn_at?: string; earlier?: Array<AIConsent & { withdrawn_at?: string }> }

/** At most this many earlier windows are kept per person: the newest. */
const EARLIER_KEPT = 50;

/** What the apps draw: whether it's given for this version, and the words in the person's language. */
export interface AIConsentView {
  given: boolean;
  at?: string;
  /** The version an Allow answers: always the current one. */
  version: string;
  /** The version the yes was given to, when it's an earlier one that still lets tafs work. */
  given_version?: string;
  /** The lines the yes agreed to, or, with none given, the current ones. */
  words: { title: string; lines: string[]; allow: string; not_now: string; withdraw: string; given: string };
  /**
   * For a yes at an earlier version: what's new, shown once with Allow (answering `version`) and Not now (keeping the
   * yes as it is), and the current version's lines. Apps that don't draw it show the yes as given, as before.
   */
  upgrade?: { whats_new: string; lines: string[] };
}

/** The person's consent for the current version, or undefined: none, withdrawn, or given to an older version. */
export async function aiConsentOf(store: CoachStore | undefined, tenant: string, subject: string): Promise<AIConsent | undefined> {
  if (!store) return undefined;
  const [kept, seen] = await Promise.all([
    store.get(aiConsentKey(tenant, subject)).catch(() => undefined) as Promise<Kept | undefined>,
    store.get(upgradeSeenKey(tenant, subject)).catch(() => undefined) as Promise<{ version?: unknown } | undefined>,
  ]);
  return kept && !kept.withdrawn_at && typeof kept.version === "string" && STILL_GIVEN.has(kept.version) && typeof kept.at === "string"
    ? { at: kept.at, version: kept.version, ...(typeof seen?.version === "string" ? { upgrade_seen: seen.version } : {}) } : undefined;
}

/**
 * The consent's "Right now" line: the company kiff/agents runs turns on now, from kiff/agents itself, so it can't name
 * another. None when it wasn't read, when a run may go to either of two (a fallback), or for a source with no line.
 * Naming it is a fact the setting supplies, not new words: no version change.
 */
export function aiSourceLine(src: AISource | undefined, lang: Lang): string | undefined {
  if (!src || src.fallback) return undefined;
  const w = wordsIn(lang);
  if (src.source === "bedrock" && src.geo === "eu") return w.ai_consent_now_bedrock;
  if (src.source === "anthropic") return w.ai_consent_now_anthropic;
  return undefined;
}

/**
 * The lines a yes at `version` agreed to, as they were written then: each earlier version still given keeps its own, so a
 * person is never shown another version's words as what they said yes to.
 */
function linesOf(w: ReturnType<typeof wordsIn>, version: string): readonly string[] {
  if (version === "2") return w.ai_consent_lines_v2;
  if (version === "3") return w.ai_consent_lines_v3;
  if (version === "4") return w.ai_consent_lines_v4;
  return w.ai_consent_lines;
}

/**
 * What's new for a yes at an earlier `version`, from where it was: "2" never named pictures, "3" named them alone, and
 * neither named Coach's approved reads, which "4" didn't either: each earlier step's note, then the next one's.
 */
function whatsNewOf(w: ReturnType<typeof wordsIn>, version: string): string {
  if (version === "4") return w.ai_consent_whats_new_v4;
  return `${version === "2" ? w.ai_consent_whats_new : w.ai_consent_whats_new_v3} ${w.ai_consent_whats_new_v4}`;
}

/** What the apps draw. `now`, the "Right now" line (aiSourceLine), goes under the second line, which names who runs it. */
export function aiConsentView(consent: AIConsent | undefined, lang: Lang, now?: string): AIConsentView {
  const w = wordsIn(lang);
  const withNow = (l: readonly string[]) => {
    const lines = [...l];
    if (now) lines.splice(2, 0, now);
    return lines;
  };
  const earlier = consent && consent.version !== AI_CONSENT_VERSION;
  // What's new is shown until the person answers it: Allow moves the yes, Not now is kept for this version.
  const shownNew = earlier && consent.upgrade_seen !== AI_CONSENT_VERSION;
  return {
    given: consent !== undefined,
    ...(consent ? { at: consent.at } : {}),
    version: AI_CONSENT_VERSION,
    ...(earlier ? { given_version: consent.version } : {}),
    words: { title: w.ai_consent_title, lines: withNow(earlier ? linesOf(w, consent.version) : w.ai_consent_lines), allow: w.ai_consent_allow,
      not_now: w.ai_consent_not_now, withdraw: w.ai_consent_withdraw, given: w.ai_consent_given },
    ...(shownNew ? { upgrade: { whats_new: whatsNewOf(w, consent.version), lines: withNow(w.ai_consent_lines) } } : {}),
  };
}

/** Records the person's yes to `version`; a version that isn't the current one is refused, so an old screen can't say yes. */
export async function giveAIConsent(store: CoachStore, tenant: string, subject: string, version: unknown, now: Date): Promise<AIConsent | "stale"> {
  if (version !== AI_CONSENT_VERSION) return "stale";
  const consent = { at: now.toISOString(), version: AI_CONSENT_VERSION };
  const kept = await read(store, tenant, subject);
  await store.put(aiConsentKey(tenant, subject), { ...consent, earlier: history(kept) }, new Date(now.getTime() + CONSENT_KEPT_MS));
  return consent;
}

/**
 * Keeps the person's Not now on what's new for `version`, on its own key (upgradeSeenKey), so no device shows it
 * again: the yes at its earlier version stands as it was, untouched. A version that isn't the current one is
 * refused, so an old screen's Not now never hides a newer what's new. With no yes still given, or one at the current
 * version, there's nothing new to answer, and nothing is kept.
 */
export async function markUpgradeSeen(store: CoachStore, tenant: string, subject: string, version: unknown, now: Date): Promise<"stale" | "kept" | "none"> {
  if (version !== AI_CONSENT_VERSION) return "stale";
  const given = await aiConsentOf(store, tenant, subject);
  if (!given || given.version === AI_CONSENT_VERSION) return "none";
  if (given.upgrade_seen === AI_CONSENT_VERSION) return "kept";
  await store.put(upgradeSeenKey(tenant, subject), { version: AI_CONSENT_VERSION, at: now.toISOString() }, new Date(now.getTime() + CONSENT_KEPT_MS));
  return "kept";
}

/** Withdraws it: from now on, nothing they write reaches the model until they allow it again. */
export async function withdrawAIConsent(store: CoachStore, tenant: string, subject: string, now: Date): Promise<void> {
  const kept = await read(store, tenant, subject);
  if (!kept?.at || kept.withdrawn_at) return;
  await store.put(aiConsentKey(tenant, subject), { ...kept, withdrawn_at: now.toISOString() }, new Date(now.getTime() + CONSENT_KEPT_MS));
}

/** The record as kept, or undefined. A read that fails reads as none: the gate then refuses, it never lets through. */
async function read(store: CoachStore, tenant: string, subject: string): Promise<Kept | undefined> {
  return await store.get(aiConsentKey(tenant, subject)).catch(() => undefined) as Kept | undefined;
}

/** The earlier windows with the one now kept last, newest first, so a new yes keeps the proof of the old. */
function history(kept: Kept | undefined): Kept["earlier"] {
  const earlier = kept?.earlier ?? [];
  if (!kept?.at || !kept.version) return earlier;
  return [{ at: kept.at, version: kept.version, ...(kept.withdrawn_at ? { withdrawn_at: kept.withdrawn_at } : {}) }, ...earlier].slice(0, EARLIER_KEPT);
}

/*
 * Coach reading the page in front (docs/chrome.md, "Coach reads the page you're on"): a consent of its own, beside the AI
 * consent above, given and withdrawn in the Chrome extension, whose own screen says what goes to the AI model and when. It
 * gates one thing only: a page sent with a message to Coach, or to a taf on one of its own sites. Without it the page is
 * dropped and never read, kept or logged, and the message goes alone, on the AI consent as ever. Nothing else waits on
 * it: no schedule. A new PAGE_CONSENT_VERSION asks again.
 */

/**
 * The page consent's version: raised when what's read from the page, or where it goes, changes. "2": a message to a
 * taf carries the page too (Chrome 0.2.14, `chrome/src/pageconsent.js` in step), so everyone is asked again. It's raised
 * when its words change, not when the company running the model does: its words name only "the Claude AI model", and the
 * AI consent points to who may run it. A page only ever goes with a turn, and every turn needs the AI consent at its
 * exact version (requireAIConsent), so no one's page reaches a company the AI consent doesn't cover. "3": its words no longer
 * name mail among the sites never read (a mail page is read as any other, `page-sites.ts`), so everyone is asked again.
 */
export const PAGE_CONSENT_VERSION = "3";

/**
 * The earlier version still counted until the stores carry the extension that asks for "3": every Chrome on an earlier build
 * asks "2" and can't ask anything else. A "2" yes means what its words said: a mail page is never read under it (pageOf
 * refuses one), as the extension of that build never sends one. Its own PR drops "2" once the stores carry that build.
 */
export const PAGE_CONSENT_EARLIER = "2";

const PAGE_CONSENT_COUNTED: readonly string[] = [PAGE_CONSENT_VERSION, PAGE_CONSENT_EARLIER];

/** Where one person's page consent is kept. */
export const pageConsentKey = (tenant: string, subject: string) => `${tenant}#page-consent#${subject}`;

/**
 * What the extension draws: whether it's given, and to which version's words. An extension counts it only for its own version,
 * and asks again for any other. Its words are the extension's own.
 */
export interface PageConsentView { given: boolean; at?: string; version: string }

/** The person's page consent to a version still counted, or undefined: none, withdrawn, older, or unreadable. */
export async function pageConsentOf(store: CoachStore | undefined, tenant: string, subject: string): Promise<AIConsent | undefined> {
  if (!store) return undefined;
  const kept = await store.get(pageConsentKey(tenant, subject)).catch(() => undefined) as Kept | undefined;
  return kept && !kept.withdrawn_at && typeof kept.version === "string" && PAGE_CONSENT_COUNTED.includes(kept.version) && typeof kept.at === "string"
    ? { at: kept.at, version: kept.version }
    : undefined;
}

/** The consent given, at the version its words were; with none, the current version, which is what's asked for. */
export function pageConsentView(consent: AIConsent | undefined): PageConsentView {
  return { given: consent !== undefined, ...(consent ? { at: consent.at } : {}), version: consent?.version ?? PAGE_CONSENT_VERSION };
}

/**
 * Records the person's yes to `version`, the current one or the earlier one still counted, at the version they said yes to.
 * Any other is refused, so an old screen can't say yes to words it never showed.
 */
export async function givePageConsent(store: CoachStore, tenant: string, subject: string, version: unknown, now: Date): Promise<AIConsent | "stale"> {
  if (typeof version !== "string" || !PAGE_CONSENT_COUNTED.includes(version)) return "stale";
  const consent = { at: now.toISOString(), version };
  const kept = await store.get(pageConsentKey(tenant, subject)).catch(() => undefined) as Kept | undefined;
  await store.put(pageConsentKey(tenant, subject), { ...consent, earlier: history(kept) }, new Date(now.getTime() + CONSENT_KEPT_MS));
  return consent;
}

/** Withdraws it: from now on no page goes with their messages, until they allow it again. The record stays, as proof. */
export async function withdrawPageConsent(store: CoachStore, tenant: string, subject: string, now: Date): Promise<void> {
  const kept = await store.get(pageConsentKey(tenant, subject)).catch(() => undefined) as Kept | undefined;
  if (!kept?.at || kept.withdrawn_at) return;
  await store.put(pageConsentKey(tenant, subject), { ...kept, withdrawn_at: now.toISOString() }, new Date(now.getTime() + CONSENT_KEPT_MS));
}

/*
 * Runs with no person in the moment (docs/accounts.md, "Runs with no person in the moment"): a door's message, an app's
 * event, a held one released, a hand-off, a retry, a task Coach hands a taf, a run going on after KIFF's alert, and a
 * schedule's firing. Each taf's runs take one person's consent: its maker's, recorded when it's made; for a taf from
 * before, the account's first yes from someone who manages its tafs; or that of a manager who took it over. While that
 * person's consent isn't given (withdrawn, or not to the current words), its runs start no model turn: tafs cloud
 * holds what came in and switches its schedules off, with the reason, until it's given again or a manager takes it over.
 */

/** The refusal's code, beside a person route's: tafs cloud's own, never kiff/agents'. */
export const AI_CONSENT_CODE = "ai_consent_required";

/** Whether err is a run refused for its taf's consent: what waited for it (a door's message, an app's event) is held. */
export function waitsForConsent(err: unknown): boolean {
  return err instanceof AgentsError && err.code === AI_CONSENT_CODE;
}

/** Whose consent one taf's runs take. */
export const tafConsentKey = (tenant: string, taf: string) => `${tenant}#ai-consent-taf#${taf}`;
/** The account's first yes from someone who manages its tafs: what a taf from before takes. */
export const firstYesKey = (tenant: string) => `${tenant}#ai-consent-first`;
/** A taf tafs cloud paused for consent, with why: only these does a yes resume, never an owner's own halt. */
export const consentPauseKey = (tenant: string, taf: string) => `${tenant}#ai-consent-paused#${taf}`;

/** Whose consent a taf's runs take, and how they came to: they made it, they took it over, or the account's first yes. */
export interface TafConsent { subject: string; at: string; by: "maker" | "took_over" | "first_yes" }

/** Why a taf's runs can't start a model turn: no one's consent is on record for it, or that person's isn't given. */
export type ConsentWhy = "no_one" | "not_given" | "left";

/** A pause for consent; owner_paused: its owner paused it too, so a yes ends this pause and leaves their schedule off. */
export interface ConsentPause { why: ConsentWhy; at: string; owner_paused?: boolean }

/** Records who made the taf: its runs take their consent. */
export async function recordMaker(store: CoachStore | undefined, tenant: string, taf: string, subject: string, now: Date): Promise<void> {
  if (!store) return;
  await store.put(tafConsentKey(tenant, taf), { subject, at: now.toISOString(), by: "maker" } satisfies TafConsent, new Date(now.getTime() + CONSENT_KEPT_MS));
}

/** A manager takes the taf's runs over with their own consent, which must be given. */
export async function takeOver(store: CoachStore, tenant: string, taf: string, subject: string, now: Date): Promise<TafConsent> {
  const t: TafConsent = { subject, at: now.toISOString(), by: "took_over" };
  await store.put(tafConsentKey(tenant, taf), t, new Date(now.getTime() + CONSENT_KEPT_MS));
  return t;
}

/**
 * The account's picture yes (consent version 3, allowsPictures): the first yes at 3 from someone who manages its tafs,
 * kept beside the first yes. Only it lets a browser connection that takes pictures (planque's `look`) be approved. It
 * counts while that person's own yes still allows pictures and they're on the account; once it doesn't, the next yes at 3
 * a manager gives takes its place.
 */
export const picturesYesKey = (tenant: string) => `${tenant}#ai-consent-pictures`;

/** Keeps a manager's yes at 3 as the account's picture yes, unless one that still counts is kept. */
export async function recordPicturesYes(store: CoachStore, tenant: string, subject: string, now: Date): Promise<void> {
  if (!allowsPictures(await aiConsentOf(store, tenant, subject))) return;
  if (await accountPicturesYes(store, tenant)) return;
  await store.put(picturesYesKey(tenant), { subject, at: now.toISOString(), by: "first_yes" } satisfies TafConsent, new Date(now.getTime() + CONSENT_KEPT_MS));
}

/**
 * Whose yes lets the account's browser connections take pictures, or undefined: none kept, that person's yes no longer
 * allows pictures (withdrawn), or they've left the account. A read that fails reads as none, so pictures are refused.
 */
export async function accountPicturesYes(store: CoachStore | undefined, tenant: string): Promise<{ subject: string } | undefined> {
  if (!store) return undefined;
  const kept = await store.get(picturesYesKey(tenant)).catch(() => undefined) as TafConsent | undefined;
  if (typeof kept?.subject !== "string") return undefined;
  if (await store.get(consentGoneKey(tenant, kept.subject)).catch(() => undefined)) return undefined;
  return allowsPictures(await aiConsentOf(store, tenant, kept.subject)) ? { subject: kept.subject } : undefined;
}

/** Keeps the account's first yes from someone who manages its tafs; a later one changes nothing. */
export async function recordFirstYes(store: CoachStore, tenant: string, subject: string, now: Date): Promise<void> {
  if (await store.get(firstYesKey(tenant)).catch(() => undefined)) return;
  await store.put(firstYesKey(tenant), { subject, at: now.toISOString(), by: "first_yes" } satisfies TafConsent, new Date(now.getTime() + CONSENT_KEPT_MS));
}

/** Whose consent the taf's runs take, or undefined when none is on record. A read that fails reads as none. */
export async function tafConsentOf(store: CoachStore | undefined, tenant: string, taf: string): Promise<TafConsent | undefined> {
  if (!store) return undefined;
  const own = await store.get(tafConsentKey(tenant, taf)).catch(() => undefined) as TafConsent | undefined;
  if (typeof own?.subject === "string") return own;
  const first = await store.get(firstYesKey(tenant)).catch(() => undefined) as TafConsent | undefined;
  return typeof first?.subject === "string" ? first : undefined;
}

/** Whether a run of the taf with no person in the moment may start a model turn: whose consent it took, or why not. */
export async function unattendedConsent(store: CoachStore | undefined, tenant: string, taf: string): Promise<{ subject: string } | { why: ConsentWhy }> {
  const whose = await tafConsentOf(store, tenant, taf);
  if (!whose) return { why: "no_one" };
  // Someone no longer on the account (removed, suspended or gone) consents for no one: their tafs wait for a manager.
  if (store && await store.get(consentGoneKey(tenant, whose.subject)).catch(() => undefined)) return { why: "left" };
  return (await aiConsentOf(store, tenant, whose.subject)) ? { subject: whose.subject } : { why: "not_given" };
}

/** Where tafs cloud marks someone whose consent no longer counts: KIFF lists them as no longer active on the account. */
export const consentGoneKey = (tenant: string, subject: string) => `${tenant}#ai-consent-gone#${subject}`;

/**
 * The people whose consent counts on the account (each taf's, the account's first yes as the tafs with none of their own
 * take it, and the holder of the account's picture yes, who may consent for no taf), so a read of KIFF's people can tell
 * whether each is still on the account. The picture yes's holder is read as kept, gone or not, so one back on the account
 * has the mark cleared.
 */
export async function consentingPeople(store: CoachStore, tenant: string, tafs: string[]): Promise<string[]> {
  const out = new Set<string>();
  for (const id of tafs) {
    const whose = await tafConsentOf(store, tenant, id);
    if (whose) out.add(whose.subject);
  }
  const pictures = await store.get(picturesYesKey(tenant)).catch(() => undefined) as TafConsent | undefined;
  if (typeof pictures?.subject === "string") out.add(pictures.subject);
  return [...out];
}

/**
 * Marks each consenting person KIFF no longer lists as active as gone, and clears the mark of one back on the account.
 * Whether anything changed, so the caller settles the tafs.
 */
export async function markGone(store: CoachStore, tenant: string, people: string[], active: Set<string>, now: Date): Promise<boolean> {
  let changed = false;
  for (const subject of people) {
    const gone = !!await store.get(consentGoneKey(tenant, subject)).catch(() => undefined);
    if (!active.has(subject) && !gone) {
      await store.put(consentGoneKey(tenant, subject), { at: now.toISOString() }, new Date(now.getTime() + CONSENT_KEPT_MS));
      changed = true;
    } else if (active.has(subject) && gone) {
      await store.remove(consentGoneKey(tenant, subject));
      changed = true;
    }
  }
  return changed;
}

/** The taf's pause for consent, if tafs cloud made one. */
export async function consentPauseOf(store: CoachStore | undefined, tenant: string, taf: string): Promise<ConsentPause | undefined> {
  if (!store) return undefined;
  const p = await store.get(consentPauseKey(tenant, taf)).catch(() => undefined) as ConsentPause | undefined;
  return p && (p.why === "no_one" || p.why === "not_given" || p.why === "left") ? p : undefined;
}

/** The words for a taf paused for consent, in the person's language. */
export function consentPauseWords(why: ConsentWhy, lang: Lang): string {
  const w = wordsIn(lang);
  return why === "no_one" ? w.ai_consent_paused_no_one : why === "left" ? w.ai_consent_paused_left : w.ai_consent_paused_not_given;
}
