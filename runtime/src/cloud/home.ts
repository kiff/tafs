/**
 * The app's home list (kiff/tafs#91, the owner's rule of 2026-10-19): each taf
 * with its state, colour and Card summary, made here from tafs cloud's records
 * and KIFF's Cards and held calls, so the app shows one list and combines
 * nothing itself. KIFF is read with the owner's own session, as the phone
 * would; the phone still reads held calls from KIFF itself to answer them.
 *
 * An amount carries the unit and decimal places KIFF declares for it, or none:
 * nothing here guesses a currency or a scale from a parameter's name.
 */
import type { LapsedHeld } from "./ranout.js";
import { type Lang, plural, wordsIn } from "./words/index.js";
import { amountWords } from "./activity.js";
import { type Fetch, KIFF_API, KIFFError, sessionRefusal } from "./kiff.js";
import { showsWords } from "./plain.js";

/** A number with what KIFF says it means ("EUR", 2), or a bare number (unit null). */
export interface Money {
  minor: number;
  unit: string | null;
  scale: number;
}

/** One line of a Card, as the app shows it. */
export interface Rule {
  action: string;
  /** The tool's title as KIFF keeps it from the vendor, else the action. */
  label: string;
  outside: "hold" | "refuse";
  per_action: Money | null;
  /** The Card's total for the window, with the room it has now. */
  per_window: Money | null;
  /**
   * Of per_window, the extra room given on a held call (kiff/tafs#211, 6.13), as KIFF says
   * it, with the Card's own limit and when the room ends; absent without any. The app shows
   * the Card's own total and this apart, not one sum (the 755 retest).
   */
  extra_room?: Money;
  base_limit?: Money;
  room_window_end?: string;
  count_per_window: number | null;
  /** KIFF's window, as KIFF names it: calendar_day, rolling_24h, rolling_1h, rolling_7d, rolling_30d (a purchase's alone) or lifetime. */
  window: string;
  /** The window in the owner's words, for the app to show as it is. */
  window_words: WindowWords;
}

/**
 * A spending window in the owner's words: `each` ends a limit ("€300 a day"), `now` names
 * the window's use so far ("€40 used today"). One case for each of KIFF's windows; a rolling
 * one never reads as a day that resets at midnight, and a window KIFF adds later is shown as
 * it is sent, never guessed.
 */
export interface WindowWords {
  each: string;
  now: string;
}

/** KIFF's windows tafs knows: their words are in each language (`window_words`, docs/languages.md). */
const WINDOWS = ["calendar_day", "rolling_24h", "rolling_1h", "rolling_7d", "rolling_30d", "lifetime"] as const;

/**
 * A window's words, in the person's language: KIFF's own, or the window as sent when tafs doesn't know it. Never English
 * inside another language's line ("llamadas restantes today").
 */
export function windowWords(window: string, lang: Lang = "en"): WindowWords {
  return (WINDOWS as readonly string[]).includes(window) ? wordsIn(lang).window_words[window as (typeof WINDOWS)[number]] : { each: window, now: window };
}

/** What a holder's Cards allow and have used. */
export interface CardSummary {
  /** The live Cards: what revoking stops. */
  ids: string[];
  active: boolean;
  /** When the first of them ends; null when none has an end. */
  expires: string | null;
  /** What its Cards grant, as KIFF names them. */
  tools: string[];
  rules: Rule[];
  /** Used so far in each rule's window, by action. */
  used: Record<string, Money>;
  /** Actions whose use KIFF couldn't read: never shown as zero. */
  usage_unknown: string[];
  /** Each Card on its own (kiff/tafs#211), the live ones first. */
  cards: CardView[];
  /**
   * Whether KIFF lists any Card for this holder at all, revoked or ended included (Home sets it): `false` for a taf that
   * never had one (a taf with no app), so no app reads its empty, inactive summary as a revoked Card. `true` with
   * `active: false` is a taf whose Cards were all revoked or ended. Left out where tafs cloud doesn't read KIFF's whole list.
   */
  issued?: boolean;
}

/** A Card's total for a window and what it has used; used is null when KIFF couldn't read it. */
export interface Total<T> {
  limit: T;
  used: T | null;
  window: string;
  window_words: WindowWords;
  /** Of limit, the extra room KIFF says is active, the Card's own limit, and when the room ends; absent without any. */
  extra_room?: T;
  base_limit?: T;
  room_window_end?: string;
  /**
   * What's left of limit in this window, as KIFF says it (`remaining`): never below zero, and never worked out here from
   * limit and used, which past a refused call's pending use can read negative. Absent where used is null or KIFF doesn't say.
   */
  remaining?: T;
  /** When a calendar-day window resets, as KIFF says it (`window_end`); absent for a rolling window, which has no reset. */
  window_end?: string;
  /** What of its use is from calls the tool refused, which count until KIFF can confirm nothing moved, in KIFF's words; absent without any. */
  pending_text?: string;
  /** Why the amount has no currency, in KIFF's words: a tool the Card grants isn't connected. Absent otherwise. */
  unit_words?: string;
  /** Which tools that is, and whether they're connected, as KIFF says; absent with unit_words. */
  unit_missing?: { tools: string[]; connected: boolean };
}

/** One KIFF Card, drawn as its own Card. */
export interface CardView {
  id: string;
  /** Its own title from KIFF, else its main tool's. */
  title: string;
  /** The environment KIFF scopes it to, as KIFF names it; "" for every environment. */
  environment: string;
  /** It covers what the taf does for real: production, or every environment. */
  live: boolean;
  active: boolean;
  expires: string | null;
  rules: Rule[];
  /** Its money total, at the ceiling it has now (extra room included). */
  total: Total<Money> | null;
  /** Its count of calls. */
  calls: Total<number> | null;
  /** How this is counted: each tool's lines in KIFF's words, as the owner approved them; absent when KIFF has none. */
  counted?: { tool: string; title: string; lines: string[] }[];
  /**
   * Its totals for each item apart, in the owner's words: "1 call in any 7 days for each invoice id". Each item has its
   * own count, so none has a used or left here; absent without any.
   */
  each_item?: string[];
  /** The KIFF Cards it shows as one, when it's a draft's several (grouped): what this Card is, all of it. */
  ids?: string[];
  /**
   * The Card in force in KIFF's own words, as its owner signed it: what it opens, its purchase rule, its totals, as KIFF's
   * mandates read sends them (`lines`). The apps draw these as sent, as they draw a draft's; absent when KIFF sends none.
   * On a draft's several Cards shown as one, it's absent: each Card's own lines are in `cards`, never merged, so a limit
   * each Card holds ("1 purchase a day") reads on each.
   */
  lines?: string[];
  /**
   * A draft's several Cards shown as one (ids): each Card's own lines, in KIFF's words, in the order they're shown. Sent
   * only when KIFF worded every one of them; otherwise absent, and the apps draw their own words for all.
   */
  cards?: { id: string; lines: string[] }[];
}

/**
 * - working: tafs cloud runs it and its Cards are active;
 * - paused: its schedule is off;
 * - waiting: a call of it is held for the owner;
 * - idle: an agent tafs doesn't run (made through KIFF's API), acting only when its own software calls;
 * - stopped: no active Card.
 */
export type HomeState = "working" | "paused" | "waiting" | "idle" | "stopped" | "halted";

/** The avatar's door rim, ready to draw on both apps. */
export function avatarRim(lights: Array<{ open: boolean; resting?: boolean; knocks?: number }>) {
  const open = lights.filter((d) => d.open);
  return { visible: open.length > 0, tint: lights.some((d) => (d.knocks ?? 0) > 0) ? "knock" : open.every((d) => d.resting) ? "resting" : "active",
    length: Math.min(0.12 * open.length + 0.1, 0.6) };
}

/** KIFF's Card as `GET /v1/me/mandates?include=use` sends it, as much as the list reads. */
export interface Mandate {
  id: string;
  subject: string;
  /** The agent draft that issued it, once KIFF sends it: a draft's Cards show as one Card. */
  draft_id?: string | null;
  /** The environment it is scoped to; empty for every environment. */
  environment?: string | null;
  /** Its title for people, when KIFF has one for it. */
  title?: string | null;
  grants?: { action: string; title?: string | null; per_action_max?: { quantity: string; max: number; unit?: string | null; scale?: number | null }[] | null }[] | null;
  /** per: a total for each value of that argument apart ("for each invoice id"), never the Card's single total. */
  aggregates?: { quantity: string; limit: number; window: string; unit?: string | null; scale?: number | null; per?: string | null; origin?: string | null }[] | null;
  limits?: {
    quantity: string; window?: string | null; limit: number; used?: number | null; status?: string | null; unit?: string | null; scale?: number | null;
    /** What's left of limit, never below zero, with status "ok". */
    remaining?: number | null;
    /** When a calendar-day window resets; absent for a rolling one. */
    window_end?: string | null;
    /** The Card's own limit, without extra room; limit is the ceiling now. */
    base_limit?: number | null;
    /** The extra room active now, given on a held call. */
    extra_room?: number | null;
    /** When the window the room counts in ends, and the room with it. */
    room_window_end?: string | null;
    /** What of its use is from calls the tool refused and still counts, in the owner's words. */
    pending_text?: string | null;
    /** On a summed line with no unit: why, in the owner's words, and the tools it waits on (a tool the Card grants isn't connected). */
    unit_words?: string | null;
    unit_missing?: { tools?: string[] | null; connected?: boolean | null } | null;
    /** "guard" on KIFF's safety ceiling's own line, never the owner's count's. */
    origin?: string | null;
  }[] | null;
  active: boolean;
  /** The Card in KIFF's own words, as its owner signed it, its purchase rule included. */
  lines?: string[] | null;
  valid_until?: string | null;
  revoked_at?: string | null;
  on_exceed?: string | null;
  /** How each tool it covers is counted: the lines of KIFF's words the owner approved for the tool's profile. */
  counted?: { tool?: string | null; lines?: string[] | null }[] | null;
}

/** A held call, as much as the list reads: whose it is. */
export interface Held {
  subject: string;
  id?: string; kind?: string; action?: string; title?: string; status?: string; count?: number; proposal_id?: string;
  created_at?: string; last_at?: string; accounting_version?: number;
  breaches?: Array<{ outcome?: string; unit?: string; card_unit?: string }>;
  /** For a held money call, what it moves, as KIFF read it (brief.ts heldMoves reads it). */
  moves?: unknown;
  /** Its amount in KIFF's words, what the taf said of the call, and what it would be sent with, while KIFF has it. */
  amount_text?: string; taf_about?: unknown; arguments?: unknown;
}

/** The colours the app has for tafs (`Theme.tafColors`). */
export const COLORS = 6;

async function read<T>(path: string, token: string, doFetch: Fetch, base: string, what = "the Cards", more: Record<string, string> = {}): Promise<T> {
  const res = await doFetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}`, accept: "application/json", ...more } });
  { const refused = await sessionRefusal(res); if (refused) throw refused; }
  if (!res.ok) throw new KIFFError(502, `KIFF answered ${res.status} for ${what}`);
  return (await res.json()) as T;
}

/** The account's Cards, with each limit's use, and its held calls, read with the owner's session. */
export async function readKIFF(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<{ mandates: Mandate[]; held: Held[] }> {
  const [m, e] = await Promise.all([
    read<{ mandates?: Mandate[] }>("/v1/me/mandates?include=use", token, doFetch, base),
    readExceptions(token, doFetch, base),
  ]);
  return { mandates: m.mandates ?? [], held: e };
}

/** The account's Cards alone, read with the person's session. */
export async function readMandates(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<Mandate[]> {
  const m = await read<{ mandates?: Mandate[] }>("/v1/me/mandates", token, doFetch, base);
  if (!Array.isArray(m.mandates)) throw new KIFFError(502, "KIFF's Cards could not be read");
  return m.mandates;
}

export async function readExceptions(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<Held[]> {
  const result = await read<{ exceptions?: Held[] }>("/v1/me/card-exceptions?status=held", token, doFetch, base, "the waiting calls");
  if (!Array.isArray(result.exceptions)) throw new KIFFError(502, "KIFF's waiting calls could not be read");
  return result.exceptions;
}

/** The questions that ran out since `since`, as this person may see them: KIFF closed each, and nothing was done. */
export async function readRanOut(token: string, since: Date, lang: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<LapsedHeld[]> {
  const result = await read<{ exceptions?: LapsedHeld[] }>(`/v1/me/card-exceptions?status=expired&since=${encodeURIComponent(since.toISOString())}`, token, doFetch, base, "the questions that ran out", { "accept-language": lang });
  if (!Array.isArray(result.exceptions)) throw new KIFFError(502, "KIFF's questions that ran out could not be read");
  return result.exceptions;
}

/** How many money calls wait for the person's "Did this happen?" (`GET /v1/me/did-this-happen`). */
export async function readUnsure(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<number> {
  const result = await read<{ calls?: unknown[] }>("/v1/me/did-this-happen", token, doFetch, base, "the calls to confirm");
  if (!Array.isArray(result.calls)) throw new KIFFError(502, "KIFF's calls to confirm could not be read");
  return result.calls.length;
}

/**
 * One money call KIFF can't prove, as `GET /v1/me/did-this-happen` carries it with its context
 * (kiff/tafs#498): the taf, the action and the vendor, the amount, what it acted on, when, why KIFF
 * can't tell, the vendor's record address. Only the fields tafs cloud reads; the rest passes through.
 */
export interface UnsureCall {
  proposal: string;
  agent?: string;
  title?: string;
  vendor?: string;
  amount_words?: string;
  when_words?: string;
  why?: string;
  record_url?: string;
  taf?: { agent?: string; name?: string };
  counterparty?: { noun?: string; id?: string; words?: string };
  /** Who asked for help checking it ("not sure"), and until when: KIFF sets it after its own manager check. */
  checking?: { by?: string; until?: string };
}

/** The money calls that wait for the person's "Did this happen?", with their context. */
export async function readDidThisHappen(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<UnsureCall[]> {
  const result = await read<{ calls?: UnsureCall[] }>("/v1/me/did-this-happen", token, doFetch, base, "the calls to confirm");
  if (!Array.isArray(result.calls)) throw new KIFFError(502, "KIFF's calls to confirm could not be read");
  return result.calls;
}

/** What the person may do with an agent, as KIFF answers it. */
export interface Access {
  use: boolean;
  oversee: boolean;
  manage: boolean;
}

/**
 * The person's answer for each of the account's agents (GET /v1/me/access), read with
 * their session. An agent KIFF doesn't name gets no answer. A KIFF that can't be read
 * fails, so the list never falls back to showing everything.
 */
export async function readAccess(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<Map<string, Access>> {
  const out = await read<{ agents?: Record<string, Partial<Access>> }>("/v1/me/access", token, doFetch, base, "what this person may use");
  return new Map(Object.entries(out.agents ?? {}).map(([agent, a]) => [agent, { use: a.use === true, oversee: a.oversee === true, manage: a.manage === true }]));
}

/**
 * The account's KIFF agents that KIFF has archived, each with when (`GET /v1/me/agents`, read with the person's
 * session). Removing a taf archives its KIFF agent (kiff/agents' removal, with the taf's own key), so this is
 * where "removed" comes from: KIFF's record, never a taf missing from someone's list.
 */
export async function readArchived(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<Map<string, string>> {
  const out = await read<{ agents?: Array<{ id?: unknown; archived_at?: unknown }> }>("/v1/me/agents", token, doFetch, base, "the account's agents");
  if (!Array.isArray(out.agents)) throw new KIFFError(502, "KIFF's agents could not be read");
  return new Map(out.agents.flatMap((a) => (typeof a.id === "string" && a.id && typeof a.archived_at === "string" && a.archived_at ? [[a.id, a.archived_at] as const] : [])));
}

/**
 * KIFF's id for the device this session signed in from (`GET /v1/me/devices`: the entry marked `this_device` whose id is a
 * device's, `dev_…`), read with the person's own session. It's the id a computer's ask names as the phone it waits on, so
 * the phone never vouches for its own id. Undefined when the session signed in from no such device.
 */
export async function readThisDevice(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<string | undefined> {
  const out = await read<{ devices?: Array<{ id?: unknown; this_device?: unknown }> }>("/v1/me/devices", token, doFetch, base, "this device");
  const d = Array.isArray(out.devices) ? out.devices.find((x) => x?.this_device === true && typeof x.id === "string" && x.id.startsWith("dev_")) : undefined;
  return d ? (d.id as string) : undefined;
}

/** Whether the list shows an agent: KIFF says the person may use it or oversee it. tafs cloud decides nothing. */
export function listable(access: Map<string, Access>, agent: string): boolean {
  const a = agent ? access.get(agent) : undefined;
  return a !== undefined && (a.use || a.oversee);
}

const isSum = (quantity: string) => quantity.toLowerCase().startsWith("sum(");
/** KIFF's safety ceiling, never the owner's figure. Any other origin, or none, is the owner's: an enforced count is never hidden. */
const isGuard = (a: { origin?: string | null }) => a.origin === "guard";

function money(minor: number, unit: string | null | undefined, scale: number | null | undefined): Money {
  return unit ? { minor, unit, scale: scale ?? 0 } : { minor, unit: null, scale: 0 };
}

/** A window as the app gets it: KIFF's name, as sent, and its words. */
function window(raw: string | null | undefined, lang: Lang = "en"): { window: string; window_words: WindowWords } {
  // A line with no total has no window of its own: it reads as a day, the Card's default.
  const w = raw == null ? "calendar_day" : raw.trim();
  return { window: w, window_words: windowWords(w, lang) };
}

/** A tool as people read it: its title, else what it does in words. Never its raw name. */
const label = (action: string, title?: string | null) => title?.trim() || toolWords(action);

/**
 * Lines that would read the same get what tells them apart (kiff/tafs#138, item 53): two
 * tools a vendor titles alike ("Read Stripe API data", for listing charges and for getting
 * one) read as the title and the tool's own words, its name without the grant's prefix. One tool's own lines, as a money
 * tool's on the Card that asks and the one that refuses past its cap, are told apart by their limits: never its name.
 */
export function distinct(rules: Rule[]): Rule[] {
  const tools = new Map<string, Set<string>>();
  for (const r of rules) tools.set(r.label, (tools.get(r.label) ?? new Set<string>()).add(r.action));
  return rules.map((r) => ((tools.get(r.label)?.size ?? 0) > 1 && r.label !== toolWords(r.action) ? { ...r, label: `${r.label} · ${toolWords(r.action)}` } : r));
}

/**
 * A tool's lines with its cap on each call said once: a held line whose cap a refused line of the same tool also has (a
 * money tool's held Card carries its refused Card's cap, since KIFF needs every Card on it to limit its amount, and a call
 * past it is refused: rules.ts, cardsFromRules) shows no cap of its own. Every other line is as it is.
 */
export function capOnce(rules: Rule[]): Rule[] {
  const same = (a: Money | null, b: Money | null) => !!a && !!b && a.minor === b.minor && a.unit === b.unit && a.scale === b.scale;
  return rules.map((r) => r.outside === "hold" && rules.some((o) => o.outside === "refuse" && o.action === r.action && same(o.per_action, r.per_action))
    ? { ...r, per_action: null } : r);
}

/** "bxkwf7vi_list_charges" → "list charges": the grant's prefix (letters and a digit) goes. */
function toolWords(action: string): string {
  return action.replace(/^(?=[a-z]*\d)[a-z0-9]{6,}_/, "").replace(/_/g, " ");
}

/**
 * The summed total a Card shows, and its use line: the same quantity and window,
 * so a meter never divides one window's use by another's.
 */
function shownTotal(m: Mandate) {
  const total = (m.aggregates ?? []).find((a) => isSum(a.quantity) && !a.per);
  if (!total) return undefined;
  // Never a total for each item apart: KIFF lists it with the same quantity and window, with no single use.
  const line = (m.limits ?? []).find((l) => l.status !== "per_item" && l.quantity === total.quantity && l.window === total.window);
  return { total, line };
}

/**
 * The extra room on a total, as KIFF's Card read says it (extra_room, base_limit,
 * room_window_end): passed through, never worked out here. Nothing without any, or from
 * a KIFF that doesn't say.
 */
function room(line: NonNullable<Mandate["limits"]>[number] | undefined): { extra: number; base: number; ends?: string } | undefined {
  if (line?.status !== "ok" || !line.extra_room || line.extra_room <= 0 || typeof line.base_limit !== "number") return undefined;
  return { extra: line.extra_room, base: line.base_limit, ...(line.room_window_end ? { ends: line.room_window_end } : {}) };
}

/**
 * A Card's lines: one per grant, with its limit for one call. A Card's totals
 * cover all its grants, so the first line shows one of each: the first summed
 * total, at the ceiling it has now (extra room included), and the first count.
 */
export function rules(m: Mandate, lang: Lang = "en"): Rule[] {
  const outside = m.on_exceed === "refuse" ? "refuse" : "hold";
  const out: Rule[] = (m.grants ?? []).map((g) => {
    const cap = g.per_action_max?.[0];
    return {
      action: g.action, label: label(g.action, g.title), outside,
      per_action: cap ? money(cap.max, cap.unit, cap.scale) : null,
      per_window: null, count_per_window: null, ...window(null, lang),
    };
  });
  const first = out[0];
  if (!first) return out;
  // KIFF's safety ceiling (origin "guard") is enforced like any count but is never the owner's: KIFF says it in its own line.
  const count = (m.aggregates ?? []).find((a) => !isSum(a.quantity) && !a.per && !isGuard(a));
  if (count) first.count_per_window = count.limit;
  const shown = shownTotal(m);
  if (shown) {
    const { total, line } = shown;
    const ceiling = line?.status === "ok" ? line.limit : total.limit;
    first.per_window = money(ceiling, line?.unit ?? total.unit, line?.scale ?? total.scale);
    const r = room(line);
    if (r) {
      const unit = line?.unit ?? total.unit, scale = line?.scale ?? total.scale;
      first.extra_room = money(r.extra, unit, scale);
      first.base_limit = money(r.base, unit, scale);
      if (r.ends) first.room_window_end = r.ends;
    }
    Object.assign(first, window(total.window, lang));
  } else if (count) {
    Object.assign(first, window(count.window, lang));
  }
  return out;
}

/** Production, or a Card scoped to no environment, which applies in every one. */
export function isLive(environment: string | null | undefined): boolean {
  const env = (environment ?? "").trim().toLowerCase();
  return env === "" || env === "production" || env === "prod" || env === "live";
}

/** A Card on its own: its lines, and its money total and call count with their use. */
export function cardView(m: Mandate, lang: Lang = "en"): CardView {
  const lines = distinct(rules(m, lang));
  let total: CardView["total"] = null;
  const shown = shownTotal(m);
  if (shown) {
    const { total: agg, line } = shown;
    const ok = line?.status === "ok";
    const unit = line?.unit ?? agg.unit;
    const scale = line?.scale ?? agg.scale;
    total = {
      limit: money(ok && line ? line.limit : agg.limit, unit, scale),
      used: ok && typeof line?.used === "number" ? money(line.used, unit, scale) : null,
      ...window(agg.window, lang),
    };
    const r = room(line);
    if (r) {
      total.extra_room = money(r.extra, unit, scale);
      total.base_limit = money(r.base, unit, scale);
      if (r.ends) total.room_window_end = r.ends;
    }
    // What's left and when the day resets, as KIFF says them: the apps draw these, never limit minus used.
    if (total.used && typeof line?.remaining === "number") total.remaining = money(line.remaining, unit, scale);
    if (ok && line?.window_end) total.window_end = line.window_end;
    // Passed through as KIFF says it: the apps show it, never their own words.
    if (ok && line?.pending_text) total.pending_text = line.pending_text;
    // Why its amount has no currency: about the Card, not its use, so whatever the read's status.
    if (line?.unit_words) {
      total.unit_words = line.unit_words;
      if (line.unit_missing) total.unit_missing = { tools: line.unit_missing.tools ?? [], connected: line.unit_missing.connected ?? false };
    }
  }
  let calls: CardView["calls"] = null;
  // The face's count is one the Card's calls can use: a count of 0 is "every call asks first", which the rules already say,
  // and read as the Card's own total it said "0 calls left today of 0" beside a tool allowed 10,000 a day.
  const count = (m.aggregates ?? []).find((a) => !isSum(a.quantity) && !a.per && a.limit > 0 && !isGuard(a));
  if (count) {
    // Its own line: two counts in one window (a 0 beside it) are told apart by the Card's limit, extra room aside.
    const same = (m.limits ?? []).filter((l) => l.status !== "per_item" && l.quantity === count.quantity && l.window === count.window && !isGuard(l));
    const line = same.find((l) => (l.base_limit ?? l.limit) === count.limit) ?? same[0];
    const ok = line?.status === "ok";
    calls = { limit: ok && line ? line.limit : count.limit, used: ok && typeof line?.used === "number" ? line.used : null, ...window(count.window, lang) };
    const r = room(line);
    if (r) {
      calls.extra_room = r.extra;
      calls.base_limit = r.base;
      if (r.ends) calls.room_window_end = r.ends;
    }
    if (typeof calls.used === "number" && typeof line?.remaining === "number") calls.remaining = line.remaining;
    if (ok && line?.window_end) calls.window_end = line.window_end;
    if (ok && line?.pending_text) calls.pending_text = line.pending_text;
  }
  const environment = (m.environment ?? "").trim();
  // Passed through as KIFF words it, each under its tool's title.
  const counted = (m.counted ?? []).flatMap((c) => {
    const lines = (c.lines ?? []).filter((l): l is string => typeof l === "string" && showsWords(l));
    if (typeof c.tool !== "string" || !c.tool || lines.length === 0) return [];
    const title = label(c.tool, (m.grants ?? []).find((g) => g.action === c.tool)?.title);
    return [{ tool: c.tool, title, lines }];
  });
  const each_item = (m.aggregates ?? []).filter((a) => a.per).map((a) => eachItemWords(a, lang));
  // KIFF's own lines, passed through as sent: only strings, never empty ones.
  const signed = (m.lines ?? []).filter((l): l is string => typeof l === "string" && showsWords(l));
  return {
    id: m.id, title: m.title?.trim() || lines[0]?.label || "No actions yet", environment, live: isLive(environment),
    active: m.active, expires: m.valid_until ?? null, rules: lines, total, calls, ...(counted.length ? { counted } : {}),
    ...(each_item.length ? { each_item } : {}),
    ...(signed.length ? { lines: signed } : {}),
  };
}

/**
 * A total for each item apart, in the owner's words, as KIFF says it on a draft: "1 call in any 7 days for each invoice
 * id", "€100.00 in total a day for each customer". A window tafs doesn't know is said as it was sent.
 */
export function eachItemWords(a: NonNullable<Mandate["aggregates"]>[number], lang: Lang = "en"): string {
  // A whole line in the person's language, its window and its item too.
  const w = wordsIn(lang);
  const window = windowWords(a.window, lang).each;
  // The argument as tafs cloud's word for it, never the vendor's English name: "invoice_id" is an invoice.
  const item = w.each_item_name((a.per ?? "").trim().toLowerCase().replace(/[_ ]id$/, ""));
  if (!isSum(a.quantity)) return w.each_item_calls(a.limit, plural(lang, a.limit), window, item);
  const scale = a.scale ?? 0;
  const amount = amountWords({ value: (a.limit / 10 ** scale).toFixed(scale), unit: a.unit ?? "" }) ?? String(a.limit);
  // An amount says it's a total where its window doesn't: "€100.00 in total a day", "€100.00 in any 7 days".
  const over = a.window === "calendar_day" ? w.each_item_total_day : window;
  return w.each_item_amount(amount, over, item);
}

/**
 * The live Cards first, then the active ones; within each, the one that has used the most of its limit first (its
 * money total or its calls, whichever is further along), so the Card in front is the one at work, never an unused
 * one at 200 of 200 while another is half used; then KIFF's order.
 */
function shownOrder(a: CardView, b: CardView): number {
  return Number(b.live) - Number(a.live) || Number(b.active) - Number(a.active) || usedShare(b) - usedShare(a);
}

/** How much of its limit a Card has used, 0 to 1; -1 when its use can't be read, so it goes after those that can. */
export function usedShare(c: CardView): number {
  const shares: number[] = [];
  if (c.total?.used && c.total.limit.minor > 0) shares.push(c.total.used.minor / c.total.limit.minor);
  if (c.calls && typeof c.calls.used === "number" && c.calls.limit > 0) shares.push(c.calls.used / c.calls.limit);
  return shares.length ? Math.max(...shares) : -1;
}

/** What a holder's live Cards allow and have used. */
/**
 * [lang] is the person's, for the lines they read (Home, the Card); Setup's limits and Coach's prompt are built in English
 * around the window's words, so they read it in English, never one language inside another.
 */
/**
 * A draft's Cards shown as one (not "2 Cards" for one approval): its lines together, the first total and count
 * among them (each line keeps its own limits), the earliest end, and every KIFF Card it is in `ids`.
 */
export function oneCard(views: CardView[]): CardView {
  if (views.length === 1) return views[0]!;
  const [first] = [...views].sort(shownOrder);
  const ends = views.map((v) => v.expires).filter((e): e is string => !!e).sort((a, b) => Date.parse(a) - Date.parse(b));
  const counted = views.flatMap((v) => v.counted ?? []);
  const eachItem = views.flatMap((v) => v.each_item ?? []);
  return {
    ...first!,
    active: views.some((v) => v.active),
    live: views.some((v) => v.live),
    expires: ends[0] ?? null,
    rules: distinct(capOnce(views.flatMap((v) => v.rules))),
    total: views.find((v) => v.total)?.total ?? null,
    calls: views.find((v) => v.calls)?.calls ?? null,
    ...(counted.length ? { counted } : {}),
    ...(eachItem.length ? { each_item: eachItem } : {}),
    // Only when KIFF worded every one of them: a Card without lines would vanish beside the worded ones, its limits unsaid.
    ...(views.every((v) => v.lines?.length) ? { cards: views.map((v) => ({ id: v.id, lines: v.lines! })) } : {}),
    lines: undefined,
    ids: views.map((v) => v.id),
  };
}

/**
 * What a holder's live Cards allow and have used. `together` lists the Cards approved as one (the live version's, while KIFF
 * doesn't say a mandate's draft); a mandate with its `draft_id` goes with the others of its draft.
 */
export function summary(cards: Mandate[], lang: Lang = "en", together: string[][] = []): CardSummary {
  const lines = distinct(capOnce(cards.flatMap((c) => rules(c, lang))));
  const tools: string[] = [];
  for (const r of lines) if (r.action && !tools.includes(r.label)) tools.push(r.label);
  const used: Record<string, Money> = {};
  const unknown = new Set<string>();
  for (const c of cards) {
    const action = c.grants?.[0]?.action;
    const shown = shownTotal(c);
    if (!action || !shown) continue;
    const { total, line } = shown;
    if (line?.status === "ok" && typeof line.used === "number") used[action] = money(line.used, line.unit ?? total.unit, line.scale ?? total.scale);
    else unknown.add(action);
  }
  const ends = cards.map((c) => c.valid_until).filter((v): v is string => !!v).sort((a, b) => Date.parse(a) - Date.parse(b));
  return {
    ids: cards.map((c) => c.id),
    active: cards.some((c) => c.active),
    expires: ends[0] ?? null,
    tools,
    rules: lines,
    used,
    usage_unknown: [...unknown],
    cards: grouped(cards, together).map((g) => oneCard(g.map((c) => cardView(c, lang)))).sort(shownOrder),
  };
}

/**
 * A holder's state: waiting while a call of it is held, stopped without an
 * active Card, then paused or working for a taf tafs cloud runs, idle for an
 * agent it doesn't. A taf tafs cloud runs that KIFF lists no Card for at all,
 * revoked or ended included (`noCards`, from KIFF's mandates before the
 * summary drops the ones not in force), is a taf with no app: approved with no
 * Card, it answers its doors and calls no tool, so it isn't stopped. A taf
 * whose Card was revoked or ended still reads stopped.
 */
export function stateOf(card: CardSummary, held: number, run: "paused" | "active" | null, noCards = false): HomeState {
  if (held > 0) return "waiting";
  if (!card.active && !(run !== null && noCards)) return "stopped";
  if (run === null) return "idle";
  return run === "paused" ? "paused" : "working";
}

/** What Home's first line counts of a taf: its state, whether it works from its chat, and its work's status. */
export type HeadlineTaf = { state: string; unscheduled?: boolean; work?: { status?: string; attention?: boolean; line?: string } };

/**
 * Home's first line (docs/api.md, Home): how many tafs are at work; with none, how many are ready to work from their chat; else
 * "0 tafs working". Counted as each taf's row reads, so a new taf with no schedule reads "1 taf ready.", never "0 tafs working."
 * A taf waiting on a connected app's event, or with something gone wrong (`work.attention`), counts as neither.
 */
export function headlineOf(tafs: HeadlineTaf[], lang: Lang = "en"): { words: string } {
  const w = wordsIn(lang);
  const fine = tafs.filter((t) => t.state === "working" && t.work?.status !== "waiting_on_app" && !(t.work?.attention === true && t.work.line));
  const working = fine.filter((t) => t.unscheduled !== true).length;
  const ready = fine.length - working;
  if (working === 0 && ready > 0) return { words: w.home_ready(ready, plural(lang, ready)) };
  return { words: w.home_working(working, plural(lang, working)) };
}

/** How long a run or a change keeps a taf "relevant now" (docs/api.md, Home): 24 hours. */
export const RELEVANT_WINDOW_MS = 24 * 3600_000;

/** Why a taf is relevant now, the first that holds, in this order. */
export type RelevantBecause = "held" | "step" | "knock" | "recent_run" | "recent_change";

/**
 * Whether a taf belongs in a sidebar that shows only what matters now (the iPad's owner layout, docs/api.md, Home), and why:
 * something of it waits in Needs you (a held call, a step it handed over, a knock at one of its doors), or it ran or changed in
 * the last 24 hours. Computed here so every app shows the same tafs; none works it out on the device. A run or a change is
 * counted by its time against tafs cloud's clock: less than 24 hours ago (a time ahead of the clock counts too, as on the iPad).
 */
export function relevantNow(t: { held: boolean; step: boolean; knock: boolean; lastRun?: string | null; lastChange?: string | null }, now: Date): RelevantBecause | undefined {
  if (t.held) return "held";
  if (t.step) return "step";
  if (t.knock) return "knock";
  const recent = (at: string | null | undefined) => {
    const ms = at ? Date.parse(at) : NaN;
    return !Number.isNaN(ms) && now.getTime() - ms < RELEVANT_WINDOW_MS;
  };
  if (recent(t.lastRun)) return "recent_run";
  if (recent(t.lastChange)) return "recent_change";
  return undefined;
}

/** The first colour no other taf has, so a new taf never takes another's. */
export function freeColor(taken: number[]): number {
  for (let c = 0; c < COLORS; c++) if (!taken.includes(c)) return c;
  return taken.length % COLORS;
}

/** Each holder's live Cards and held calls, by KIFF agent. */
export function byHolder(mandates: Mandate[], held: Held[]) {
  const cards = new Map<string, Mandate[]>();
  for (const m of mandates) {
    if (m.revoked_at) continue;
    cards.set(m.subject, [...(cards.get(m.subject) ?? []), m]);
  }
  const waiting = new Map<string, number>();
  // Only a held call waits on someone: a currency ask (card_unit) doesn't stop the taf, it asks for a
  // limit, so it never makes the taf read "Waiting on you" (Needs you still lists it).
  for (const h of held) if ((h.kind ?? "hold") !== "card_unit") waiting.set(h.subject, (waiting.get(h.subject) ?? 0) + 1);
  return { cards, waiting };
}

/** A holder's Cards, a group for each draft: by KIFF's `draft_id`, else by the Cards approved together, else each alone. */
function grouped(cards: Mandate[], together: string[][]): Mandate[][] {
  const groupOf = new Map<string, string>();
  together.forEach((ids, i) => { if (ids.length > 1) for (const id of ids) groupOf.set(id, `v${i}`); });
  const out = new Map<string, Mandate[]>();
  for (const c of cards) {
    const key = c.draft_id ? `d:${c.draft_id}` : groupOf.get(c.id) ?? `m:${c.id}`;
    out.set(key, [...(out.get(key) ?? []), c]);
  }
  return [...out.values()];
}

/**
 * How the apps move the mascot, served on Home as `look.mascot_motion`: `rich` for every account (the owner's choice,
 * 17 Dec), the mascot's body motion and its video loops on top of the app's own animation. Reduced motion on the device
 * is always the still alone, the person's own choice, whatever this says.
 */
export const MASCOT_MOTION = "rich";
