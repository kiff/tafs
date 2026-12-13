import { createHash, createPublicKey, type JsonWebKeyInput, randomBytes, randomUUID, timingSafeEqual, verify } from "node:crypto";
import type { DoorStore } from "./doors/model.js";
import type { Fetch, KIFFIdentity } from "./kiff.js";
import { VOICE_CONSENT, VOICE_CONSENT_VERSION, type VoiceConsentText } from "./voice-consent.js";
import { VOICE_LANGUAGE_LOW_LINES, VOICE_REFUSAL_LINES, type VoiceRefusalLines } from "./voice-lines.js";
import { lowQuality } from "../voice/languages.js";

/**
 * A voice call with a taf (docs/voice-call.md, contracts/voice-call.json).
 *
 * The app asks tafs cloud for a call (mintCall): every check runs first, then KIFF mints the call's own short-lived,
 * view-only session for this taf and its agent, and the app gets a ticket, that session and the relay's address. It
 * opens one socket to the relay and hands both over. The relay redeems the ticket (redeemTicket) with its own
 * service identity, and only then gets the call's credential. From there the relay acts with the call's session and
 * that credential together, and every use is checked against the call's record (voiceGate): a hang-up, a withdrawn
 * consent or the call's end refuses the next use at once. tafs cloud keeps only hashes of the ticket, the session and
 * the credential, never one of them.
 *
 * KIFF makes the call's hold with its session: the included voice seconds and credits the call may use. Its key comes
 * to tafs cloud alone, which keeps it in the call's record (never in an answer, never logged) and uses it to open the
 * hold at the redemption, to send each count, to extend it while the call goes on, and to settle it once at the end;
 * the key goes with the settle. A call starts only on a hold its own start made, and any failure of the hold ends the
 * call rather than runs it unmetered.
 *
 * A call has no length of its own and no day's limit (row 25): it lasts while the person talks and the account's
 * included minutes and credits pay. Each check with under VOICE.extendBelowSeconds left asks KIFF for more of the same
 * hold, which also renews the call's KIFF session; each check renews the call's record, its credential and the
 * account's open call for VOICE.recordMs. A call KIFF won't extend ends at its hold's end, as `credits`.
 */

/** A published signing key, as a JWKS lists it. */
export type JsonWebKey = { kty?: string; kid?: string; [field: string]: unknown };

export const VOICE = {
  /** What a call's first hold asks KIFF for (KIFF's own first take is at most this); more comes by extends. */
  firstHoldSeconds: 600,
  /**
   * A call's record and its credential last this long from the last check, and KIFF's session as long from the last
   * extend: a crashed relay can't lock an account, and an open call's checks keep them.
   */
  recordMs: 11 * 60_000,
  /** A check with less than this left of the hold asks KIFF for more. */
  extendBelowSeconds: 120,
  /** The most one extend adds (KIFF's own limit): one that adds less was the credits' last. */
  extendSeconds: 300,
  /** A ticket works once, for this long. */
  ticketMs: 60_000,
  /** A call is started only when it can last this long. */
  minSeconds: 60,
  /** The relay reports a call's seconds at least this often, so an unreported end costs at most this much. */
  checkSeconds: 15,
  /** How far a relay token's times may be off. */
  skewMs: 60_000,
  /** How long a start's wake of the relay may stay open: past a cold start, so the request itself holds the wake. */
  wakeMs: 30_000,
  /** A turn written in the chat (TAFS_VOICE_TURNS) keeps at most this many characters; the rest is cut. */
  turnChars: 2000,
  /** At most this many turns in one post. */
  turnsPerPost: 10,
  /** At most this many turns in one call: one every two seconds of four hours, so a stuck relay is still bounded. */
  turnsPerCall: 7200,
  /** At most this many turns an account writes in a day (UTC), whatever its calls: twelve hours at one every 2 s. */
  turnsPerDay: 21600,
} as const;

/** The header the relay sends the call's credential in, beside the call's session as its bearer. */
export const VOICE_CALL_HEADER = "tafs-voice-call";

/** Who may redeem a ticket: the relay's managed identity, as Entra signs it. */
export interface RelayIdentity {
  /** The issuers Entra signs the relay's tokens as. */
  issuers: string[];
  /** tafs cloud's own app registration, the tokens' audience. */
  audience: string;
  /** The relay's managed identity's object id. */
  objectID: string;
  /** The tenant's published signing keys. */
  keys: () => Promise<JsonWebKey[]>;
}

/** An account's kind, as KIFF gives it: a company's, or one person's own. */
export type AccountKind = "company" | "personal";

export interface VoiceConfig {
  /** The switch (TAFS_VOICE). Off, no call starts and every call's credential is refused. */
  on: boolean;
  /** When set, only these accounts. */
  tenants?: string[];
  /**
   * When set (TAFS_VOICE_KINDS), only accounts of these kinds, as KIFF gives the account's kind: its holder's own
   * declaration, not checked. An account whose kind isn't set is never in it, and an empty list lets no account call.
   */
  kinds?: AccountKind[];
  /**
   * TAFS_VOICE_REVIEW: the store review accounts, by KIFF's tenant id, which never get Talk, whatever their kind, plan or
   * app. Only tafs cloud's own settings hold it: the tenant comes from KIFF's signed session, so no account names itself
   * in or out. Unset, blank or not a list of tenant ids, it's missing, and with no TAFS_VOICE_TENANTS list no account
   * calls at all (voiceOn): Talk opens beyond named accounts only with the review accounts named.
   */
  review?: string[];
  /** The relay's address the app opens. */
  relayURL?: string;
  relay?: RelayIdentity;
  /**
   * TAFS_VOICE_TURNS: a call's every turn written in the person's chat as it's said. Read on each post; only "on" turns
   * it on, so unset or anything else writes nothing.
   */
  turns?: boolean;
  /**
   * TAFS_VOICE_MIN_BUILDS: each platform's lowest app build Talk is offered on (`ios:4400;android:190;windows:1.2.14`).
   * Unset, no limit. Set, an app below its platform's build, of a platform it doesn't name, or that says no build, gets
   * no Talk: its chat draws none, `GET /v1/me/voice` says `on: false`, and a start is refused (appBuildOK).
   */
  minBuilds?: Record<string, number[]>;
  /**
   * TAFS_VOICE_TURN_BUILDS: each platform's lowest app build that reads the voice's own turns (`from: "voice"`) in a chat,
   * as TAFS_VOICE_MIN_BUILDS is written. Unset, none does: no app is served one. An app below it, of a platform it doesn't
   * name, or that says no build gets the chat without them (voiceTurnsRead); the person's own spoken turns are `owner`.
   */
  turnBuilds?: Record<string, number[]>;
}

export interface VoiceDeps {
  store: DoorStore;
  config: () => Promise<VoiceConfig>;
  /** KIFF, for the call's hold. None: a call can't start, and nothing is held. */
  kiff?: { fetch: Fetch; base: string };
}

/** A refusal with its code, which the handler answers as is. */
export class VoiceRefusal extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly extra?: Record<string, unknown>) {
    super(message);
  }
}

/** What a call's record keeps: who, which taf, its state and seconds, and hashes. Never audio or words. */
export interface VoiceCall {
  call: string;
  tenant: string;
  subject: string;
  taf: string;
  agent: string;
  lang: string;
  car: boolean;
  /** The taf's name, which the call's voice answers as when asked who it is. */
  name?: string;
  /** The person's IANA zone, from the phone that started the call (else the account's): the call's dates and times are in it. */
  zone?: string;
  /** The account's kind when the call was started: the redemption and each use check it against TAFS_VOICE_KINDS. */
  kind?: AccountKind;
  state: "minted" | "open" | "ended";
  minted_at: string;
  opened_at?: string;
  /** When the relay's last check was taken: an open call with none for two checks' time has lost its relay. */
  checked_at?: string;
  ended_at?: string;
  reason?: string;
  /** The seconds the relay last reported, already counted in the day. */
  seconds: number;
  /** The hold's seconds: the most the call may last until KIFF extends it. */
  max_seconds: number;
  /** What set max_seconds: the hold's minutes and credits, or the first hold's own size ("day": from before row 25). */
  max_reason?: "credits" | "day" | "time";
  /** The credits a minute past the included minutes, as KIFF gave them at the start. */
  rate?: number;
  /** The plan's included voice seconds left this period when the call started, as KIFF gave them (used first). */
  included?: number;
  /** KIFF won't extend the hold again (the credits' last, or a refusal): the call ends at max_seconds. */
  last?: true;
  expires_at: string;
  ticket_sha256: string;
  session_sha256: string;
  credential_sha256?: string;
  /** KIFF's hold for the call: its id, and its key until the call is settled. */
  hold?: string;
  hold_key?: string;
  /** How many of the call's turns were taken to be written in the chat (TAFS_VOICE_TURNS): counts, never words. */
  turns?: number;
  /** The chat the call's turns go to, once the first is written: every later turn of the call goes there too. */
  chat?: string;
}

interface ConsentRecord {
  version: string;
  sha256: string;
  lang: string;
  given_at: string;
  withdrawn_at?: string;
  /** When a later yes took its place without a withdrawal (a new version's words, or the same again). */
  superseded_at?: string;
  earlier?: ConsentRecord[];
}

interface OpenCall {
  call: string;
  subject: string;
  taf: string;
  /** When the call was started, so one whose ticket ran out unredeemed frees the account at the next start. */
  at?: string;
  /**
   * The SHA-256 of the sign-in it was started on (the person's bearer), never the sign-in itself: a later start on the
   * same sign-in may end it while it's unredeemed, as KIFF replaces a voice session asked on the same parent session.
   */
  by?: string;
}

const keys = {
  consent: (tenant: string, subject: string) => `${tenant}#voice-consent#${subject}`,
  open: (tenant: string) => `${tenant}#voice-open`,
  call: (tenant: string, call: string) => `${tenant}#voice-call#${call}`,
  ticket: (hash: string) => `voice-ticket#${hash}`,
  credential: (hash: string) => `voice-credential#${hash}`,
  day: (tenant: string, day: string) => `${tenant}#voice-day#${day}`,
  dayTurns: (tenant: string, day: string) => `${tenant}#voice-day-turns#${day}`,
};

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Two hex hashes compared in constant time; false for anything else. */
function sameHash(a: string | undefined, b: string): boolean {
  if (!a || a.length !== b.length || !/^[0-9a-f]{64}$/.test(a) || !/^[0-9a-f]{64}$/.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

/**
 * TAFS_VOICE_KINDS as the config holds it: unset or blank, no limit by kind. Set, only the kinds it names, so a word
 * that isn't a kind (a typo) lets no account in through it, and a list of only such words lets none at all.
 */
export function voiceKinds(raw: string | undefined): AccountKind[] | undefined {
  const words = (raw ?? "").split(";").map((x) => x.trim()).filter(Boolean);
  return words.length ? words.filter((k): k is AccountKind => k === "personal" || k === "company") : undefined;
}

/** A KIFF tenant id as TAFS_VOICE_REVIEW may name one. */
const TENANT_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * TAFS_VOICE_REVIEW as the config holds it: the tenant ids it names, ";" between them. Unset, blank, or any entry that
 * isn't a tenant id, and it's missing (undefined), never a shorter list: a list read wrong mustn't let a reviewer in.
 */
export function voiceReview(raw: string | undefined): string[] | undefined {
  const ids = (raw ?? "").split(";").map((x) => x.trim()).filter(Boolean);
  return ids.length && ids.every((id) => TENANT_ID.test(id)) ? ids : undefined;
}

/**
 * Who may call, from tafs cloud's settings: the switch (TAFS_VOICE), the accounts (TAFS_VOICE_TENANTS, ";" between
 * them), the kinds of account (TAFS_VOICE_KINDS, read by voiceKinds) and the store review accounts that never call
 * (TAFS_VOICE_REVIEW, read by voiceReview). The function's config is built from it.
 */
export function voiceAccess(env: Record<string, string | undefined>): Pick<VoiceConfig, "on" | "tenants" | "kinds" | "review" | "turns" | "minBuilds" | "turnBuilds"> {
  const tenants = (env.TAFS_VOICE_TENANTS ?? "").split(";").map((x) => x.trim()).filter(Boolean);
  const kinds = voiceKinds(env.TAFS_VOICE_KINDS);
  const review = voiceReview(env.TAFS_VOICE_REVIEW);
  const minBuilds = voiceMinBuilds(env.TAFS_VOICE_MIN_BUILDS);
  const turnBuilds = voiceMinBuilds(env.TAFS_VOICE_TURN_BUILDS);
  return { on: env.TAFS_VOICE === "on", ...(tenants.length ? { tenants } : {}), ...(kinds ? { kinds } : {}), ...(review ? { review } : {}),
    ...(env.TAFS_VOICE_TURNS === "on" ? { turns: true } : {}), ...(minBuilds ? { minBuilds } : {}), ...(turnBuilds ? { turnBuilds } : {}) };
}

/** The apps that say their build to tafs cloud, by the name `X-Tafs-App` gives them. */
/** `maccatalyst` is the Mac App Store's app, the iPhone's code with its own builds: never the iPhone's or the native Mac's floor. */
export const APP_PLATFORMS = ["ios", "android", "macos", "maccatalyst", "windows", "linux"] as const;

/** A build or version as whole numbers, at most four of them: "4400" is [4400], "1.2.14" is [1, 2, 14]. */
const BUILD = /^\d{1,9}(?:\.\d{1,9}){0,3}$/;
const buildOf = (s: string): number[] | undefined => (BUILD.test(s) ? s.split(".").map(Number) : undefined);

/**
 * TAFS_VOICE_MIN_BUILDS as the config holds it: unset or blank, no limit. Set, each `<platform>:<build>` it names, `;`
 * between them; an entry that isn't one (a typo) names nothing, so that platform gets no Talk, and a value of only such
 * entries lets no app in.
 */
export function voiceMinBuilds(raw: string | undefined): Record<string, number[]> | undefined {
  const words = (raw ?? "").split(";").map((x) => x.trim()).filter(Boolean);
  if (!words.length) return undefined;
  const out: Record<string, number[]> = {};
  for (const w of words) {
    const at = w.indexOf(":");
    const platform = at > 0 ? w.slice(0, at).trim() : "";
    const build = at > 0 ? buildOf(w.slice(at + 1).trim()) : undefined;
    if ((APP_PLATFORMS as readonly string[]).includes(platform) && build) out[platform] = build;
  }
  return out;
}

/** An app as it says it is: its platform and its build, from `X-Tafs-App`, else the iPhone's system User-Agent. */
export interface AppBuild {
  platform: (typeof APP_PLATFORMS)[number];
  build: number[];
}

/**
 * The app a request comes from: `X-Tafs-App: <platform>/<build>` (`ios/4400`, `windows/1.2.14`), the header every app
 * sends tafs cloud; else, for an iPhone or iPad that doesn't send it yet, the build in the system's own User-Agent
 * (`Tafs/<build> CFNetwork/…`). Undefined for anything else: a header that isn't one names no app.
 */
export function appBuildOf(tafsApp: string, userAgent: string): AppBuild | undefined {
  const m = /^([a-z]{1,16})\/(\S{1,40})$/.exec(tafsApp.trim());
  if (m) {
    const build = buildOf(m[2]!);
    return (APP_PLATFORMS as readonly string[]).includes(m[1]!) && build ? { platform: m[1] as AppBuild["platform"], build } : undefined;
  }
  if (tafsApp.trim()) return undefined;
  const ios = /^tafs\/(\d{1,9}) CFNetwork\//i.exec(userAgent);
  return ios ? { platform: "ios", build: [Number(ios[1])] } : undefined;
}

/** Two builds compared part by part as numbers, a missing part read as 0: 1.2.10 is above 1.2.9, and 1.2 is 1.2.0. */
export function compareBuilds(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** Whether this app reads the voice's own turns: TAFS_VOICE_TURN_BUILDS set, its platform named, its build at least that. */
export function voiceTurnsRead(config: Pick<VoiceConfig, "turnBuilds">, app: AppBuild | undefined): boolean {
  return !!config.turnBuilds && appBuildOK({ minBuilds: config.turnBuilds }, app);
}

/** Whether Talk is offered to this app: no limit set, or its platform named and its build at least that platform's. */
export function appBuildOK(config: Pick<VoiceConfig, "minBuilds">, app: AppBuild | undefined): boolean {
  if (!config.minBuilds) return true;
  const min = app ? config.minBuilds[app.platform] : undefined;
  return !!app && !!min && compareBuilds(app.build, min) >= 0;
}

/**
 * Whether an account may call: the switch on; not a store review account (TAFS_VOICE_REVIEW), even one the account list
 * names; in the account list when there is one, and with no list only once the review accounts are named (fail closed);
 * and of a kind the setting lets in. Every way into a call asks it: the chat's Talk, GET /v1/me/voice, the start, the
 * relay's redemption, each use of the call, and spoken sends.
 */
export function voiceOn(config: VoiceConfig, tenant: string, kind: AccountKind | undefined): boolean {
  if (!config.on || config.review?.includes(tenant)) return false;
  if (config.tenants ? !config.tenants.includes(tenant) : !config.review?.length) return false;
  return !config.kinds || (kind !== undefined && config.kinds.includes(kind));
}

/** The consent's words in the app's language (its base language, else English), with the SHA-256 a yes names. */
export function voiceConsentWords(lang: string): VoiceConsentText & { lang: string; version: string; sha256: string } {
  const pick = (l: string) => (Object.hasOwn(VOICE_CONSENT, l) ? l : undefined);
  const chosen = pick(lang) ?? pick(lang.split("-")[0] ?? "") ?? "en";
  const words = VOICE_CONSENT[chosen]!;
  return { lang: chosen, version: VOICE_CONSENT_VERSION, ...words, sha256: sha256(`${words.title}\n${words.body}\n[${words.allow}] [${words.not_now}]\n`) };
}

function inForce(c: ConsentRecord | undefined): boolean {
  return Boolean(c && !c.withdrawn_at && c.version === VOICE_CONSENT_VERSION);
}

async function consentOf(deps: VoiceDeps, me: KIFFIdentity): Promise<ConsentRecord | undefined> {
  return (await deps.store.get(keys.consent(me.tenantID, me.subject))) as ConsentRecord | undefined;
}

/** Why a taf's chat draws no Talk: a fixed code the apps read, never words. */
export type VoiceWhyNot = "off" | "coach" | "no_agent" | "not_shared" | "day_used";

/** The id shape KIFF's call session takes for a taf and its agent (KIFF refuses any other as invalid_taf). */
const KIFF_CALL_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Whether a call to this taf would start, as far as tafs cloud can tell before the tap, for its chat read: the app draws
 * Talk only when `available`. Each check mintChecked makes before KIFF is here, with what the route checks before it: calls
 * on for the account with its relay and KIFF, never Coach, a KIFF agent of a shape KIFF takes, the taf shared with the
 * person to use. Consent is the app's first-use sheet; plan,
 * credits and an open call are KIFF's answer at the tap, in its own words.
 */
export async function voiceFlag(deps: VoiceDeps | undefined, me: KIFFIdentity, taf: { id: string; kiffAgent?: string }, coach: boolean, usable: boolean, now: Date, app?: AppBuild): Promise<{ available: true } | { available: false; why: VoiceWhyNot }> {
  if (!deps || !deps.kiff || me.voice) return { available: false, why: "off" };
  const config = await deps.config();
  if (!voiceOn(config, me.tenantID, me.accountKind) || !appBuildOK(config, app) || !config.relayURL || !config.relay) return { available: false, why: "off" };
  if (coach) return { available: false, why: "coach" };
  if (!taf.kiffAgent || !KIFF_CALL_ID.test(taf.kiffAgent) || !KIFF_CALL_ID.test(taf.id)) return { available: false, why: "no_agent" };
  if (!usable) return { available: false, why: "not_shared" };
  return { available: true };
}

/** GET /v1/me/voice: whether calls are on for the account, the person's consent, and the words in force. */
export async function voiceStatus(deps: VoiceDeps, me: KIFFIdentity, lang: string, app?: AppBuild) {
  const [config, consent] = await Promise.all([deps.config(), consentOf(deps, me)]);
  return {
    on: voiceOn(config, me.tenantID, me.accountKind) && appBuildOK(config, app),
    consent: inForce(consent) ? { version: consent!.version, given_at: consent!.given_at } : null,
    version_in_force: VOICE_CONSENT_VERSION,
    words: voiceConsentWords(lang),
  };
}

/** POST /v1/me/voice/consent {version, sha256}: a yes to the words shown, at the version in force; 409 otherwise. */
export async function giveVoiceConsent(deps: VoiceDeps, me: KIFFIdentity, body: Record<string, unknown>, lang: string, now: Date) {
  const shown = Object.keys(VOICE_CONSENT).map((l) => voiceConsentWords(l)).find((w) => w.sha256 === body.sha256);
  if (body.version !== VOICE_CONSENT_VERSION || !shown) {
    throw new VoiceRefusal(409, "consent_changed", "the voice consent's words changed: read them again", { words: voiceConsentWords(lang) });
  }
  // Every earlier yes is kept with when it ended, withdrawn or replaced by this one: who allowed what, and from when to when.
  const before = await consentOf(deps, me);
  const earlier: ConsentRecord[] = [];
  if (before) {
    const { earlier: kept, ...last } = before;
    earlier.push(...(kept ?? []), last.withdrawn_at ? last : { ...last, superseded_at: now.toISOString() });
  }
  await deps.store.put(keys.consent(me.tenantID, me.subject), {
    version: VOICE_CONSENT_VERSION, sha256: shown.sha256, lang: shown.lang, given_at: now.toISOString(), ...(earlier.length ? { earlier } : {}),
  } satisfies ConsentRecord);
  return voiceStatus(deps, me, lang);
}

/** DELETE /v1/me/voice/consent: withdrawn, kept with when; the person's open call ends at once. */
export async function withdrawVoiceConsent(deps: VoiceDeps, me: KIFFIdentity, lang: string, now: Date) {
  const consent = await consentOf(deps, me);
  if (consent && !consent.withdrawn_at) await deps.store.put(keys.consent(me.tenantID, me.subject), { ...consent, withdrawn_at: now.toISOString() });
  const open = (await deps.store.get(keys.open(me.tenantID))) as OpenCall | undefined;
  if (open && open.subject === me.subject) await endRecord(deps, me.tenantID, open.call, "consent", undefined, now);
  return voiceStatus(deps, me, lang);
}

/**
 * POST /v1/me/voice/end {call?}: the person ends their own open call from the app, whatever the relay knows. The app's End
 * closes its socket and the relay posts the end; but an app that left with the call on (its Live Activity running)
 * and came back can have no socket the relay still hears, so that end never came, and the account's call stayed open
 * ("A voice call is already open on this account") until its hold ran out. Only the person's own call: another's is
 * never ended here. `call`, the id the start answered, ends only that call: an End sent late, after the person has
 * started another, can't close the new one. An app that sends none (Android 188) ends the open call they started.
 * The relay's next check finds it ended and closes the voice. Answers whether one was ended.
 */
export async function endOwnVoiceCall(deps: VoiceDeps, me: KIFFIdentity, body: Record<string, unknown>, now: Date): Promise<{ ended: boolean }> {
  if (body.call !== undefined && (typeof body.call !== "string" || !body.call)) throw new VoiceRefusal(400, "voice_end_invalid", "call is the id the call's start answered");
  const open = (await deps.store.get(keys.open(me.tenantID))) as OpenCall | undefined;
  if (!open || open.subject !== me.subject) return { ended: false };
  if (body.call !== undefined && body.call !== open.call) return { ended: false };
  await endRecord(deps, me.tenantID, open.call, "hangup", undefined, now);
  console.log(JSON.stringify({ event: "voice_ended_by_person" }));
  return { ended: true };
}

const utcDay = (now: Date) => now.toISOString().slice(0, 10);

/** Adds seconds to the account's day, read and written as one change. */
async function addToDay(deps: VoiceDeps, tenant: string, seconds: number, now: Date): Promise<void> {
  if (seconds <= 0) return;
  const key = keys.day(tenant, utcDay(now));
  const expires = new Date(now.getTime() + 2 * 86_400_000);
  for (let attempt = 0; attempt < 8; attempt++) {
    const prev = await deps.store.get(key);
    const used = typeof prev === "number" ? prev : 0;
    if (await deps.store.swap(key, prev === undefined ? undefined : prev, used + seconds, expires)) return;
  }
  throw new Error("voice day: too many concurrent changes");
}

export interface MintInput {
  me: KIFFIdentity;
  taf: { id: string; kiffAgent?: string; name?: string };
  /** The person's IANA zone: the phone's, else the account's. */
  zone?: string;
  /** Coach: never on a call. */
  coach: boolean;
  lang: string;
  car: boolean;
  /**
   * A car call's phone has been unlocked once since it connected to the car, as the app reports it (the owner's "one
   * unlock per drive"): a car call is never started from a phone nobody unlocked since. tafs cloud can't see the phone.
   */
  carUnlocked?: boolean;
  /** The person's own session, which KIFF mints the call's session on. */
  bearer: string;
  /** The app the start comes from (appBuildOf): with TAFS_VOICE_MIN_BUILDS set, one below its platform's build is refused. */
  app?: AppBuild;
  fetch: Fetch;
  kiffBase: string;
  now: Date;
}

/** Which line each start refusal says (VOICE_REFUSAL_LINES). */
const REFUSAL_LINE: Readonly<Record<string, keyof VoiceRefusalLines>> = {
  no_plan: "no_plan", company_limit: "company_limit", voice_unavailable: "unavailable", voice_day_used: "day_used",
  voice_credits: "no_credits", voice_open: "open_elsewhere", session_ended: "sign_in_again", voice_off: "voice_off", coach: "coach",
  not_your_taf: "not_ready", device_session_required: "device_only",
};

/**
 * A start refusal's sentence in the app's language (its base language, else English), or undefined for a refusal with no
 * approved words, which keeps only its English error. voice_credits says the minutes and credits are used, on every plan:
 * Company's line names the setting that lets calls use the spend limit, which no screen offers yet.
 */
export function voiceRefusalLine(code: string, lang: string): string | undefined {
  const key = REFUSAL_LINE[code];
  if (!key) return undefined;
  const pick = (l: string) => (Object.hasOwn(VOICE_REFUSAL_LINES, l) ? l : undefined);
  const chosen = pick(lang) ?? pick(lang.split("-")[0] ?? "") ?? "en";
  return VOICE_REFUSAL_LINES[chosen]![key];
}

/**
 * The line a call's start carries where a call in the app's language may go badly (languages.ts says `low`), in that
 * language, else English; undefined elsewhere, and the start then carries none.
 */
export function voiceLanguageLine(lang: string): string | undefined {
  if (!lowQuality(lang)) return undefined;
  return VOICE_LANGUAGE_LOW_LINES[lang] ?? VOICE_LANGUAGE_LOW_LINES.en;
}

/**
 * POST /v1/tafs/{id}/voice/session {lang, car?}: every check, then the call's KIFF session, then the ticket. One call
 * is open per account at a time: a conditional write, so two at once open one. A refusal carries its sentence in the
 * app's language as `line` where it has one (voiceRefusalLine), beside its code and English error.
 */
export async function mintCall(deps: VoiceDeps, input: MintInput) {
  try {
    return await mintChecked(deps, input);
  } catch (err) {
    if (!(err instanceof VoiceRefusal) || err.extra?.line !== undefined) throw err;
    const line = voiceRefusalLine(err.code, input.lang);
    throw line ? new VoiceRefusal(err.status, err.code, err.message, { ...err.extra, line }) : err;
  }
}

/**
 * Wakes the relay for a call about to start: a GET of its `/healthz`, at the relay's own host, never awaited, its answer
 * and any failure ignored. A relay already running answers it at once; one at zero replicas starts on it. Only a `wss://`
 * relay address is woken, and only at that address.
 */
export function wakeRelay(deps: VoiceDeps, relayURL: string): void {
  const f = deps.kiff?.fetch;
  if (!f) return;
  let url: string;
  try {
    const u = new URL(relayURL);
    if (u.protocol !== "wss:") return;
    url = `https://${u.host}/healthz`;
  } catch {
    return;
  }
  try {
    void f(url, { method: "GET", signal: AbortSignal.timeout(VOICE.wakeMs) })
      .then((r) => r.body?.cancel().catch(() => undefined), () => undefined)
      .catch(() => undefined);
  } catch { /* a wake never stops a start */ }
}

async function mintChecked(deps: VoiceDeps, input: MintInput) {
  const { me, taf, now } = input;
  const config = await deps.config();
  if (!voiceOn(config, me.tenantID, me.accountKind) || !config.relayURL || !config.relay) throw new VoiceRefusal(403, "voice_off", "voice calls aren't on for this account");
  if (!appBuildOK(config, input.app)) throw new VoiceRefusal(403, "voice_app_update", "update the app to call your taf");
  if (input.coach) throw new VoiceRefusal(403, "coach", "Coach isn't on voice calls: talk to one of your tafs");
  if (input.car && !input.carUnlocked) throw new VoiceRefusal(403, "car_locked", "unlock your phone once to call your tafs from the car");
  if (!taf.kiffAgent) throw new VoiceRefusal(403, "not_your_taf", "this taf isn't ready for a call");
  if (!inForce(await consentOf(deps, me))) throw new VoiceRefusal(403, "consent_a", "allow voice first", { words: voiceConsentWords(input.lang) });
  const call = randomUUID();
  let expires = new Date(now.getTime() + VOICE.recordMs);
  const by = sha256(input.bearer);
  const slot: OpenCall = { call, subject: me.subject, taf: taf.id, at: now.toISOString(), by };
  if (!await deps.store.create(keys.open(me.tenantID), slot, expires)
    && !(await endUnredeemed(deps, me.tenantID, now, me.subject, by) && await deps.store.create(keys.open(me.tenantID), slot, expires))) {
    console.log(JSON.stringify({ event: "voice_open_refused", by: "tafs" }));
    throw new VoiceRefusal(409, "voice_open", "a voice call is already open on this account; end it first");
  }
  // The relay scales to zero between calls and takes longer to start than the app waits: it starts while KIFF answers.
  wakeRelay(deps, config.relayURL);
  let session: KIFFVoiceSession;
  try {
    if (!deps.kiff) throw new VoiceRefusal(403, "voice_off", "voice calls aren't on for this account");
    session = await kiffVoiceSession(input, taf.kiffAgent, VOICE.firstHoldSeconds);
  } catch (err) {
    await freeOpen(deps, me.tenantID, call);
    throw err;
  }
  const token = typeof session.access_token === "string" ? session.access_token : "";
  const ends = typeof session.expires_at === "string" ? Date.parse(session.expires_at) : Number.NaN;
  const hold = holdOf(session.hold);
  if (!token || Number.isNaN(ends) || !hold) {
    // Which part KIFF's answer lacked, in the log: fixed codes, never KIFF's words or the token.
    unavailable(!token ? "no_token" : Number.isNaN(ends) ? "no_expiry" : "no_hold");
    // No hold, no call: it never runs unmetered. A hold made with a session that can't be used is settled at 0.
    if (hold) await settleHold(deps, hold.id, hold.key, 0);
    await freeOpen(deps, me.tenantID, call);
    throw new VoiceRefusal(502, "voice_unavailable", "KIFF didn't start the call's session");
  }
  if (ends < expires.getTime()) expires = new Date(ends);
  const sessionSeconds = Math.floor((expires.getTime() - now.getTime()) / 1000) - 60;
  const others = Math.min(VOICE.firstHoldSeconds, sessionSeconds);
  const maxSeconds = Math.max(0, Math.min(others, hold.max_seconds));
  // Why the first hold is this long: the hold's minutes and credits when they cut it short, else its own size, which
  // extends make longer.
  const maxReason: VoiceCall["max_reason"] = hold.max_seconds < others ? "credits" : "time";
  if (maxSeconds < VOICE.minSeconds) {
    await settleHold(deps, hold.id, hold.key, 0);
    await freeOpen(deps, me.tenantID, call);
    throw new VoiceRefusal(401, "session_ended", "your session ends too soon for a call: sign in again");
  }
  const ticket = randomBytes(32).toString("base64url");
  const record: VoiceCall = {
    call, tenant: me.tenantID, subject: me.subject, taf: taf.id, agent: taf.kiffAgent, lang: input.lang, car: input.car,
    ...(taf.name ? { name: taf.name.slice(0, 80) } : {}), ...(input.zone ? { zone: input.zone } : {}),
    ...(me.accountKind ? { kind: me.accountKind } : {}),
    state: "minted", minted_at: now.toISOString(), seconds: 0, max_seconds: maxSeconds, max_reason: maxReason, expires_at: expires.toISOString(),
    ...(hold.credits_per_minute ? { rate: hold.credits_per_minute } : {}), ...(hold.max_seconds < others ? { last: true as const } : {}),
    included: hold.included_seconds_left,
    ticket_sha256: sha256(ticket), session_sha256: sha256(token), hold: hold.id, hold_key: hold.key,
  };
  await deps.store.put(keys.call(me.tenantID, call), record, expires);
  await deps.store.put(keys.ticket(record.ticket_sha256), { tenant: me.tenantID, call }, new Date(now.getTime() + VOICE.ticketMs));
  return {
    call, url: config.relayURL, ticket, voice_session: token, max_seconds: maxSeconds, expires_at: record.expires_at,
    included_seconds_left: hold.included_seconds_left, credits_per_minute: hold.credits_per_minute,
    ...(voiceLanguageLine(input.lang) ? { language_line: voiceLanguageLine(input.lang) } : {}),
  };
}

/**
 * A started call whose ticket ran out before the relay redeemed it (the app dropped before its hello) can never open,
 * so it doesn't hold the account: its record ends as not redeemed, in one conditional write that a redemption racing
 * it would fail, and the account's open call is freed. A start on the same sign-in ends its unredeemed start at once,
 * ticket or not: an app that left the chat dropped it and can't end it (the call's credential never reaches the app),
 * and its newer start is the one meant. Only the same sign-in: KIFF replaces a person's voice session only when it's
 * asked on the same parent session, so a start on another of their devices would end this one and still be refused
 * by KIFF, and neither would open. False when the open call is any other: another sign-in's still in its ticket, one
 * still being made (no record yet), or one the relay has.
 */
async function endUnredeemed(deps: VoiceDeps, tenant: string, now: Date, subject: string, by: string): Promise<boolean> {
  const open = (await deps.store.get(keys.open(tenant))) as OpenCall | undefined;
  if (!open) return true;
  const startedAt = Date.parse(open.at ?? "");
  if (Number.isNaN(startedAt)) return false;
  const sameSignIn = open.subject === subject && open.by !== undefined && open.by === by;
  if (!sameSignIn && now.getTime() - startedAt < VOICE.ticketMs) return false;
  const key = keys.call(tenant, open.call);
  const record = (await deps.store.get(key)) as VoiceCall | undefined;
  // No record yet, inside its ticket's time: that start is still being made (KIFF's session asked, its call not
  // written), whoever's it is. It isn't unredeemed, so it holds the account: a double tap gets 409, never its slot.
  if (!record && now.getTime() - startedAt < VOICE.ticketMs) return false;
  if (record) {
    // An open call the relay has stopped checking (it gave up on a redeem that answered late, or it crashed) holds the
    // account no longer than two checks' time: it ends at the seconds already counted, as KIFF would settle it.
    const silent = record.state === "open" && now.getTime() - Date.parse(record.checked_at ?? record.opened_at ?? "") >= 2 * VOICE.checkSeconds * 1000;
    if (record.state !== "minted" && !silent) return false;
    const seconds = silent ? record.seconds : 0;
    const ended: VoiceCall = { ...withoutKey(record), state: "ended", ended_at: now.toISOString(), reason: silent ? "relay_silent" : "not_redeemed", seconds };
    if (!await deps.store.swap(key, record, ended, new Date(record.expires_at))) return false;
    if (record.hold && record.hold_key) await settleHold(deps, record.hold, record.hold_key, seconds);
  }
  await freeOpen(deps, tenant, open.call);
  return true;
}

/** The hold in KIFF's answer, as tafs cloud keeps and uses it; undefined when it's missing or not a hold. */
interface Hold { id: string; key: string; max_seconds: number; included_seconds_left: number; credits_per_minute: number }
function holdOf(h: Record<string, unknown> | undefined): Hold | undefined {
  if (!h || typeof h.id !== "string" || !h.id.startsWith("vh_") || typeof h.key !== "string" || !h.key.startsWith("kvh_")) return undefined;
  if (typeof h.max_seconds !== "number" || !Number.isFinite(h.max_seconds)) return undefined;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return { id: h.id, key: h.key, max_seconds: h.max_seconds, included_seconds_left: n(h.included_seconds_left), credits_per_minute: n(h.credits_per_minute) };
}

/** A record without its hold's key: what's kept once the call has ended. */
function withoutKey(record: VoiceCall): VoiceCall {
  const { hold_key: _key, ...rest } = record;
  return rest;
}

/** How KIFF answered a use of the call's hold: done, refused (the hold is settled or isn't this call's), or unreachable. */
type HoldAnswer = "ok" | "refused" | "unavailable";

/** One use of the call's hold, with its key: open, a count, or the settle. The key is never logged. */
async function useHold(deps: VoiceDeps, hold: string, key: string, op: "open" | "check" | "settle", seconds?: number): Promise<HoldAnswer> {
  if (!deps.kiff) return "unavailable";
  try {
    const res = await deps.kiff.fetch(`${deps.kiff.base}/v1/voice/holds/${encodeURIComponent(hold)}/${op}`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(seconds === undefined ? {} : { seconds: Math.max(0, Math.floor(seconds)) }),
      signal: AbortSignal.timeout(5000),
    });
    await res.body?.cancel().catch(() => undefined);
    if (res.ok) return "ok";
    return res.status >= 400 && res.status < 500 ? "refused" : "unavailable";
  } catch {
    return "unavailable";
  }
}

/**
 * The call's settle: once, at its counted seconds. If it doesn't reach KIFF, KIFF settles the hold itself when it has
 * heard nothing for 90 seconds, at its last count plus 15 seconds, so the call is never left unsettled.
 */
async function settleHold(deps: VoiceDeps, hold: string, key: string, seconds: number): Promise<void> {
  await useHold(deps, hold, key, "settle", seconds);
}

type KIFFVoiceSession = { access_token?: unknown; expires_at?: unknown; hold?: Record<string, unknown> };

/**
 * KIFF's call session (POST /v1/me/sessions/voice), asked on the person's own session, with the call's hold for at
 * most maxSeconds; its refusals keep their codes.
 */
async function kiffVoiceSession(input: MintInput, agent: string, maxSeconds: number): Promise<KIFFVoiceSession> {
  const res = await input.fetch(`${input.kiffBase}/v1/me/sessions/voice`, {
    method: "POST",
    headers: { authorization: `Bearer ${input.bearer}`, "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ taf: input.taf.id, agent, max_seconds: maxSeconds }),
  });
  if (res.ok) return (await res.json()) as KIFFVoiceSession;
  const code = await res.json().then((b: { error?: unknown }) => (typeof b?.error === "string" ? b.error : ""), () => "");
  if (res.status === 402 && code === "no_plan") throw new VoiceRefusal(402, "no_plan", "a voice call needs a plan");
  if (res.status === 402 && code === "company_limit") throw new VoiceRefusal(402, "company_limit", "the company's monthly spend limit is reached");
  if (res.status === 402) throw new VoiceRefusal(402, "voice_credits", "there aren't enough voice minutes or credits left for a call");
  if (res.status === 409) {
    console.log(JSON.stringify({ event: "voice_open_refused", by: "kiff" }));
    throw new VoiceRefusal(409, "voice_open", "a voice call is already open on another device; end it first");
  }
  if (res.status === 401) throw new VoiceRefusal(401, "session_ended", "sign in again to start a call");
  if (res.status === 403 && code === "device_session_required") throw new VoiceRefusal(403, "device_session_required", "a voice call starts from the app on a signed-in phone or computer");
  unavailable("kiff_status", res.status, kiffFailure(code) ?? code);
  throw new VoiceRefusal(502, "voice_unavailable", `KIFF answered ${res.status}`);
}

/**
 * KIFF's voice session answers its own failures with fixed words, not codes (voiceSession, voice_session.go): each as a
 * fixed cause for the log, so a 500 names which step failed without KIFF's logs. Any other words aren't logged.
 */
const KIFF_FAILURES: Readonly<Record<string, string>> = {
  "could not mint a session": "kiff_mint",
  "could not hold the call": "kiff_hold",
  "could not persist the session": "kiff_persist",
};
function kiffFailure(words: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(KIFF_FAILURES, words) ? KIFF_FAILURES[words] : undefined;
}

/** Why a call's start said voice_unavailable, as one log line: a fixed cause, KIFF's status and its error code (an id-like word), never its message. */
function unavailable(why: "kiff_status" | "no_token" | "no_expiry" | "no_hold", status?: number, code?: string): void {
  const kiffCode = code && /^[a-z0-9_]{1,64}$/.test(code) ? code : undefined;
  console.log(JSON.stringify({ event: "voice_unavailable", why, ...(status ? { status } : {}), ...(kiffCode ? { kiff_code: kiffCode } : {}) }));
}

const b64urlJSON = (part: string): Record<string, unknown> => {
  const v = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as unknown;
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object");
  return v as Record<string, unknown>;
};

/**
 * The relay's Entra token, checked: RS256 signed by one of the tenant's published keys, inside its times, from a
 * known issuer, for tafs cloud's own registration, and from the relay's own managed identity. Anything else is 401.
 */
export async function verifyRelayToken(token: string, relay: RelayIdentity, now: Date): Promise<void> {
  const refused = () => new VoiceRefusal(401, "relay_unknown", "only the voice relay redeems a ticket");
  const parts = token.split(".");
  if (parts.length !== 3) throw refused();
  let header: Record<string, unknown>, claims: Record<string, unknown>;
  try { header = b64urlJSON(parts[0]!); claims = b64urlJSON(parts[1]!); } catch { throw refused(); }
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw refused();
  const jwk = (await relay.keys()).find((k) => k.kid === header.kid && k.kty === "RSA");
  if (!jwk) throw refused();
  let ok = false;
  try {
    ok = verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk as JsonWebKeyInput["key"], format: "jwk" }), Buffer.from(parts[2]!, "base64url"));
  } catch { ok = false; }
  if (!ok) throw refused();
  const t = now.getTime();
  if (typeof claims.exp !== "number" || claims.exp * 1000 + VOICE.skewMs <= t) throw refused();
  if (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf * 1000 - VOICE.skewMs > t)) throw refused();
  if (typeof claims.iss !== "string" || !relay.issuers.includes(claims.iss)) throw refused();
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(relay.audience)) throw refused();
  if (claims.oid !== relay.objectID) throw refused();
}

/**
 * POST /v1/voice/redeem {ticket, voice_session}, with the relay's Entra token: the ticket once, for the call it was
 * minted for, with the call's own session. The call's credential is answered here and nowhere else.
 */
export async function redeemTicket(deps: VoiceDeps, relayToken: string, body: Record<string, unknown>, now: Date) {
  const config = await deps.config();
  if (!config.on || !config.relay) throw new VoiceRefusal(403, "voice_off", "voice calls aren't on");
  await verifyRelayToken(relayToken, config.relay, now);
  const unknown = () => new VoiceRefusal(401, "ticket_unknown", "no such ticket, or it was used");
  if (typeof body.ticket !== "string" || typeof body.voice_session !== "string" || !body.ticket || !body.voice_session) throw unknown();
  const ticketHash = sha256(body.ticket);
  const ticket = (await deps.store.get(keys.ticket(ticketHash))) as { tenant?: string; call?: string } | undefined;
  if (!ticket?.tenant || !ticket.call) throw unknown();
  await deps.store.remove(keys.ticket(ticketHash));
  const key = keys.call(ticket.tenant, ticket.call);
  const record = (await deps.store.get(key)) as VoiceCall | undefined;
  if (!record || record.state !== "minted" || Date.parse(record.expires_at) <= now.getTime() || !voiceOn(config, record.tenant, record.kind)) throw unknown();
  if (now.getTime() - Date.parse(record.minted_at) > VOICE.ticketMs) throw unknown();
  if (!sameHash(record.ticket_sha256, ticketHash) || !sameHash(record.session_sha256, sha256(body.voice_session))) throw unknown();
  const secret = randomBytes(32).toString("base64url");
  const next: VoiceCall = { ...record, state: "open", opened_at: now.toISOString(), credential_sha256: sha256(secret) };
  if (!await deps.store.swap(key, record, next, new Date(record.expires_at))) throw unknown();
  // The hold opens with the call: its clock starts here. A hold that won't open (KIFF unreachable, or settled already
  // because nothing opened it in time) ends the call before the relay gets its credential.
  if (!record.hold || !record.hold_key || await useHold(deps, record.hold, record.hold_key, "open") !== "ok") {
    await endRecord(deps, record.tenant, record.call, "error", 0, now);
    throw new VoiceRefusal(503, "voice_unavailable", "the call's minutes couldn't be opened; start the call again");
  }
  await deps.store.put(keys.credential(sha256(secret)), { tenant: record.tenant, call: record.call }, new Date(record.expires_at));
  return {
    call: record.call, taf: record.taf, agent: record.agent, lang: record.lang, car: record.car,
    ...(record.name ? { name: record.name } : {}), ...(record.zone ? { zone: record.zone } : {}),
    credential: `${record.call}.${secret}`, max_seconds: record.max_seconds, max_reason: record.max_reason ?? "time", expires_at: record.expires_at,
    check_every_seconds: VOICE.checkSeconds,
  };
}

/** The routes a call's session reaches, each only for its own taf or its own call. Everything else is refused. */
function voiceRoute(method: string, path: string): { taf?: string; call?: string } | undefined {
  const p = path.split("/").filter(Boolean);
  if (p[0] !== "v1") return undefined;
  if (p[1] === "tafs" && p.length >= 4) {
    const taf = p[2]!, action = p[3];
    if (method === "POST" && p.length === 4 && (action === "messages" || action === "stop" || action === "steer")) return { taf };
    if (method === "POST" && p.length === 5 && action === "messages" && p[4] === "stream") return { taf };
    if (method === "GET" && (p.length === 4 || p.length === 5) && action === "conversation") return { taf };
    return undefined;
  }
  if (p[1] === "voice" && p[2] === "calls" && p.length === 5 && method === "POST" && (p[4] === "check" || p[4] === "turns")) return { call: p[3]! };
  return undefined;
}

/**
 * Every use of a call's session: only the call's routes, for its own taf, with the call's credential, against the
 * call's record while it's open, with the person's consent still given. A refusal here is the relay's cue to end.
 */
export async function voiceGate(deps: VoiceDeps | undefined, me: KIFFIdentity, method: string, path: string, credential: string, sessionToken: string, now: Date): Promise<VoiceCall> {
  const scope = () => new VoiceRefusal(403, "voice_call_scope", "a voice call reaches only its own taf's chat");
  const ended = () => new VoiceRefusal(403, "voice_call_ended", "this voice call has ended");
  if (!deps || !me.voice) throw scope();
  const route = voiceRoute(method, path);
  if (!route || (route.taf !== undefined && route.taf !== me.voice.taf)) throw scope();
  const dot = credential.indexOf(".");
  const call = dot > 0 ? credential.slice(0, dot) : "";
  if (!call || (route.call !== undefined && route.call !== call)) throw ended();
  const config = await deps.config();
  const record = (await deps.store.get(keys.call(me.tenantID, call))) as VoiceCall | undefined;
  if (!record || record.state !== "open" || Date.parse(record.expires_at) <= now.getTime() || !voiceOn(config, me.tenantID, record.kind)) throw ended();
  if (record.subject !== me.subject || record.taf !== me.voice.taf || record.agent !== me.voice.agent) throw ended();
  if (!sameHash(record.credential_sha256, sha256(credential.slice(dot + 1))) || !sameHash(record.session_sha256, sha256(sessionToken))) throw ended();
  if (!inForce(await consentOf(deps, me))) {
    await endRecord(deps, me.tenantID, call, "consent", undefined, now);
    throw new VoiceRefusal(403, "consent_a", "voice was turned off");
  }
  return record;
}

/** The seconds to count: never fewer than reported before, nor more than the call could have lasted. */
function countable(record: VoiceCall, reported: unknown, now: Date): number {
  const asked = typeof reported === "number" && Number.isFinite(reported) ? Math.floor(reported) : record.seconds;
  const opened = Date.parse(record.opened_at ?? record.minted_at);
  const lasted = Math.floor((now.getTime() - opened) / 1000) + VOICE.checkSeconds;
  return Math.max(record.seconds, Math.min(asked, record.max_seconds, lasted));
}

/**
 * The latest a call's record, credential and open call may live: what its hold has paid for, from its open, with a
 * check's length and a minute's grace, as KIFF bounds the call's voice session (CoveredUntil plus a minute).
 */
function coveredEnd(record: VoiceCall): number {
  return paidUntil(record) + 60_000;
}

/** When the hold's seconds are used, from the call's open, with a check's length: a check from then ends the call. */
function paidUntil(record: VoiceCall): number {
  return Date.parse(record.opened_at ?? record.minted_at) + (record.max_seconds + VOICE.checkSeconds) * 1000;
}

/** Ends a call's record (the given seconds counted first), and frees the account's open call if it's this one. */
async function endRecord(deps: VoiceDeps, tenant: string, call: string, reason: string, reported: unknown, now: Date): Promise<VoiceCall | undefined> {
  const key = keys.call(tenant, call);
  for (let attempt = 0; attempt < 8; attempt++) {
    const record = (await deps.store.get(key)) as VoiceCall | undefined;
    if (!record) break;
    if (record.state === "ended") return record;
    const seconds = record.state === "open" ? countable(record, reported, now) : 0;
    const next: VoiceCall = { ...withoutKey(record), state: "ended", ended_at: now.toISOString(), reason, seconds };
    // An ended record holds nothing open (no key, and its credential reads as ended): it's kept for the relay's end
    // and the call's turns to find, as long as an open one would have been.
    const keep = new Date(Math.max(Date.parse(record.expires_at), now.getTime() + VOICE.recordMs));
    if (await deps.store.swap(key, record, { ...next, expires_at: keep.toISOString() }, keep)) {
      if (record.hold && record.hold_key) await settleHold(deps, record.hold, record.hold_key, seconds);
      await addToDay(deps, tenant, seconds - record.seconds, now);
      await freeOpen(deps, tenant, call);
      return next;
    }
  }
  await freeOpen(deps, tenant, call);
  return undefined;
}

async function freeOpen(deps: VoiceDeps, tenant: string, call: string): Promise<void> {
  const open = (await deps.store.get(keys.open(tenant))) as OpenCall | undefined;
  if (open?.call === call) await deps.store.remove(keys.open(tenant));
}

/**
 * POST /v1/voice/calls/{call}/check {seconds}: the relay's report every VOICE.checkSeconds. The seconds since its last
 * report count in the day; the count reaches KIFF's hold. With under VOICE.extendBelowSeconds of the hold left, KIFF is
 * asked for more of it (extendCall). Each check renews the call's record, its credential and the account's open call
 * for VOICE.recordMs, never past what the hold has paid for (coveredEnd): only an open call's, so a check after the
 * call's end renews nothing (voiceGate refuses it first), and a check once the hold's seconds are used (paidUntil)
 * ends the call as `credits`.
 * It answers how long the call may still last, whether KIFF may give more (`more`), and the credits a minute. A
 * refusal (in voiceGate) ends the call.
 */
export async function checkCall(deps: VoiceDeps, record: VoiceCall, body: Record<string, unknown>, now: Date) {
  const key = keys.call(record.tenant, record.call);
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = (await deps.store.get(key)) as VoiceCall | undefined;
    if (!current || current.state !== "open" || Date.parse(current.expires_at) <= now.getTime()) {
      throw new VoiceRefusal(403, "voice_call_ended", "this voice call has ended");
    }
    const seconds = countable(current, body.seconds, now);
    // Past what the hold paid for (KIFF gave no more in time): the call ends here, and nothing is renewed.
    const covered = coveredEnd(current);
    if (now.getTime() >= paidUntil(current)) {
      await endRecord(deps, record.tenant, record.call, "credits", seconds, now);
      throw new VoiceRefusal(403, "voice_call_ended", "this voice call has ended");
    }
    const expires = new Date(Math.min(now.getTime() + VOICE.recordMs, covered));
    const next: VoiceCall = { ...current, seconds, checked_at: now.toISOString(), expires_at: expires.toISOString() };
    if (await deps.store.swap(key, current, next, expires)) {
      await addToDay(deps, record.tenant, seconds - current.seconds, now);
      await renewCall(deps, next, expires);
      // The count reaches the hold too. A hold KIFF refuses (settled: it heard nothing for 90 s) ends the call; one
      // KIFF didn't answer isn't acknowledged, and the relay ends a call with no acknowledged check for 30 s.
      const held = current.hold && current.hold_key ? await useHold(deps, current.hold, current.hold_key, "check", seconds) : "refused";
      if (held === "refused") {
        await endRecord(deps, record.tenant, record.call, "credits", seconds, now);
        throw new VoiceRefusal(403, "voice_call_ended", "this voice call has ended");
      }
      if (held === "unavailable") throw new VoiceRefusal(503, "voice_busy", "try the check again");
      const after = next.max_seconds - seconds < VOICE.extendBelowSeconds && !next.last ? await extendCall(deps, next, now) : next;
      // The included seconds are used first, so what's left of them is the start's less the seconds counted: the call
      // screen's minutes line follows it, and turns to the credits line at 0.
      const included = typeof after.included === "number" ? { included_seconds_left: Math.max(0, after.included - seconds) } : {};
      return { left_seconds: Math.max(0, after.max_seconds - seconds), seconds, more: !after.last, ...(after.rate ? { credits_per_minute: after.rate } : {}), ...included };
    }
  }
  throw new VoiceRefusal(503, "voice_busy", "try the check again");
}

/** The call's credential and the account's open call, renewed with its record: until expires, while it's this call. */
async function renewCall(deps: VoiceDeps, record: VoiceCall, expires: Date): Promise<void> {
  if (record.credential_sha256) await deps.store.put(keys.credential(record.credential_sha256), { tenant: record.tenant, call: record.call }, expires);
  const open = (await deps.store.get(keys.open(record.tenant))) as OpenCall | undefined;
  if (open?.call === record.call) await deps.store.swap(keys.open(record.tenant), open, open, expires);
}

/** KIFF's answer to an extend: the hold's new length, no more (the credits are used), the call's end, or try again. */
type ExtendAnswer = { kind: "ok"; max: number } | { kind: "no_more" } | { kind: "ended"; reason: string } | { kind: "later" };

/**
 * One extend of the call's hold, with its key and an idempotency key that names the hold's length it starts from, so a
 * check retried after KIFF took the extend asks the same one again and KIFF takes it once.
 */
async function extendHold(deps: VoiceDeps, hold: string, key: string, from: number): Promise<ExtendAnswer> {
  if (!deps.kiff) return { kind: "later" };
  try {
    const res = await deps.kiff.fetch(`${deps.kiff.base}/v1/voice/holds/${encodeURIComponent(hold)}/extend`, {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "idempotency-key": `${hold}:${from}`, accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    const j = (await res.json().catch(() => ({}))) as { max_seconds?: unknown; error?: unknown };
    if (res.ok) return typeof j.max_seconds === "number" && Number.isFinite(j.max_seconds) ? { kind: "ok", max: j.max_seconds } : { kind: "later" };
    if (res.status === 402) return { kind: "no_more" };
    if (res.status === 409 && j.error === "voice_session_ended") return { kind: "ended", reason: "signed_out" };
    // KIFF's hold still covers more than its margin: nothing is wrong, and the next check asks again.
    if (res.status === 409 && j.error === "voice_extend_early") return { kind: "later" };
    // A KIFF without the route (404 on its path, 503 unavailable) or one that's busy: the call goes on to its hold's end.
    if (res.status === 409 || (res.status === 404 && j.error === "voice_hold_not_found")) return { kind: "ended", reason: "error" };
    return { kind: "later" };
  } catch {
    return { kind: "later" };
  }
}

/**
 * Asks KIFF for more of the open call's hold and keeps what it gave in the call's record. An extend that adds less than
 * VOICE.extendSeconds, or that KIFF refuses for credits, is the last: the call ends at its hold's end. One KIFF didn't
 * answer is asked again at the next check. KIFF ending the call's session ends the call.
 */
async function extendCall(deps: VoiceDeps, record: VoiceCall, now: Date): Promise<VoiceCall> {
  if (!record.hold || !record.hold_key) return record;
  const answer = await extendHold(deps, record.hold, record.hold_key, record.max_seconds);
  if (answer.kind === "later") return record;
  if (answer.kind === "ended") {
    await endRecord(deps, record.tenant, record.call, answer.reason, record.seconds, now);
    throw new VoiceRefusal(403, "voice_call_ended", "this voice call has ended");
  }
  const key = keys.call(record.tenant, record.call);
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = (await deps.store.get(key)) as VoiceCall | undefined;
    if (!current || current.state !== "open") return record;
    const max = answer.kind === "ok" ? Math.max(current.max_seconds, answer.max) : current.max_seconds;
    const last = answer.kind === "no_more" || max - current.max_seconds < VOICE.extendSeconds;
    // What KIFF added is paid for: the record, its credential and the open call live to the new covered end.
    const grown = { ...current, max_seconds: max };
    const expires = new Date(Math.max(Date.parse(current.expires_at), Math.min(now.getTime() + VOICE.recordMs, coveredEnd(grown))));
    const next: VoiceCall = { ...grown, max_reason: "credits", expires_at: expires.toISOString(), ...(last ? { last: true as const } : {}) };
    if (await deps.store.swap(key, current, next, expires)) {
      await renewCall(deps, next, expires);
      return next;
    }
  }
  return record;
}

const END_REASONS = new Set(["hangup", "quiet", "time", "day", "credits", "consent", "signed_out", "error"]);

/**
 * The relay's end of a call, with its own Entra token and the call's credential: it ends the call whatever became of
 * the call's session (a sign-out, a removed device), so the call is settled at once and the account freed.
 */
export async function relayCall(deps: VoiceDeps, relayToken: string, credential: string, call: string, now: Date): Promise<VoiceCall> {
  const config = await deps.config();
  if (!config.relay) throw new VoiceRefusal(403, "voice_off", "voice calls aren't on");
  await verifyRelayToken(relayToken, config.relay, now);
  const ended = () => new VoiceRefusal(403, "voice_call_ended", "this voice call has ended");
  const dot = credential.indexOf(".");
  if (dot <= 0 || credential.slice(0, dot) !== call) throw ended();
  const secretHash = sha256(credential.slice(dot + 1));
  const found = (await deps.store.get(keys.credential(secretHash))) as { tenant?: string; call?: string } | undefined;
  if (!found?.tenant || found.call !== call) throw ended();
  const record = (await deps.store.get(keys.call(found.tenant, call))) as VoiceCall | undefined;
  if (!record || !sameHash(record.credential_sha256, secretHash)) throw ended();
  return record;
}

/** POST /v1/voice/calls/{call}/end {seconds, reason}: the call's last count, and the account's open call freed. */
export async function endCall(deps: VoiceDeps, record: VoiceCall, body: Record<string, unknown>, now: Date) {
  const reason = typeof body.reason === "string" && END_REASONS.has(body.reason) ? body.reason : "error";
  const ended = await endRecord(deps, record.tenant, record.call, reason, body.seconds, now);
  return { ended: true, seconds: ended?.seconds ?? record.seconds, reason: ended?.reason ?? reason };
}

/** One turn of a call as it was said: the person's words, or the voice's own. */
export interface SpokenTurn {
  by: "person" | "voice";
  text: string;
  at: string;
}

const TURN_FIELDS = new Set(["by", "text", "at"]);

/**
 * A turns post's body, `{turns: [{by, text, at}]}` and nothing else: no field may name a chat, a taf, a person or an
 * account, which all come from the call's record. Anything else in the body or a turn is refused, so a client that
 * sends one finds out at once. Each turn's words are masked as a typed message's are and cut at VOICE.turnChars, and
 * its time is kept within the call. A turn with no words is left out.
 */
export function spokenTurns(body: Record<string, unknown>, record: VoiceCall, now: Date, mask: (said: string) => string): SpokenTurn[] {
  const bad = (why: string) => new VoiceRefusal(400, "voice_turns_invalid", why);
  if (Object.keys(body).some((k) => k !== "turns")) throw bad("a turns post carries only turns");
  if (!Array.isArray(body.turns) || body.turns.length === 0) throw bad("turns is a list of the call's turns");
  if (body.turns.length > VOICE.turnsPerPost) throw bad(`at most ${VOICE.turnsPerPost} turns in one post`);
  const from = Date.parse(record.opened_at ?? record.minted_at);
  const out: SpokenTurn[] = [];
  for (const t of body.turns as unknown[]) {
    if (!t || typeof t !== "object" || Array.isArray(t)) throw bad("a turn is {by, text, at}");
    const turn = t as Record<string, unknown>;
    if (Object.keys(turn).some((k) => !TURN_FIELDS.has(k))) throw bad("a turn carries only by, text and at");
    if (turn.by !== "person" && turn.by !== "voice") throw bad("a turn is by the person or the voice");
    if (typeof turn.text !== "string") throw bad("a turn's text is words");
    const said = typeof turn.at === "string" ? Date.parse(turn.at) : NaN;
    if (Number.isNaN(said)) throw bad("a turn's at is a time");
    const text = mask(turn.text).trim().slice(0, VOICE.turnChars);
    if (!text) continue;
    out.push({ by: turn.by, text, at: new Date(Math.min(Math.max(said, from), now.getTime())).toISOString() });
  }
  return out;
}

/**
 * The turns of a post the call may still write, counted on its record first: past VOICE.turnsPerCall none is. Only an
 * open call's, and none while TAFS_VOICE_TURNS isn't on. Counted before they're written, so a write that fails still
 * uses them up: the cap is never passed, whatever fails.
 */
export async function takeTurns(deps: VoiceDeps, record: VoiceCall, turns: SpokenTurn[], now: Date): Promise<{ take: SpokenTurn[]; dropped: number; chat?: string }> {
  if (!turns.length || (await deps.config()).turns !== true) return { take: [], dropped: 0 };
  const key = keys.call(record.tenant, record.call);
  const first = (await deps.store.get(key)) as VoiceCall | undefined;
  if (!first || first.state !== "open") throw new VoiceRefusal(403, "voice_call_ended", "this voice call has ended");
  // The day's turns first, then the call's: a day reserved and then not used is only counted, never passed.
  const want = Math.min(turns.length, Math.max(0, VOICE.turnsPerCall - (first.turns ?? 0)));
  const got = want ? await reserveDayTurns(deps, record.tenant, want, now) : 0;
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = (await deps.store.get(key)) as VoiceCall | undefined;
    if (!current || current.state !== "open") throw new VoiceRefusal(403, "voice_call_ended", "this voice call has ended");
    const used = current.turns ?? 0;
    const take = turns.slice(0, Math.min(got, Math.max(0, VOICE.turnsPerCall - used)));
    if (!take.length) return { take, dropped: turns.length, ...(current.chat ? { chat: current.chat } : {}) };
    if (await deps.store.swap(key, current, { ...current, turns: used + take.length }, new Date(current.expires_at))) {
      return { take, dropped: turns.length - take.length, ...(current.chat ? { chat: current.chat } : {}) };
    }
  }
  throw new VoiceRefusal(503, "voice_busy", "try the turns again");
}

/** Takes up to `want` of the account's turns for today (VOICE.turnsPerDay), read and written as one change: how many it got. */
async function reserveDayTurns(deps: VoiceDeps, tenant: string, want: number, now: Date): Promise<number> {
  const key = keys.dayTurns(tenant, utcDay(now));
  const expires = new Date(now.getTime() + 2 * 86_400_000);
  for (let attempt = 0; attempt < 8; attempt++) {
    const prev = await deps.store.get(key);
    const used = typeof prev === "number" ? prev : 0;
    const got = Math.min(want, Math.max(0, VOICE.turnsPerDay - used));
    if (!got) return 0;
    if (await deps.store.swap(key, prev === undefined ? undefined : prev, used + got, expires)) return got;
  }
  throw new VoiceRefusal(503, "voice_busy", "try the turns again");
}

/** Keeps the chat the call's first turns went to, so its later ones go there too. One already kept stays. */
export async function keepCallChat(deps: VoiceDeps, record: VoiceCall, chat: string): Promise<void> {
  const key = keys.call(record.tenant, record.call);
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = (await deps.store.get(key)) as VoiceCall | undefined;
    if (!current || current.chat || !chat) return;
    if (await deps.store.swap(key, current, { ...current, chat }, new Date(current.expires_at))) return;
  }
}
