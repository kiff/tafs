import { LANGUAGES, type Lang, wordsIn } from "./words/index.js";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { apsFor, levelOf } from "./levels.js";
import { parseKinds, type AlertKind, type AlertKinds } from "./alert-preferences.js";
import { briefTimes } from "./brief.js";
import { errorKind } from "./logsafe.js";
import { shownName } from "./doors/text.js";
import bidiRAl from "../../../contracts/unicode/bidi-r-al.json" with { type: "json" };

/**
 * Alerts that reach a closed app: KIFF tells tafs cloud when a call is held
 * for the owner, and tafs cloud tells the owner's phones through Apple push.
 *
 *   1. The phone registers its account's alert target in KIFF (a signed
 *      setup call, so it needs Face ID), pointed at /v1/kiff/alerts. KIFF
 *      shows the target's signing secret once, to the phone.
 *   2. The phone hands tafs cloud its push token and that secret
 *      (POST /v1/push). The secret checks KIFF's deliveries; the token is
 *      where they go.
 *   3. KIFF posts each held call, signed (KIFF-Signature). tafs cloud checks
 *      the signature against the account's secrets and pushes to its phones:
 *      a visible alert when a call is held, a silent one when it is answered
 *      so the phone can clear that alert.
 *
 * An alert carries no request parameters (KIFF never sends them): the phone
 * reads the held call itself from KIFF, with its own session.
 */

/**
 * Which push service a device's token belongs to: Apple's for an iPhone, an iPad or the Mac 13+ app (`ios`, the iPhone
 * app's topic), and for macOS 12's own app (`macos`, its own topic, `bot.tafs.macos`); Google's for an Android phone.
 */
export type Platform = "ios" | "android" | "macos";

/** A phone that gets an account's alerts. */
export interface Device {
  /** The push token: APNs's, hex, for an iPhone or a Mac; Firebase Cloud Messaging's registration token for an Android phone. */
  token: string;
  /** Which push service the token belongs to. A phone registered before Android is an iPhone. */
  platform?: Platform;
  /** Which APNs a build's token belongs to: Xcode builds sandbox, TestFlight and the App Store production. An Android phone is always production. */
  environment: "sandbox" | "production";
  /** The KIFF person who registered it. */
  subject: string;
  /** Whether that person may answer held calls (holds.answer): only their phones are alerted. */
  answers: boolean;
  /** Whether that person may add tasks (billing.manage): only their phones hear of a member's request. */
  addsTasks?: boolean;
  /** Whether that person may manage Cards (cards.manage): only their phones hear who wrote to a door. */
  manages?: boolean;
  /** The person turned off Sound for alerts on this phone: each alert arrives quietly (see `silencing`). */
  silent?: boolean;
  /**
   * False for a phone registered for background pushes only (`alerts: false`): one that serves a watch with alerts off. It
   * gets every silent change (a taf's chat, a watch request, the watch Inbox, a live update), and never a visible alert.
   */
  alerts?: false;
  kinds?: AlertKinds;
  /** The language its app showed when it registered (Accept-Language): its alerts come in it (docs/languages.md). */
  lang?: string;
  /**
   * The KIFF session that registered it (KIFF's `session_id`): the row goes when KIFF says that session ended
   * (`session_ended`), so a phone signed out while its alerts couldn't be taken back stops getting them. Absent on a row
   * registered before KIFF named its session: that row keeps the membership rule, and goes once it hasn't registered again
   * in `SESSIONLESS_DEVICE_DAYS`.
   */
  session?: string;
  /**
   * KIFF's id for this phone (`dev_…`), read from KIFF with the registering session (`readThisDevice`), never taken from
   * the app: a computer's ask names it, and only that phone hears of the ask. Absent when it couldn't be read: such a row
   * still hears of its person's asks, and finds none that aren't its own.
   */
  kiffDevice?: string;
  at: string;
}

/** A phone's language for its alerts: one of the eight it registered with, else English. */
export function deviceLang(d: Pick<Device, "lang">): Lang {
  return (LANGUAGES as readonly string[]).includes(d.lang ?? "") ? (d.lang as Lang) : "en";
}

export interface PushStore {
  /** An account's phones, and the signing secrets of the KIFF targets its phones registered. */
  get(tenant: string): Promise<{ devices: Device[]; secrets: string[] }>;
  addDevice(tenant: string, device: Device): Promise<void>;
  removeDevice(tenant: string, token: string): Promise<void>;
  /**
   * Keeps a target's secret. Several are kept (the newest few): two phones
   * setting up at once each get a secret, and KIFF keeps one of the targets,
   * whichever replaced the other last. Every secret here was issued by KIFF
   * for a target at this URL on this account, so any of them may sign.
   */
  addSecret(tenant: string, targetID: string, secret: string, at: string): Promise<void>;
}

/** What tafs cloud asks APNs to deliver. */
export interface Notification {
  /** A visible alert's preference; background synchronization is never suppressed. */
  preference?: AlertKind;
  /** "alert" shows; "background" wakes the app without showing anything. */
  kind: "alert" | "background";
  payload: Record<string, unknown>;
  /** One alert per held call: a later push with the same id replaces it. */
  collapseID?: string;
  /** APNs stops trying after this; a held call isn't worth showing once it has expired. */
  expiresAt?: Date;
  /** What goes instead to a phone that shows none of this alert (alerts off, or its kind turned off): a silent push. */
  quietly?: Notification;
}

export interface Sender {
  /** "gone": APNs says the token is no longer valid, so the phone is forgotten. */
  send(device: Device, n: Notification): Promise<"sent" | "gone" | "failed">;
}

/**
 * A sender that keeps the phones whose Sound for alerts is off quiet: an alert
 * still arrives, in Notification Center and the badge, with no sound, banner or
 * Time Sensitive. Every push goes through it, so no kind of alert is missed.
 */
export function silencing(sender: Sender): Sender {
  return { send: (device, n) => sendNotification(sender, device, n) };
}

/** Whether a phone shows this alert at all: one whose person turned its kind off, or that takes background pushes alone, hears of it unseen. */
const showsAlert = (device: Device, n: Notification): boolean =>
  n.kind === "alert" && device.alerts !== false && !(n.preference && device.kinds?.[n.preference] === false);

/** An opted-out kind is handled successfully, so delivery retries cannot send it later. */
export function sendNotification(sender: Sender, device: Device, n: Notification): Promise<"sent" | "gone" | "failed"> {
  // Nothing shows on a phone that turned the kind off, or registered for background pushes only.
  if (n.kind === "alert" && !showsAlert(device, n)) {
    return n.quietly ? sendNotification(sender, device, n.quietly) : Promise.resolve("sent");
  }
  return sender.send(device, inDirectionFor(device, quietFor(device, n)));
}

/**
 * Direction marks that may already open a paragraph. A paragraph the rule marks loses them before its own U+200F goes in,
 * so it's never doubled. One the rule doesn't mark loses only those of class R or AL (RIGHT_TO_LEFT_MARKS), which would
 * turn it right to left; a leading U+200E stays, since in a paragraph of figures alone ("10:30 – 11:00") it's what keeps
 * the order as written. An isolate or embedding stays whole, with its closing character.
 */
const LEADING_MARKS = /^[\u061c\u200e\u200f]+/u;
/** U+200F (class R) and U+061C (class AL): the direction marks that would turn a paragraph right to left. */
const RIGHT_TO_LEFT_MARKS = /[\u061c\u200f]/gu;
/**
 * The direction marks themselves (U+200E, U+200F, U+061C). U+200F is bidi class R and U+061C AL, but a mark never decides a
 * paragraph's direction: the rule reads the paragraph without them (contracts/flows/rtl-lines.json).
 */
const DIRECTION_MARKS = /[\u061c\u200e\u200f]/gu;
/** A paragraph separator (bidi class B), kept as a part of its own when a line is split at it. */
const PARAGRAPH_SEPARATOR = /([\n\r\u001c-\u001e\u0085\u2029])/u;

/**
 * The code points Unicode marks strong right to left (bidi class R or AL), as sorted [first, last] ranges, generated from
 * the Unicode Character Database (scripts/bidi_rtl_table.py): JavaScript has no lookup for a character's bidi class.
 */
const STRONG_RIGHT_TO_LEFT: ReadonlyArray<readonly number[]> = bidiRAl.ranges;

/**
 * Whether a paragraph holds a character of bidi class R or AL, whatever its script, letter or not (the Arabic question
 * mark counts; Arabic-Indic digits don't): only such a paragraph is marked, so a taf named "Refunds!" alone keeps its "!"
 * at the end (contracts/flows/rtl-lines.json).
 */
export function holdsStrongRightToLeft(p: string): boolean {
  for (const ch of p) {
    const cp = ch.codePointAt(0) as number;
    let lo = 0;
    let hi = STRONG_RIGHT_TO_LEFT.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const range = STRONG_RIGHT_TO_LEFT[mid] as readonly number[];
      if (cp < (range[0] as number)) hi = mid - 1;
      else if (cp > (range[1] as number)) lo = mid + 1;
      else return true;
    }
  }
  return false;
}

/** Whether a language is written right to left, from CLDR's own data (Intl.Locale's text info), not a list of ours. */
export function rightToLeft(lang: string): boolean {
  try {
    const l = new Intl.Locale(lang) as Intl.Locale & { getTextInfo?: () => { direction?: string }; textInfo?: { direction?: string } };
    return (l.getTextInfo?.() ?? l.textInfo)?.direction === "rtl";
  } catch {
    return false;
  }
}

/**
 * `n` as it reaches `device`: on an iPhone, iPad or Mac whose language runs right to left, an alert's title, subtitle and
 * body each start with U+200F when they hold a character of bidi class R or AL. iOS lays a notification out by its first strong
 * letter, and no app code runs in between (only a held call's push passes through the app's extension), so "taf بانتظارك"
 * or a line that starts with a taf's name would read left to right. A line with no such character, such as a title
 * that is a taf's English name alone, is left as it is. Android builds its notifications in the app, which sets their
 * direction itself.
 */
export function inDirectionFor(device: Device, n: Notification): Notification {
  const aps = n.payload.aps as Record<string, unknown> | undefined;
  if (device.platform === "android" || n.kind !== "alert" || !aps || !rightToLeft(deviceLang(device))) return n;
  // Each paragraph on its own: a newline or any other paragraph separator (bidi class B) starts a new one, which iOS lays out
  // by its own first strong letter, so a Latin first paragraph would leave an Arabic second one unmarked.
  // A mark the paragraph already had never decides it: a paragraph the rule doesn't mark loses a leading U+200F or U+061C.
  const paragraph = (p: string) =>
    holdsStrongRightToLeft(p.replace(DIRECTION_MARKS, ""))
      ? `\u200f${p.replace(LEADING_MARKS, "")}`
      : p.replace(LEADING_MARKS, (lead) => lead.replace(RIGHT_TO_LEFT_MARKS, ""));
  const mark = (s: unknown) => (typeof s === "string" ? s.split(PARAGRAPH_SEPARATOR).map((p, i) => (i % 2 ? p : paragraph(p))).join("") : s);
  const a = aps.alert;
  const alert = typeof a === "string"
    ? mark(a)
    : a && typeof a === "object"
      ? { ...(a as Record<string, unknown>), ...Object.fromEntries((["title", "subtitle", "body"] as const).filter((k) => k in (a as object)).map((k) => [k, mark((a as Record<string, unknown>)[k])])) }
      : a;
  return { ...n, payload: { ...n.payload, aps: { ...aps, alert } } };
}

/** `n` as it reaches `device`: as sent, or quiet where the phone asked for no sound. */
export function quietFor(device: Device, n: Notification): Notification {
  const aps = n.payload.aps as Record<string, unknown> | undefined;
  if (!device.silent || n.kind !== "alert" || !aps) return n;
  const { sound: _sound, ...rest } = aps;
  return { ...n, payload: { ...n.payload, aps: { ...rest, ...apsFor("quiet") } } };
}

/**
 * A sender that sends each phone's alert through its own push service: Apple's (an iPhone's or a Mac's, each on its own
 * topic: `apnsSender`), or Google's for an Android phone. An Android phone with no Google sender is never alerted
 * ("failed", so KIFF tries again): registration refuses one there.
 */
export function routing(senders: { ios: Sender; android?: Sender }): Sender {
  return {
    send: (device, n) => device.platform === "android"
      ? (senders.android ? senders.android.send(device, n) : Promise.resolve("failed" as const))
      : senders.ios.send(device, n),
  };
}

/** How long a device row registered without a person is kept: its app registers again at launch, which gives it one. */
export const UNOWNED_DEVICE_DAYS = 30;

/**
 * How long a person's device row that names no session is kept since it last registered: KIFF's longest phone session
 * (90 days). Its app registers again at each launch, with its session from then on; a phone never opened again goes.
 */
export const SESSIONLESS_DEVICE_DAYS = 90;

/** The capabilities a device's alerts follow: `answers`, `addsTasks` and `manages`. */
export const ALERT_CAPABILITIES = ["holds.answer", "billing.manage", "cards.manage"] as const;

/**
 * The account's alert devices against its people as KIFF lists them now. A device whose person isn't an active member
 * (removed, suspended, or not listed) is dropped. The others keep only what their person's role still allows
 * (`answers`: holds.answer, `addsTasks`: billing.manage, `manages`: cards.manage): this only narrows a device, never
 * widens it, since a registration may have been given less than the role, and a member listed without capabilities
 * isn't narrowed at all. A row registered without a person is dropped once it's older than `UNOWNED_DEVICE_DAYS` (or
 * carries no date, as only the oldest rows do), and left as it is until then. A person's row that names no session goes
 * once it hasn't registered in `SESSIONLESS_DEVICE_DAYS`.
 */
export function reconcileDevices(devices: Device[], members: Array<{ subject: string; status: string; capabilities?: string[] }>, now = new Date()): { remove: string[]; update: Device[] } {
  const active = new Map(members.filter((m) => m.status === "active").map((m) => [m.subject, m.capabilities ? new Set(m.capabilities) : undefined]));
  const remove: string[] = [];
  const update: Device[] = [];
  for (const d of devices) {
    if (!d.subject) {
      const at = Date.parse(d.at);
      if (!Number.isFinite(at) || now.getTime() - at > UNOWNED_DEVICE_DAYS * 86_400_000) remove.push(d.token);
      continue;
    }
    if (!active.has(d.subject)) { remove.push(d.token); continue; }
    // A row that names no session, not registered again in a session's lifetime: no session that registered it is left.
    // Only a dated row: a person's row always carries its registration's date, and one without is never silenced on a guess.
    if (!d.session) {
      const at = Date.parse(d.at);
      if (Number.isFinite(at) && now.getTime() - at > SESSIONLESS_DEVICE_DAYS * 86_400_000) { remove.push(d.token); continue; }
    }
    const caps = active.get(d.subject);
    if (!caps) continue;
    const answers = d.answers && caps.has("holds.answer");
    const addsTasks = d.addsTasks === true && caps.has("billing.manage");
    const manages = d.manages === true && caps.has("cards.manage");
    if (d.answers !== answers || (d.addsTasks === true) !== addsTasks || (d.manages === true) !== manages) {
      update.push({ ...d, answers, addsTasks, manages });
    }
  }
  return { remove, update };
}

export class PushError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** How far KIFF's signing time may be from ours: a replay older than this is refused. */
export const SIGNATURE_TOLERANCE_SECONDS = 300;
/** How long a delivered event is remembered per phone, so KIFF's retries don't alert it twice. */
export const DEDUPE_HOURS = 72;
/**
 * How long a phone's delivery is held while it is being sent. If this run dies
 * mid-send, the claim lapses and KIFF's retry sends it.
 */
export const IN_FLIGHT_SECONDS = 120;
/** Most phones an account keeps alerts for. */
export const MAX_DEVICES = 50;

/** KIFF's alert outcomes a phone acts on: a call held for its owner, and that call answered. */
const HELD = "owner_required";
const ANSWERED = "hold_answered";
/** A member asked the account's admins for more tasks. */
export const PACK_REQUESTED = "pack_requested";
/** An admin answered a member's request: approved (a pack bought), declined or withdrawn. */
export const PACK_REQUEST_ANSWERED = "pack_request_answered";
/** A vendor ended the sign-in planque held for a taf's connection: the owner signs in again. */
export const CONNECTION_SIGNED_OUT = "connection_signed_out";
/**
 * KIFF's event that sessions ended (signed out, removed, revoked or expired): `session` names one, its id and its person.
 * Every alert row that session registered goes, and nothing else: it only removes, never adds or moves a row.
 */
export const SESSION_ENDED = "session_ended";
/**
 * KIFF's event that somebody came into the account: they accepted an invitation, or an admin let them back in. It names
 * them (`member.subject`), and no phone hears of it: what one person wrote to Coach leaves the account's tafs then.
 */
export const MEMBER_JOINED = "member_joined";
/**
 * KIFF's event that a computer a phone paired asks it to approve an act (Add this Mac, design/add-this-mac.md): `ask`
 * names the ask's id, KIFF's id for the phone it waits on, and the person. Never the request: the phone reads the ask
 * with its own session (`GET /v1/me/asks?for=me`).
 */
export const ASK_WAITING = "ask_waiting";
/** KIFF's event that the computer cancelled its ask: the phone it waited on takes its alert away. */
export const ASK_ENDED = "ask_ended";
/**
 * KIFF's event that somebody at a computer sent a request on to another of their phones: `ask` names that phone and that
 * computer. The person's other phones hear of it, so a phone that isn't theirs is never picked unseen.
 */
export const ASK_PASSED = "ask_passed";
/** The account's tafs used 80% of what the period has, or all of it and wait: once each a period. */
export const CREDITS_WARNING = "credits_warning";
/**
 * A refund a taf sent failed at the payment processor (its Card's room came back), a charge it
 * refunded was also refunded outside KIFF, or a refund the owner said didn't happen went through
 * after all (its Card's room was taken again): the kind, then the taf's agent, in `reasons`.
 */
export const REFUND_NOTICE = "refund_notice";
const REFUND_KINDS = ["refund_failed", "refunded_twice", "refund_after_no"] as const;

/**
 * Checks `KIFF-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>`
 * against any of `secrets`, over the body exactly as received.
 */
export function signedByKIFF(header: string, body: string, secrets: string[], now: Date): boolean {
  let t = "";
  const v1: string[] = [];
  for (const part of header.split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === "t" && v) t = v;
    if (k === "v1" && v && /^[0-9a-f]{64}$/.test(v)) v1.push(v);
  }
  if (!/^\d{1,12}$/.test(t) || v1.length === 0) return false;
  if (Math.abs(now.getTime() / 1000 - Number(t)) > SIGNATURE_TOLERANCE_SECONDS) return false;
  for (const secret of secrets) {
    const want = createHmac("sha256", secret).update(`${t}.${body}`).digest();
    for (const got of v1) if (timingSafeEqual(want, Buffer.from(got, "hex"))) return true;
  }
  return false;
}

interface AlertBody {
  tenant_id?: unknown;
  event_id?: unknown;
  outcome?: unknown;
  action?: unknown;
  entity_id?: unknown;
  /**
   * KIFF's word, from the operation's owner-approved profile, whether the held call moves money (`money_out`) and whether it
   * may wait to be read with others (`can_wait`: true only for a read, a draft, a write or bookkeeping; false when it moves
   * money or sends outside the company). Each is left out when KIFF can't tell. `title` is what people call the call's tool,
   * never the name its person signed, which can hold an account's.
   */
  hold?: { id?: unknown; expires_at?: unknown; title?: unknown; money_out?: unknown; can_wait?: unknown } | null;
  /** On an ask's alert: its id, KIFF's id for the phone it waits on, and the person (their sign-in subject). */
  ask?: { id?: unknown; phone?: unknown; subject?: unknown; expires_at?: unknown; computer_name?: unknown; phone_name?: unknown; phone_added_at?: unknown } | null;
  /** On a pack request's alerts: the request, who asked (their sign-in subject) and an admin's note. */
  request?: { id?: unknown; kind?: unknown; pack?: unknown; status?: unknown; asked_by?: unknown; note?: unknown } | null;
  /** On a credits warning: the share ("80" or "100") and, at 100, why the tafs wait. */
  reasons?: unknown;
  /** On a signed-out connection's alert: its grant, the taf's agent and the vendor's name for people. */
  connection?: { grant?: unknown; agent?: unknown; vendor?: unknown; reason?: unknown } | null;
  /**
   * On a held call's alerts, when KIFF names them: the people to tell, by sign-in
   * subject. KIFF leaves out whoever asked for the call, who may never answer it.
   */
  notify?: unknown;
}

/** The subjects KIFF names in an alert's notify, or undefined when it names none. */
function named(notify: unknown): Set<string> | undefined {
  if (!Array.isArray(notify)) return undefined;
  return new Set(notify.filter((s): s is string => typeof s === "string" && s !== ""));
}

export interface AlertDeps {
  push: PushStore;
  apns: Sender;
  /** Claims a key until a time; false while someone else holds it unexpired. */
  claim(key: string, until: Date): Promise<boolean>;
  /** Whether a key is held and unexpired. */
  held(key: string): Promise<boolean>;
  /** Holds a claimed key until a later time. */
  keep(key: string, until: Date): Promise<void>;
  release(key: string): Promise<void>;
  now: Date;
  /** The taf a KIFF agent runs, by its agent id: its id and name, for a signed-out connection's alert. */
  tafOf?(tenant: string, agent: string): Promise<{ id: string; name: string } | undefined>;
  /**
   * Whether a held call's alert waits for the account's brief instead of coming at once (heldWaitsForBrief). Left out
   * (no store to read the brief's times from), or false, the alert comes at once.
   */
  heldWaits?(tenant: string, hold: AlertBody["hold"]): Promise<boolean>;
}

/**
 * Whether a held call can wait for the next brief by tafs cloud's rules (design v2.1 §7: only the truly urgent alert at
 * once), from what KIFF's alert carries. Fail closed: it waits only when it's positively known that it can, which is
 * all of these: the account's brief times are known (`zone`), the call expires at or after the next brief, and KIFF says
 * it may wait (`hold.can_wait === true`: never a call that moves money or sends to someone outside, which is time-sensitive).
 * A field KIFF doesn't send, an unreadable expiry, or an account whose
 * brief was never read: at once, never a held call missed on a guess. "Ask me at once" is a taf's own setting in tafs
 * cloud, not KIFF's; a halted taf or a blocked connection holds no call, so those rules don't arise here.
 */
export function heldWaitsForBrief(hold: AlertBody["hold"], zone: string | undefined, now: Date): boolean {
  if (!hold || !zone) return false;
  if (hold.can_wait !== true || hold.money_out === true) return false;
  const expires = typeof hold.expires_at === "string" ? Date.parse(hold.expires_at) : Number.NaN;
  if (Number.isNaN(expires)) return false;
  return expires >= briefTimes(now, zone).next_at.getTime();
}

/**
 * Handles one delivery from KIFF. Unsigned or wrongly signed deliveries are
 * refused (401) before anything is sent. Each phone's delivery of an event has
 * two states, kept apart: delivered (72 hours: a retry never alerts it again)
 * and being sent (a 2-minute lease). Only when every phone is delivered is the
 * answer 200. A failed push answers 502 and a lease still running answers 503,
 * so KIFF keeps its retry; its next one (1, 5, 15 minutes…) comes after a lease
 * from a run that died has lapsed.
 */
export async function receiveAlert(signature: string, raw: string, deps: AlertDeps): Promise<Record<string, unknown>> {
  let body: AlertBody;
  try { body = JSON.parse(raw) as AlertBody; } catch { throw new PushError(400, "send KIFF's alert as JSON"); }
  const tenant = typeof body.tenant_id === "string" ? body.tenant_id : "";
  if (!tenant || !signature) throw new PushError(401, "not signed by KIFF");
  const { devices, secrets } = await deps.push.get(tenant);
  if (!signedByKIFF(signature, raw, secrets, deps.now)) throw new PushError(401, "not signed by KIFF");

  const outcome = typeof body.outcome === "string" ? body.outcome : "";
  // A session that ended: its rows go, where the account, the person and the session all match what each row recorded.
  if (outcome === SESSION_ENDED) {
    const ended = (body as { session?: { id?: unknown; subject?: unknown } }).session;
    const id = typeof ended?.id === "string" ? ended.id : "", subject = typeof ended?.subject === "string" ? ended.subject : "";
    if (!id || !subject) throw new PushError(400, "an ended session names its id and its person");
    const gone = devices.filter((d) => d.session === id && d.subject === subject);
    for (const d of gone) await deps.push.removeDevice(tenant, d.token);
    console.log(JSON.stringify({ event: "alert_devices_session_ended", tenant, removed: gone.length }));
    return { removed: gone.length };
  }
  if (outcome !== HELD && outcome !== ANSWERED && outcome !== PACK_REQUESTED && outcome !== PACK_REQUEST_ANSWERED && outcome !== CONNECTION_SIGNED_OUT &&
    outcome !== CREDITS_WARNING && outcome !== REFUND_NOTICE && outcome !== ASK_WAITING && outcome !== ASK_ENDED && outcome !== ASK_PASSED) return { ignored: outcome };
  const eventID = typeof body.event_id === "string" ? body.event_id : "";
  // Built per language, once each: every phone hears it in its own (docs/languages.md).
  let build: (lang: Lang) => Notification | undefined;
  let to: (d: Device) => boolean;
  // Whether a row of the person's knows KIFF's id for the phone a request waits on.
  let asked = false;
  if (outcome === CREDITS_WARNING) {
    const reasons = Array.isArray(body.reasons) ? body.reasons.filter((r: unknown): r is string => typeof r === "string") : [];
    const period = typeof body.entity_id === "string" ? body.entity_id : "";
    if (!eventID || !creditsNotification(reasons[0], reasons[1], reasons[2], period)) throw new PushError(400, "a credits warning names its event, its share and its period");
    build = (lang) => creditsNotification(reasons[0], reasons[1], reasons[2], period, lang);
    // The people who manage billing: a pack, or a raise, is theirs.
    to = (d) => d.addsTasks === true;
  } else if (outcome === CONNECTION_SIGNED_OUT) {
    const c = body.connection;
    const grant = typeof c?.grant === "string" ? c.grant : "";
    const agent = typeof c?.agent === "string" ? c.agent : "";
    if (!eventID || !grant || !agent) throw new PushError(400, "a signed-out connection names its event, its grant and its agent");
    const taf = deps.tafOf ? await deps.tafOf(tenant, agent) : undefined;
    // An agent that no taf runs (removed since): nobody to tell.
    if (!taf) return { ignored: `${outcome}: no taf runs ${agent}` };
    // A connection of the hosted browser holds several sites, each signed in to by itself: its notice stands beside the others'.
    const vendor = typeof c?.vendor === "string" ? c.vendor : "";
    const signIn = c?.reason === "site_signed_out" ? createHash("sha256").update(`${grant}\n${vendor}`).digest("hex").slice(0, 32) : grant;
    build = (lang) => signedOutNotification(taf, vendor, signIn, lang);
    // The people who may answer for the account's tafs: they sign in again.
    to = (d) => d.answers;
  } else if (outcome === ASK_PASSED) {
    const a = body.ask, name = (v: unknown) => (typeof v === "string" ? shownName(v) : "");
    const askID = typeof a?.id === "string" ? a.id : "", subject = typeof a?.subject === "string" ? a.subject : "";
    const phone = typeof a?.phone === "string" ? a.phone : "";
    // Its time first: a refusal is sent again until then and no longer, so one that can't be told never costs the account its alerts.
    const expires = new Date(typeof a?.expires_at === "string" ? a.expires_at : "");
    if (!(expires > deps.now)) return { ignored: `${outcome}: past its time` };
    const computer = name(a?.computer_name), picked = name(a?.phone_name), added = new Date(typeof a?.phone_added_at === "string" ? a.phone_added_at : "");
    if (!eventID || !askID || !subject || !phone || !computer || !picked || Number.isNaN(added.getTime())) {
      throw new PushError(400, "a request sent on names its event, its id, its person, its computer and the phone picked, with the day that one was added");
    }
    build = (lang) => askPassedNotification(askID, computer, picked, added, expires, lang);
    to = (d) => d.subject === subject && d.kiffDevice !== phone;
  } else if (outcome === ASK_WAITING || outcome === ASK_ENDED) {
    const askID = typeof body.ask?.id === "string" ? body.ask.id : "";
    const subject = typeof body.ask?.subject === "string" ? body.ask.subject : "";
    if (!eventID || !askID || !subject) throw new PushError(400, "an ask names its event, its id and its person");
    const phone = typeof body.ask?.phone === "string" ? body.ask.phone : "";
    const expires = typeof body.ask?.expires_at === "string" ? new Date(body.ask.expires_at) : undefined;
    build = outcome === ASK_ENDED ? () => askEndedNotification(askID, expires, deps.now) : (lang) => computerAskNotification(askID, expires, deps.now, lang);
    // The phone the ask waits on, when a row of the person's knows KIFF's id for it. Otherwise the person's phones whose
    // id isn't known yet: each reads its asks with its own session, and only the one the ask waits on finds it. A phone
    // known to be another device never hears of it.
    asked = phone !== "" && devices.some((d) => d.subject === subject && d.kiffDevice === phone);
    // One that was sent on told the others too, so it's taken away on each.
    const everywhere = outcome === ASK_ENDED && (body.ask as { passed?: unknown }).passed === true;
    to = everywhere ? (d) => d.subject === subject : asked ? (d) => d.subject === subject && d.kiffDevice === phone : (d) => d.subject === subject && !d.kiffDevice;
  } else if (outcome === REFUND_NOTICE) {
    const reasons = Array.isArray(body.reasons) ? body.reasons.filter((r: unknown): r is string => typeof r === "string") : [];
    const kind = reasons[0] ?? "", agent = reasons[1] ?? "";
    const call = typeof body.entity_id === "string" ? body.entity_id : "";
    if (!eventID || !call || !agent || !(REFUND_KINDS as readonly string[]).includes(kind)) {
      throw new PushError(400, "a refund notice names its event, its call, its kind and its agent");
    }
    const taf = deps.tafOf ? await deps.tafOf(tenant, agent) : undefined;
    // An agent that no taf runs (removed since): nobody to tell.
    if (!taf) return { ignored: `${outcome}: no taf runs ${agent}` };
    build = (lang) => refundNotification(taf, kind as (typeof REFUND_KINDS)[number], call, lang);
    // The people who may answer for the account's tafs: the money is theirs to check.
    to = (d) => d.answers;
  } else if (outcome === PACK_REQUEST_ANSWERED) {
    const r = body.request;
    const requestID = typeof r?.id === "string" ? r.id : "";
    const askedBy = typeof r?.asked_by === "string" ? r.asked_by : "";
    if (!eventID || !requestID || !askedBy) throw new PushError(400, "an answer names its event, its request and who asked");
    if (!answerNotification(requestID, r?.status, r?.pack, r?.note, r?.kind)) return { ignored: `${outcome}: ${String(r?.status)}` };
    build = (lang) => answerNotification(requestID, r?.status, r?.pack, r?.note, r?.kind, lang);
    // Only the member who asked hears the answer.
    to = (d) => d.subject === askedBy;
  } else if (outcome === PACK_REQUESTED) {
    const requestID = typeof body.entity_id === "string" ? body.entity_id : "";
    if (!eventID || !requestID) throw new PushError(400, "an alert names its event and its request");
    build = (lang) => requestNotification(requestID, body.request?.kind, lang);
    // Only phones of people who may add tasks: they answer it.
    to = (d) => d.addsTasks === true;
  } else {
    const holdID = typeof body.hold?.id === "string" ? body.hold.id : "";
    if (!eventID || !holdID) throw new PushError(400, "an alert names its event and its held call");
    // A held call that can wait goes in the account's brief, not on the phones now. Its answer
    // (a background push) still goes, so a phone that showed it earlier drops it.
    if (outcome === HELD && deps.heldWaits && await deps.heldWaits(tenant, body.hold).catch(() => false)) return { waiting_for_brief: holdID };
    // A held call already past its time can't be answered: no phone shows it, late or at once. kiff/agents still had it.
    const until = typeof body.hold?.expires_at === "string" ? new Date(body.hold.expires_at) : undefined;
    if (outcome === HELD && until && !Number.isNaN(until.getTime()) && until <= deps.now) return { ignored: `${outcome}: past its time` };
    build = (lang) => (outcome === HELD ? heldNotification(body, holdID, deps.now, lang) : answeredNotification(holdID));
    // The people KIFF names, when it names them: it decides who may answer, and
    // leaves out whoever asked. Otherwise, as before, the phones of people who may answer.
    const people = named(body.notify);
    to = people ? (d) => people.has(d.subject) : (d) => d.answers;
  }
  const inFlight = new Date(deps.now.getTime() + IN_FLIGHT_SECONDS * 1000);
  const done = new Date(deps.now.getTime() + DEDUPE_HOURS * 3600_000);
  let sent = 0, quiet = 0, failed = 0, sending = 0, already = 0;
  const built = new Map<Lang, Notification>();
  const notificationFor = (d: Device): Notification => {
    const lang = deviceLang(d);
    if (!built.has(lang)) built.set(lang, (build(lang) ?? build("en"))!);
    return built.get(lang)!;
  };
  const phones = devices.filter(to);
  let gone = 0;
  for (const device of phones) {
    const delivered = `alert#${tenant}#${eventID}#${device.token}`;
    const key = `sending#${tenant}#${eventID}#${device.token}`;
    if (await deps.held(delivered)) { already++; continue; }
    if (!(await deps.claim(key, inFlight))) { sending++; continue; }
    let r: Awaited<ReturnType<Sender["send"]>>;
    try { r = await sendNotification(deps.apns, device, notificationFor(device)); } catch (err) {
      console.error(`push: ${errorKind(err)}`);
      r = "failed";
    }
    if (r === "failed") {
      await deps.release(key);
      failed++;
      continue;
    }
    if (r === "gone") { await deps.push.removeDevice(tenant, device.token); gone++; }
    else {
      sent++;
      if (!showsAlert(device, notificationFor(device))) quiet++;
    }
    await deps.keep(delivered, done);
    await deps.release(key);
  }
  // A computer waits on its person here, five minutes at most: how many of their phones were told, which can be none.
  if (outcome === ASK_WAITING) console.log(JSON.stringify({ event: "ask_told", tenant, phones: phones.length, sent, quiet, gone, failed, sending, already }));
  if (failed > 0) throw new PushError(502, `Apple push didn't take the alert for ${failed} phone${failed === 1 ? "" : "s"}; try again`);
  if (sending > 0) throw new PushError(503, `the alert is still being sent to ${sending} phone${sending === 1 ? "" : "s"}; try again`);
  if (already > 0 && sent === 0) return { duplicate: true };
  // What a computer may say of its request: `sent` less `quiet` is how many phones showed it, and where the phone asked isn't
  // known here, the ones told may not be it. After a try that told some of them already, this one's count isn't the whole, and says neither.
  return outcome === ASK_WAITING && !already ? { sent, quiet, phone: asked ? "known" : "not_known" } : { sent };
}

function heldNotification(body: AlertBody, holdID: string, now: Date, lang: Lang = "en"): Notification {
  const w = wordsIn(lang);
  // Never KIFF's `action`, the tool's name there ("outlook_create_draft_ab12"): Android shows this line as it comes.
  const title = body.hold?.title;
  const call = typeof title === "string" && title.trim() ? title.trim() : w.push_a_call;
  const expires = typeof body.hold?.expires_at === "string" ? new Date(body.hold.expires_at) : undefined;
  return {
    preference: "needs_you",
    kind: "alert",
    payload: {
      aps: {
        alert: { title: w.push_held_title, body: w.push_held_body(call) },
        "thread-id": "held",
        // Approve and Refuse on the notification (kiff/tafs#210, part 2).
        category: "hold",
        // The phone fills in the taf, the amount and the deadline, read from KIFF
        // with its own session: KIFF never sends a call's parameters through Apple.
        "mutable-content": 1,
        // It also wakes the iPhone app in the background, so the app reads Needs you and hands the held call to the
        // Apple Watch (`WatchPushRelay.holds`) with tafs closed, as an answered hold's silent push already does.
        // Android reads only the alert's own fields (fcmMessage), so this changes nothing there.
        "content-available": 1,
        ...apsFor(levelOf("hold", false)),
      },
      open: "needs-you",
      hold_id: holdID,
      // Your brief (design v2.1 §7.5, 6): an alert that comes at once is an urgent one, with the decision it opens.
      brief_kind: "urgent",
      decision: `hold:${holdID}`,
      ...(expires && !Number.isNaN(expires.getTime()) ? { expires_at: expires.toISOString() } : {}),
    },
    collapseID: holdID.slice(0, 64),
    expiresAt: expires && !Number.isNaN(expires.getTime()) && expires > now ? expires : undefined,
  };
}

/**
 * Your brief is ready (design v2.1 §7.5, 6): its time, never what's in it, so nothing of the account goes through Apple
 * or Google. The phone reads the brief with its own session. One per brief: a later one replaces it.
 */
export function briefNotification(at: Date, nextAt: Date, hm: string, lang: Lang = "en"): Notification {
  const w = wordsIn(lang);
  return {
    preference: "needs_you",
    kind: "alert",
    payload: { aps: { alert: { title: w.brief_title, body: w.brief_ready(hm) }, "thread-id": "brief", ...apsFor("quiet") }, open: "brief", brief_kind: "brief", at: at.toISOString() },
    collapseID: "brief",
    expiresAt: nextAt,
  };
}

/** Most of a vendor's or a taf's name an alert shows. */
const MAX_NAME = 60;

/**
 * "Stripe signed Refunds out · sign in again": tapping it opens the taf, whose Connect again signs that
 * connection in again. Neither the reason nor the grant's tools are said: only who, and what to do.
 * It sounds, but isn't Time Sensitive: nothing waits on a deadline, the taf just can't use that vendor.
 */
function signedOutNotification(taf: { id: string; name: string }, vendor: string, signIn: string, lang: Lang = "en"): Notification {
  const w = wordsIn(lang);
  const clip = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > MAX_NAME ? t.slice(0, MAX_NAME - 1) + "…" : t; };
  const who = clip(vendor) || w.push_a_provider;
  return {
    kind: "alert",
    payload: {
      aps: { alert: { title: clip(taf.name), body: w.push_signed_out(who, clip(taf.name)) }, "thread-id": "connections", sound: "default" },
      open: "taf",
      taf_id: taf.id,
    },
    // One alert per sign-in: a later sign-out of the same one replaces it.
    collapseID: `out-${signIn}`.slice(0, 64),
  };
}

function refundNotification(taf: { id: string; name: string }, kind: (typeof REFUND_KINDS)[number], call: string, lang: Lang = "en"): Notification {
  const w = wordsIn(lang);
  const name = taf.name.replace(/\s+/g, " ").trim();
  const clipped = name.length > MAX_NAME ? name.slice(0, MAX_NAME - 1) + "…" : name;
  return {
    kind: "alert",
    payload: {
      aps: {
        alert: { title: w.push_refund_title, body: { refund_failed: w.push_refund_failed, refunded_twice: w.push_refunded_twice, refund_after_no: w.push_refund_after_no }[kind](clipped) },
        "thread-id": "refunds",
        sound: "default",
      },
      open: "taf",
      taf_id: taf.id,
    },
    // One alert per call and kind: KIFF's resend replaces it.
    collapseID: `refund-${{ refund_failed: "f", refunded_twice: "t", refund_after_no: "n" }[kind]}-${call}`.slice(0, 64),
  };
}

function requestNotification(requestID: string, kind?: unknown, lang: Lang = "en"): Notification {
  const w = wordsIn(lang);
  const alert = kind === "raise" ? { title: w.push_raise_title, body: w.push_raise_body } : { title: w.push_pack_title, body: w.push_pack_body };
  return {
    kind: "alert",
    payload: {
      aps: {
        alert,
        "thread-id": "tasks",
        ...apsFor(levelOf("tasks_requested", false)),
      },
      open: "usage",
      request_id: requestID,
    },
    collapseID: requestID.slice(0, 64),
  };
}

/**
 * What a credits warning offers beside opening Plan & usage, by the account's kind as KIFF names it
 * (its third reason): a pack on Solo, a higher spend limit on Company. The phone registers each
 * category with its one action, in its own words, and that action opens `action_open` (Plan &
 * usage's packs, or its spend limit). Only the screen opens: nothing is bought or raised from the
 * alert. A kind KIFF doesn't name, or one tafs doesn't know, offers nothing beyond the tap.
 */
export const CREDITS_ACTIONS: Readonly<Record<string, { category: string; open: string; label: "push_action_pack" | "push_action_limit" }>> = {
  solo: { category: "credits_pack", open: "packs", label: "push_action_pack" },
  company: { category: "credits_limit", open: "limit", label: "push_action_limit" },
};

/**
 * A credits warning, to the people who manage billing: at 80% of what the period has, and when all
 * of it is used and the tafs wait (KIFF's why: the period's credits, or the spend limit). It opens
 * Plan & usage, and offers a pack or a raise by the account's kind (CREDITS_ACTIONS). Once a
 * period each: its period names it.
 */
function creditsNotification(pct: string | undefined, why: string | undefined, kind: string | undefined, period: string, lang: Lang = "en"): Notification | undefined {
  if (!period || (pct !== "80" && pct !== "100")) return undefined;
  const offer = kind && Object.hasOwn(CREDITS_ACTIONS, kind) ? CREDITS_ACTIONS[kind] : undefined;
  const w = wordsIn(lang);
  const waiting = pct === "100";
  const body = !waiting ? w.push_credits_80 : why === "limit_reached" ? w.push_waiting_limit : w.push_waiting_used;
  return {
    kind: "alert",
    payload: {
      aps: {
        alert: { title: waiting ? w.push_waiting_title : w.push_credits_title, body },
        "thread-id": "credits",
        ...apsFor(levelOf(waiting ? "credits_waiting" : "credits_warning", false)),
        ...(offer ? { category: offer.category } : {}),
      },
      open: "usage",
      // Android draws the action's button with these words, in the person's language; iOS has its category's own.
      ...(offer ? { action_open: offer.open, action_label: w[offer.label] } : {}),
    },
    collapseID: `credits-${pct}-${period}`.slice(0, 64),
  };
}

/** Most of an admin's note a push shows. */
export const MAX_NOTE = 180;

/**
 * The member's answer to their request: "An admin added Rayo" or "An admin declined:
 * <note>". A withdrawn or expired request tells nobody (undefined).
 */
function answerNotification(requestID: string, status: unknown, pack: unknown, note: unknown, kind?: unknown, lang: Lang = "en"): Notification | undefined {
  const w = wordsIn(lang);
  const raise = kind === "raise";
  let body: string;
  if (status === "approved") {
    body = raise ? w.push_raised : w.push_added(typeof pack === "string" && pack ? capitalize(pack) : w.push_a_pack);
  } else if (status === "declined") {
    const why = typeof note === "string" ? note.replace(/\s+/g, " ").trim() : "";
    body = why ? w.push_declined_note(why.length > MAX_NOTE ? why.slice(0, MAX_NOTE - 1) + "…" : why) : w.push_declined;
  } else {
    return undefined;
  }
  return {
    kind: "alert",
    payload: {
      aps: { alert: { title: raise ? w.push_answer_raise_title : w.push_answer_pack_title, body }, "thread-id": "tasks", ...apsFor(levelOf("request_answered", false)) },
      open: "usage",
      request_id: requestID,
    },
    collapseID: requestID.slice(0, 64),
  };
}

/** What changed on an account, for its phones to read again (docs/approvals.md, "Live updates"). */
export type Change = "taf" | "halted" | "resumed" | "knock" | "watch_ask";

/**
 * A silent push saying what changed: only its kind and the taf, never words or amounts. The phone
 * reads again what the kind names, with its own session, and trusts nothing from the push itself.
 */
export function changeNotification(change: Change, taf?: string): Notification {
  return { kind: "background", payload: { aps: { "content-available": 1 }, change, ...(taf ? { taf_id: taf } : {}) } };
}

/**
 * A watch request's state changed (docs/watch-ask.md): only its id, for the phone to read with its own session
 * and pass to the watch. Never the request's words, its taf or its line.
 */
export function watchAskNotification(askID: string): Notification {
  return { kind: "background", payload: { aps: { "content-available": 1 }, change: "watch_ask", ask_id: askID } };
}

/**
 * A computer the phone paired asks it to approve an act (Add this Mac, approve a held call once): an alert the person
 * sees, in KIFF's fixed words, that also wakes the app (change, ask_id) to read its asks with its own session and show
 * the one it waits on. It goes when the ask does. Never the request, the act or the computer. A phone that shows no
 * Needs you alert still gets the silent push alone.
 */
export function computerAskNotification(askID: string, expires?: Date, now?: Date, lang: Lang = "en"): Notification {
  const silent: Notification = { kind: "background", payload: { aps: { "content-available": 1 }, change: "computer_ask", ask_id: askID } };
  const until = expires && !Number.isNaN(expires.getTime()) ? expires : undefined;
  // An ask already past its time can't be answered: no alert a phone would show late, only the wake to read its asks.
  if (until && now && until <= now) return silent;
  return {
    preference: "needs_you",
    kind: "alert",
    payload: {
      aps: { alert: { body: wordsIn(lang).push_ask_body }, "thread-id": "computer_ask", "content-available": 1, ...apsFor(levelOf("hold", false)) },
      open: "needs-you",
      change: "computer_ask",
      ask_id: askID,
      computer_ask: askID,
      ...(until ? { expires_at: until.toISOString() } : {}),
    },
    collapseID: askID.slice(0, 64),
    expiresAt: until,
    quietly: silent,
  };
}

/**
 * A request that somebody at a computer sent on to another phone, told to the person's others: the two names and the day the
 * picked one was added, since a device calls itself what it likes, and nothing of what was asked. It's about their account, not
 * a taf's work, so no kind of alert turned off hides it. A tap opens tafs and does nothing more; it goes when the ask does.
 */
export function askPassedNotification(askID: string, computer: string, phone: string, added: Date, expires: Date, lang: Lang): Notification {
  const day = new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { timeZone: "UTC", day: "numeric", month: "long" }).format(added);
  return {
    kind: "alert",
    payload: { aps: { alert: { body: wordsIn(lang).push_ask_passed(computer, phone, day) }, "thread-id": "computer_ask", ...apsFor(levelOf("hold", false)) }, computer_ask: askID },
    collapseID: askID.slice(0, 64),
    expiresAt: expires,
  };
}

/**
 * The computer cancelled its ask: a silent push that takes the ask's alert away, naming only the ask. It's kept for a phone
 * that's offline until the ask's own time ends, as long as its alert could still show.
 */
export function askEndedNotification(askID: string, expires?: Date, now?: Date): Notification {
  const until = expires && !Number.isNaN(expires.getTime()) && (!now || expires > now) ? expires : undefined;
  return { kind: "background", payload: { aps: { "content-available": 1 }, answered: true, computer_ask: askID }, collapseID: askID.slice(0, 64), ...(until ? { expiresAt: until } : {}) };
}

/**
 * The person's watch Inbox marks changed (docs/watch-app.md, step iv): nothing but that, for the phone to read them with
 * its own session and pass to its watch. Never an id, a line's words or its taf.
 */
export function watchInboxNotification(): Notification {
  return { kind: "background", payload: { aps: { "content-available": 1 }, change: "watch_inbox" } };
}

/**
 * One person's chat with a taf changed (docs/watch-wear.md, the owner's call 2b): a message of theirs went in, from any
 * device, or the taf's run answered, paused or ended. Only the taf's id, for the phone to read that chat with its own
 * session and put it to the watch, with the phone app not running. Never the words, the run or an amount.
 */
export function tafChatNotification(tafID: string): Notification {
  return { kind: "background", payload: { aps: { "content-available": 1 }, change: "taf_chat", taf_id: tafID } };
}

function answeredNotification(holdID: string): Notification {
  return { kind: "background", payload: { aps: { "content-available": 1 }, hold_id: holdID, answered: true } };
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Validates a phone's registration: `{device_token, platform?, environment, sound?, alert_target?: {id, signing_secret}}`.
 * `platform` is "ios" (the default), "macos" (macOS 12's own app) or "android". An iPhone's or a Mac's token is APNs's, in
 * hex, with its environment; an Android phone's is Firebase's registration token, case kept, and its environment is
 * production (or left out).
 * `sound: false` is the phone's Sound for alerts turned off; left out, alerts sound as before.
 */
export function registration(body: Record<string, unknown>): {
  token: string;
  platform: Platform;
  environment: Device["environment"];
  silent: boolean;
  kinds?: AlertKinds;
  target?: { id: string; secret: string };
  /** False: background pushes only, never a visible alert (a phone that serves a watch with alerts off). */
  alerts?: false;
} {
  const platform = body.platform === undefined ? "ios" : body.platform;
  if (platform !== "ios" && platform !== "android" && platform !== "macos") throw new PushError(400, "platform is ios, macos or android");
  let token: string;
  let environment: Device["environment"];
  if (platform === "android") {
    token = typeof body.device_token === "string" ? body.device_token.trim() : "";
    if (!/^[A-Za-z0-9_:-]{20,4096}$/.test(token)) throw new PushError(400, "send the phone's Firebase registration token");
    if (body.environment !== undefined && body.environment !== "production") throw new PushError(400, "an Android phone's environment is production");
    environment = "production";
  } else {
    token = typeof body.device_token === "string" ? body.device_token.trim().toLowerCase() : "";
    if (!/^[0-9a-f]{64,200}$/.test(token)) throw new PushError(400, "send the phone's push token, in hex");
    if (body.environment !== "sandbox" && body.environment !== "production") throw new PushError(400, "environment is sandbox or production");
    environment = body.environment;
  }
  if (body.sound !== undefined && typeof body.sound !== "boolean") throw new PushError(400, "sound is true or false");
  const silent = body.sound === false;
  let kinds: AlertKinds | undefined;
  try { kinds = parseKinds(body.kinds); } catch (err) { throw new PushError(400, (err as Error).message); }
  if (body.alerts !== undefined && typeof body.alerts !== "boolean") throw new PushError(400, "alerts is true or false");
  const quiet = body.alerts === false ? { alerts: false as const } : {};
  const t = body.alert_target;
  if (t === undefined) return { token, platform, environment, silent, ...(kinds ? { kinds } : {}), ...quiet };
  // KIFF's alert target is for a phone that shows held calls: one with background pushes only shows none.
  if (quiet.alerts === false) throw new PushError(400, "a phone registered with alerts: false hands over no alert_target");
  return { token, platform, environment, silent, ...(kinds ? { kinds } : {}), target: alertTarget(t) };
}

/** Validates KIFF's alert target as the phone hands it over: `{id, signing_secret}`. */
export function alertTarget(t: unknown): { id: string; secret: string } {
  const target = t as { id?: unknown; signing_secret?: unknown } | null;
  const id = typeof target?.id === "string" ? target.id.trim() : "";
  const secret = typeof target?.signing_secret === "string" ? target.signing_secret.trim() : "";
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(id) || !/^whsec_[A-Za-z0-9_-]{20,200}$/.test(secret)) {
    throw new PushError(400, "alert_target is KIFF's {id, signing_secret}");
  }
  return { id, secret };
}

/**
 * The account's phones, for whoever has something to tell them: every sender but this file's own takes them here, and never
 * from the store. Its open computers have no push, so the mark they ask for (changed.ts) moves first, also where the account
 * has no phone, or none that wants this alert.
 */
export async function phonesToTell(tenant: string, deps: { push: PushStore; changed?: (tenant: string) => Promise<void> }): Promise<Device[]> {
  await deps.changed?.(tenant);
  return (await deps.push.get(tenant)).devices;
}

/** Changes told to an account's phones in the last few seconds, by account, kind and taf: told once. */
const told = new Map<string, number>();
const TELL_EVERY_MS = 3000;

/**
 * Where a person's push audience is kept: the agents KIFF last said they may use or oversee, by account and person. For
 * the change pushes alone: no route, tool or check reads it to decide what anyone may see or do (those read GET
 * /v1/me/access with the person's own session).
 */
export const pushAudienceKey = (tenant: string, subject: string) => `push-audience#${tenant}#${subject}`;
/** How long a person's push audience is trusted: after it, their phones get the change without its taf. */
export const PUSH_AUDIENCE_MS = 24 * 3600_000;

/**
 * What a change push needs to name a taf only to who may see it (GET /v1/me/access is read with a person's own session,
 * which a push has none of): the taf's KIFF agent, and each person's kept access, the agents KIFF last said they may use
 * or oversee. A taf with no agent, or Coach's, is the account's: told to every phone as before.
 */
export interface PushAudience {
  /** The taf's KIFF agent; undefined for the account's own (Coach's, one being set up, or one no longer kept); throws when it can't be read. */
  agentOf(tenant: string, taf: string): Promise<string | undefined>;
  audience(tenant: string, subject: string): Promise<readonly string[] | undefined>;
  /** Marks for the account's open computers, which have no push, that something changed (changed.ts). Never throws. */
  changed(tenant: string): Promise<void>;
}

/**
 * A silent push to the account's phones saying what changed (docs/approvals.md, "Live updates"): each phone reads it
 * again with its own session. A taf's id goes only to the phones of people who may see the taf (their push audience);
 * a person who may not gets nothing for it, and a phone whose person's audience isn't kept, or a taf that can't be read,
 * gets the change without its taf. Told at most once every few seconds per account, kind and taf. A push that fails is
 * logged, never in the way of the change itself. The computers' mark is written each time, and first: a second change inside
 * those seconds is one push, and would leave no mark, and an account with no phone gets no push at all.
 */
export async function tellChange(tenant: string, change: Change, taf: string | undefined, deps: { push: PushStore; apns: Sender; pushAudience?: PushAudience }): Promise<void> {
  await deps.pushAudience?.changed(tenant);
  const key = `${tenant}|${change}|${taf ?? ""}`;
  const now = Date.now();
  if ((told.get(key) ?? 0) > now - TELL_EVERY_MS) return;
  told.set(key, now);
  if (told.size > 5000) told.delete(told.keys().next().value!);
  try {
    const { devices } = await deps.push.get(tenant);
    const n = changeNotification(change, taf);
    // A taf's id only to a phone whose person may see the taf, as its page: none to one who may not, and the change without
    // its taf (the account changed) to one whose access isn't kept, so no phone learns the id of a taf not shared with it.
    // A taf that can't be read is unknown, never the account's: every phone gets the change without its taf.
    let agent: string | undefined;
    let unknown = false;
    if (taf && deps.pushAudience) {
      try { agent = await deps.pushAudience.agentOf(tenant, taf); } catch { unknown = true; }
    }
    const sends = await Promise.all(devices.map(async (d) => {
      if (unknown) return { d, n: changeNotification(change, undefined) };
      if (!agent) return { d, n };
      const kept = await deps.pushAudience!.audience(tenant, d.subject).catch(() => undefined);
      if (!kept) return { d, n: changeNotification(change, undefined) };
      return kept.includes(agent) ? { d, n } : undefined;
    }));
    // Never in the way of the answer: the sends get a second and a half, then the request goes on.
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.all(sends.flatMap((s) => (s ? [deps.apns.send(s.d, s.n).catch(() => "failed")] : []))),
      new Promise((done) => { timer = setTimeout(done, 1500); }),
    ]).finally(() => clearTimeout(timer));
  } catch (err) {
    console.error(`change ${change} not told: ${errorKind(err)}`);
  }
}
