import { type Fetch, KIFF_API, KIFFError, sessionRefusal } from "./kiff.js";
import { fromWords } from "./request.js";
import { endSentence, type Lang, plural, wordsIn } from "./words/index.js";

/**
 * Credits in Plan & usage (docs/accounts.md, "Credits"): read-only, beside the tasks, until
 * credits replace them. KIFF keeps each run of a taf or of Coach that used AI, and works out its
 * credits once; tafs cloud reads that with the person's session, names the tafs, and writes every
 * line the apps show. The apps draw the words as they are and derive nothing but order.
 */

/** KIFF's period credits (GET /v1/me/usage/credits). */
export interface KIFFCredits {
  period: { start: string; end: string };
  current: boolean;
  credits: number;
  runs: number;
  by_agent: Array<{ agent: string; runtime_agent: string; name?: string; credits: number; runs: number }>;
  setup: { credits: number; runs: number };
  free: Record<string, number>;
  /** The balance now, whichever period is read; absent from a KIFF from before it. */
  balance?: KIFFBalance;
}

/** The account's balance as KIFF gives it, for the reader: its figures, and what they may do. */
export interface KIFFBalance {
  kind: "solo" | "company" | "unbounded" | "none";
  state: "ok" | "warning" | "waiting";
  why?: string;
  meter_pct: number | null;
  included: number;
  used: number;
  left: number | null;
  packs_left: number;
  over: number;
  beyond: number;
  beyond_cents: number;
  limit_cents: number;
  seats: number;
  period: { start: string; end: string };
  can_raise: boolean;
  raise_to_cents: number;
  /** `once`: the pack sold once per account (the First month pack) is still on offer; absent from a KIFF before it. */
  can_buy: { solo: boolean; packs: boolean; once?: boolean; tiers?: boolean };
  /** Solo's tier on a Solo account (`solo`, `plus` or `max`), as KIFF keeps it; absent on any other kind. */
  tier?: string;
  billed_by: string;
}

/** One run in KIFF's list (GET /v1/me/usage/credits/runs). */
export interface KIFFRun {
  run: string;
  trigger: string;
  source?: string;
  requester_kind?: string;
  ended: string;
  counted: boolean;
  free?: string;
  credits: number;
  refused: number;
  declined: number;
  kept_until?: string;
}

/** A page of KIFF's runs, and where the next one goes on. */
export interface KIFFRuns {
  items: KIFFRun[];
  next?: string;
}

/** Credits couldn't be read: the words say so, for the apps to show as they are. */
export const UNREADABLE = "Credits can't be read right now. Try again in a moment.";

/** What the read was refused or failed with, for the route to answer. */
export class CreditsError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function read<T>(path: string, token: string, doFetch: Fetch, base: string): Promise<T> {
  let res: Response;
  try {
    res = await doFetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}`, accept: "application/json" } });
  } catch {
    throw new CreditsError(503, UNREADABLE);
  }
  { const refused = await sessionRefusal(res); if (refused) throw refused; }
  if (!res.ok) throw new CreditsError(503, UNREADABLE);
  return (await res.json().catch(() => {
    throw new CreditsError(503, UNREADABLE);
  })) as T;
}

/** The period asked for, as KIFF takes it: "previous", or none for the current one. */
function periodQuery(previous: boolean): string {
  return previous ? "period=previous" : "";
}

/** KIFF's credits for the current period, or the one before. */
export async function readCredits(token: string, previous: boolean, doFetch: Fetch = fetch, base = KIFF_API): Promise<KIFFCredits> {
  const q = periodQuery(previous);
  const k = await read<Partial<KIFFCredits>>(`/v1/me/usage/credits${q ? `?${q}` : ""}`, token, doFetch, base);
  if (!k.period || typeof k.period.start !== "string" || typeof k.period.end !== "string") throw new CreditsError(503, UNREADABLE);
  return { period: k.period, current: k.current === true, credits: count(k.credits), runs: count(k.runs),
    by_agent: Array.isArray(k.by_agent) ? k.by_agent : [], setup: { credits: count(k.setup?.credits), runs: count(k.setup?.runs) },
    free: k.free && typeof k.free === "object" ? k.free : {}, ...(k.balance && typeof k.balance === "object" ? { balance: k.balance } : {}) };
}

/**
 * A taf's own credit use, as a data line for its run (words/index.ts withOwnCredits): its rows of the period's credits,
 * matched as Plan & usage matches them (creditsView: its id, else its KIFF agent; a taf maps to one KIFF agent, so a row
 * never names another taf's id with this one's agent), and its week-one figures when they're kept. Only its own, never
 * another taf's, the account's total or money; English, as tafs cloud's other data lines are. Asked "how many credits
 * have you used?", a taf said its Card counts calls, not credits, while the note beside it in the chat gave the figure.
 */
export function ownCreditsLine(k: KIFFCredits, taf: { id: string; kiffAgent: string }, weekOne?: { credits: number; month: number }): string {
  let c = 0, r = 0;
  for (const a of k.by_agent) {
    if (!a || typeof a !== "object" || (a.runtime_agent !== taf.id && a.agent !== taf.kiffAgent)) continue;
    c += count(a.credits);
    r += count(a.runs);
  }
  const n = (x: number, one: string, many: string) => `${x} ${x === 1 ? one : many}`;
  const day = (iso: string) => iso.slice(0, 10);
  const week = weekOne ? ` Your first week used ${n(count(weekOne.credits), "credit", "credits")}, about ${count(weekOne.month)} a month at that pace.` : "";
  return `Your own credit use, as tafs cloud counts it: ${n(c, "credit", "credits")} over ${n(r, "run", "runs")} this period (${day(k.period.start)} to ${day(k.period.end)}, UTC).${week} When asked about your credits, say these figures as they are: never one of your own, and never another taf's or the account's.`;
}

/** The account's balance now, from KIFF's credits read; unreadable from a KIFF from before it. */
export async function readBalance(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<KIFFBalance> {
  return (await readBalanceAndRuns(token, doFetch, base)).balance;
}

/** The balance now, and how many runs this period counted, from the same read. */
export async function readBalanceAndRuns(token: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<{ balance: KIFFBalance; runs: number }> {
  const k = await readCredits(token, false, doFetch, base);
  const b = k.balance;
  if (!b || !["solo", "company", "unbounded", "none"].includes(b.kind) || !b.period || typeof b.period.end !== "string") {
    throw new CreditsError(503, UNREADABLE);
  }
  return { balance: b, runs: k.runs };
}

/** A page of one taf's runs from KIFF: the person's own, and everyone's on a taf they manage. */
export async function readCreditRuns(token: string, taf: string, previous: boolean, after: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<KIFFRuns> {
  const q = new URLSearchParams({ runtime_agent: taf });
  if (previous) q.set("period", "previous");
  if (after) q.set("cursor", after);
  const k = await read<Partial<KIFFRuns>>(`/v1/me/usage/credits/runs?${q}`, token, doFetch, base);
  // A page with no list isn't an empty one: what's worked out from it (an estimate, the week-one note) would be a guess.
  if (!Array.isArray(k.items)) throw new CreditsError(503, UNREADABLE);
  return { items: k.items, ...(typeof k.next === "string" && k.next ? { next: k.next } : {}) };
}

/** A run in KIFF's own record of a taf's credits: what Coach's estimate and a taf's own estimate read. */
export type CreditRun = Pick<KIFFRun, "run" | "ended" | "credits" | "counted" | "free"> & { trigger?: string };

/** KIFF's answer to Coach's read of a taf's credits couldn't be used: the source is left out, never guessed. */
export class CoachCreditsError extends Error {}

/**
 * A taf's runs that ended in the last 30 days, newest first, as KIFF counts them, read with Coach's permit for
 * the call (POST /v1/coach/credits, {permit, agent}): Coach holds no session of the person's. A counted run
 * carries its counted credits; a trial's (`free: "trial"`) what it would have used, as KIFF works it out; any
 * other free run is the caller's to leave out. The answer is checked strictly: anything else is an error,
 * and the estimate goes on without this source.
 */
export async function readCoachCredits(permit: string, agent: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<CreditRun[]> {
  if (!permit || !agent) throw new CoachCreditsError("no permit or agent");
  let res: Response;
  try {
    res = await doFetch(`${base}/v1/coach/credits`, {
      method: "POST", headers: { "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({ permit, agent }),
    });
  } catch {
    throw new CoachCreditsError("KIFF couldn't be reached");
  }
  if (res.status !== 200) throw new CoachCreditsError(`KIFF answered ${res.status}`);
  const body = await res.json().catch(() => undefined) as { runs?: unknown } | undefined;
  if (!body || typeof body !== "object" || !Array.isArray(body.runs)) throw new CoachCreditsError("not a list of runs");
  return body.runs.map((r: unknown) => {
    const x = r as Partial<Record<keyof CreditRun, unknown>> | null;
    if (!x || typeof x !== "object" || typeof x.run !== "string" || !x.run || typeof x.ended !== "string" || !Number.isFinite(Date.parse(x.ended)) ||
      typeof x.credits !== "number" || !Number.isFinite(x.credits) || x.credits < 0 || typeof x.counted !== "boolean" ||
      !(x.free === undefined || x.free === null || typeof x.free === "string")) {
      throw new CoachCreditsError("a run that isn't one");
    }
    return { run: x.run, ended: x.ended, credits: x.credits, counted: x.counted, ...(typeof x.free === "string" && x.free ? { free: x.free } : {}) };
  });
}

/** KIFF's offering couldn't be read for Coach: nothing is said in its place. */
export class CoachOfferingError extends Error {}

/**
 * What kiff.dev sells the person's account, read with Coach's permit for the call (POST /v1/coach/offering,
 * {permit, channel: "web"}): the same answer as GET /v1/offering?channel=web for that person, in their stored
 * language. It's kept as KIFF sends it. Anything but a 200 with an object holding its items is an error, never a
 * partial answer or a figure from elsewhere.
 */
export async function readCoachOffering(permit: string, doFetch: Fetch = fetch, base = KIFF_API): Promise<Record<string, unknown>> {
  if (!permit) throw new CoachOfferingError("no permit");
  let res: Response;
  try {
    res = await doFetch(`${base}/v1/coach/offering`, {
      method: "POST", headers: { "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({ permit, channel: "web" }),
    });
  } catch {
    throw new CoachOfferingError("KIFF couldn't be reached");
  }
  if (res.status !== 200) throw new CoachOfferingError(`KIFF answered ${res.status}`);
  const body = await res.json().catch(() => undefined) as Record<string, unknown> | undefined;
  if (!body || typeof body !== "object" || Array.isArray(body) || !Array.isArray(body.items)) throw new CoachOfferingError("not an offering");
  return body;
}

const count = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
/** The locale a language formats numbers, amounts and dates in: English as before (en-GB). */
const locale = (lang: Lang) => (lang === "en" ? "en-GB" : lang);
const number = (n: number, lang: Lang = "en") => new Intl.NumberFormat(locale(lang)).format(n);
const credits = (n: number, lang: Lang = "en") => wordsIn(lang).cr_credits(number(n, lang), plural(lang, n));
const runs = (n: number, lang: Lang = "en") => wordsIn(lang).cr_runs(number(n, lang), plural(lang, n));

/** A date of KIFF's period, as KIFF bounds it (UTC): "1 Dec", "1. Dez.", "1 déc.". */
function day(at: Date, lang: Lang = "en"): string {
  return new Intl.DateTimeFormat(locale(lang), { timeZone: "UTC", day: "numeric", month: "short" }).format(at);
}

/**
 * The period's line, with its first and last days as KIFF bounds the period (UTC): the start's
 * date, and the day before the end's date when it ends at midnight (else the end's own date, as
 * a store-billed period ends mid-day), never the instant before the end in the account's
 * zone, which east of UTC is already the next day. "This period: 1,240 credits used · ends on
 * 30 Nov", or "Last period: 980 credits used · 1 Oct to 31 Oct".
 */
export function periodWords(k: Pick<KIFFCredits, "period" | "current" | "credits">, lang: Lang = "en"): string {
  const w = wordsIn(lang);
  const start = new Date(k.period.start), end = new Date(k.period.end);
  // A period that ends at midnight ends the day before; one that ends mid-day (a store's or Stripe's,
  // at the time it was bought) still runs on its end's date, the day the store says it renews.
  const midnight = end.getUTCHours() === 0 && end.getUTCMinutes() === 0 && end.getUTCSeconds() === 0 && end.getUTCMilliseconds() === 0;
  const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() - (midnight ? 1 : 0)));
  const used = k.credits > 0 ? w.cr_used(credits(k.credits, lang)) : k.current ? w.cr_none_yet : w.cr_none;
  if (k.current) return w.cr_this_period(used, day(last, lang));
  return w.cr_last_period(used, day(start, lang), day(last, lang));
}

/** Why runs weren't counted, in words, in the order they're shown. */
const WHY: ReadonlyArray<{ kiff: string; why: string; words: "cr_why_coach" | "cr_why_trial" | "cr_why_failed" }> = [
  { kiff: "setup", why: "coach", words: "cr_why_coach" },
  { kiff: "trial", why: "trial", words: "cr_why_trial" },
  { kiff: "failed", why: "failed", words: "cr_why_failed" },
];

/** The note under the panel. */
export const NOTE = "Each run counts once, when it ends, in whole credits.";

/** A taf as the read names it: its id, its name, its KIFF agent, and whether this person may open it. */
export interface CreditsTaf {
  id: string;
  name: string;
  kiffAgent: string;
  opens: boolean;
}

export interface CreditsView {
  period: { start: string; end: string; current: boolean };
  credits: number;
  runs: number;
  words: string;
  /** Each row; `pace` is its line at this pace ("At this pace, about 640 this month"), once its own runs make one, this period only. */
  tafs: Array<{ taf: string | null; credits: number; runs: number; words: string; pace?: string }>;
  coach: { credits: number; runs: number; words: string } | null;
  not_counted: { runs: number; words: string; lines: Array<{ why: string; runs: number; words: string }> };
  note: string;
  /**
   * Plan & usage's export (GET /v1/usage/credits.csv), only for someone it would answer (`billing.manage`): its
   * heading, and a row per period it exports, in the person's language. Absent for anyone else, so no app draws a
   * button that would be refused.
   */
  export?: { label: string; periods: Array<{ period: "current" | "previous"; label: string }> };
}

/** The export block of Plan & usage (CreditsView.export), in lang's words. */
export function creditsExportOffer(lang: Lang = "en"): NonNullable<CreditsView["export"]> {
  const w = wordsIn(lang);
  return { label: w.cr_export, periods: [{ period: "current", label: w.cr_export_current }, { period: "previous", label: w.cr_export_previous }] };
}

/**
 * The period, in words: each taf that used credits, most first, as the person may see it; the
 * rest (tafs removed since, and those the person doesn't use or oversee) on one row that doesn't
 * open; Coach's row past what the plan includes; and what wasn't counted, and why.
 */
export function creditsView(k: KIFFCredits, tafs: CreditsTaf[], lang: Lang = "en"): CreditsView {
  const w = wordsIn(lang);
  // One row per taf: KIFF can count a taf's runs on more than one line (its scheduled runs and its chat's, under
  // its runtime agent or its KIFF agent), and each would read as the taf with only part of its runs.
  const per = new Map<string, { t: CreditsTaf; credits: number; runs: number }>();
  let rest = { credits: 0, runs: 0, unseen: false };
  for (const a of k.by_agent) {
    const t = tafs.find((x) => x.id === a.runtime_agent) ?? tafs.find((x) => x.kiffAgent === a.agent);
    if (t?.opens) {
      const was = per.get(t.id) ?? { t, credits: 0, runs: 0 };
      per.set(t.id, { t, credits: was.credits + count(a.credits), runs: was.runs + count(a.runs) });
      continue;
    }
    rest = { credits: rest.credits + count(a.credits), runs: rest.runs + count(a.runs), unseen: rest.unseen || t !== undefined };
  }
  const rows: CreditsView["tafs"] = [...per.values()].map(({ t, credits: c, runs: r }) => ({ taf: t.id, credits: c, runs: r, words: `${t.name} · ${credits(c, lang)} · ${runs(r, lang)}` }));
  rows.sort((a, b) => b.credits - a.credits);
  if (rest.runs > 0) {
    const name = rest.unseen ? w.cr_other_tafs : w.cr_removed_tafs;
    rows.push({ taf: null, credits: rest.credits, runs: rest.runs, words: `${name} · ${credits(rest.credits, lang)} · ${runs(rest.runs, lang)}` });
  }
  const coach = k.setup.runs > 0 ? { credits: k.setup.credits, runs: k.setup.runs, words: `${w.cr_coach_past} · ${credits(k.setup.credits, lang)} · ${runs(k.setup.runs, lang)}` } : null;
  const lines = WHY.filter((y) => count(k.free[y.kiff]) > 0).map((y) => ({ why: y.why, runs: count(k.free[y.kiff]), words: `${w[y.words]} · ${runs(count(k.free[y.kiff]), lang)}` }));
  const free = lines.reduce((n, l) => n + l.runs, 0);
  return {
    period: { start: k.period.start, end: k.period.end, current: k.current },
    credits: k.credits, runs: k.runs, words: periodWords(k, lang), tafs: rows, coach,
    not_counted: { runs: free, words: free > 0 ? w.cr_not_counted(runs(free, lang)) : w.cr_not_counted_none, lines },
    note: w.cr_note,
  };
}

export interface TafCreditsView {
  period: { start: string; end: string; current: boolean };
  taf: string;
  credits: number;
  runs: number;
  words: string;
  items: Array<{ run: string; at: string; credits: number; counted: boolean; why: string | null; words: string; opens: boolean }>;
  next?: string;
}

/** What a run's refused and declined calls add to its line: " · 1 action refused by KIFF". */
function blocked(refused: number, declined: number, lang: Lang = "en"): string {
  const w = wordsIn(lang);
  const r = count(refused), d = count(declined);
  const action = (n: number) => w.cr_actions(number(n, lang), plural(lang, n));
  if (r > 0 && d > 0) return ` · ${w.cr_refused_declined(action(r), number(d, lang))}`;
  if (r > 0) return ` · ${w.cr_refused(action(r))}`;
  if (d > 0) return ` · ${w.cr_declined(action(d))}`;
  return "";
}

/** One run, in words: where it came from and what it used, or why it wasn't counted. */
export function runWords(r: KIFFRun, lang: Lang = "en"): string {
  const w = wordsIn(lang);
  if (r.free === "trial" || r.trigger === "trial") return w.cr_trial_run;
  const from = fromWords(r.trigger, r.source, r.requester_kind, lang);
  if (!r.counted) return `${from} · ${r.free === "failed" ? w.cr_failed_not_counted : w.cr_not_counted_run}`;
  return `${from} · ${credits(count(r.credits), lang)}${blocked(r.refused, r.declined, lang)}`;
}

/**
 * A run's credits as its Activity row draws them, ready to draw: the counted credits KIFF's usage record keeps
 * for it (the number the Credits page and the usage record show), or why it used none. Apps draw `words` as
 * they are; `credits` is 0 for a run that wasn't counted.
 */
export interface RunCredits {
  credits: number;
  counted: boolean;
  words: string;
}

export function runCredits(r: KIFFRun, lang: Lang = "en"): RunCredits {
  const w = wordsIn(lang);
  if (r.free === "trial" || r.trigger === "trial") return { credits: 0, counted: false, words: w.cr_trial_run };
  if (!r.counted) return { credits: 0, counted: false, words: r.free === "failed" ? w.cr_failed_not_counted : w.cr_not_counted_run };
  return { credits: count(r.credits), counted: true, words: credits(count(r.credits), lang) };
}

/**
 * Each run's credits by its id, from the first page of KIFF's record of a taf's runs in the period (newest
 * first, as the Activity rows are). A read that fails gives none: a row then has no credits line, never a guess.
 */
export async function runCreditsOf(token: string, taf: string, lang: Lang = "en", doFetch: Fetch = fetch, base = KIFF_API): Promise<Map<string, RunCredits>> {
  try {
    const page = await readCreditRuns(token, taf, false, "", doFetch, base);
    return new Map(page.items.filter((r) => typeof r.run === "string" && r.run).map((r) => [r.run, runCredits(r, lang)] as const));
  } catch {
    return new Map();
  }
}

/** Whether a run's row opens its request: while kiff/agents keeps the run, and never a trial's. */
export function opens(r: KIFFRun, now: Date): boolean {
  if (r.free === "trial" || r.trigger === "trial") return false;
  if (!r.kept_until) return true;
  const kept = Date.parse(r.kept_until);
  return Number.isNaN(kept) || kept > now.getTime();
}

/** One taf's runs in the period, in words, with its line from the period's credits. */
export function tafCreditsView(k: KIFFCredits, page: KIFFRuns, taf: CreditsTaf, now: Date, lang: Lang = "en"): TafCreditsView {
  const w = wordsIn(lang);
  const a = k.by_agent.find((x) => x.runtime_agent === taf.id) ?? k.by_agent.find((x) => x.agent === taf.kiffAgent);
  const c = count(a?.credits), n = count(a?.runs);
  return {
    period: { start: k.period.start, end: k.period.end, current: k.current },
    taf: taf.id, credits: c, runs: n,
    words: `${taf.name} · ${credits(c, lang)} · ${runs(n, lang)} ${k.current ? w.cr_this_period_short : w.cr_last_period_short}`,
    items: page.items.map((r) => ({ run: r.run, at: r.ended, credits: r.counted ? count(r.credits) : 0, counted: r.counted === true,
      why: r.counted ? null : r.free === "setup" ? "coach" : (r.free ?? null), words: runWords(r, lang), opens: opens(r, now) })),
    ...(page.next ? { next: page.next } : {}),
  };
}

/**
 * The currency KIFF's account amounts are in (its `limit_cents`, `raise_to_cents`, a pack's price): ISO 4217. Every figure
 * tafs cloud words is formatted in it, and the raise offer names it beside `from_cents`, so an app formats the amount it
 * signs in the same unit, never one it guessed.
 */
export const ACCOUNT_CURRENCY = "EUR";

/**
 * What Solo includes each month, as KIFF's catalog has it (`meter.SoloIncludedCredits`): the credits every period
 * starts from, which don't carry over. Only where KIFF's balance doesn't say it (soloIncluded).
 */
export const SOLO_INCLUDED_CREDITS = 500;

/**
 * The credits Solo includes each month, for `buy.coach`: KIFF's own figure on a Solo account's balance, so the line never
 * drifts from KIFF; on any other (no plan yet, where KIFF's `included` is 0), KIFF's catalog figure, so the offer never
 * reads "0 credits".
 */
/** Solo's larger tiers by KIFF's id, named as KIFF's plan words name them: the same in every language. */
const TIER_NAMES: Readonly<Record<string, string>> = { plus: "Solo Plus", max: "Solo Max" };

/**
 * What a month gives, under the store offer (`buy.coach`): Solo's line before a plan, on another kind, and on Solo's own
 * month; on Solo Plus or Solo Max that plan by name; on a Solo account whose tier KIFF doesn't give, or gives as one this
 * doesn't know, "your plan", so a larger tier is never called Solo.
 */
export function coachLine(b: Pick<KIFFBalance, "kind" | "tier">, lang: Lang, credits: string): string {
  const w = wordsIn(lang);
  if (b.kind !== "solo" || b.tier === "solo") return w.cr_buy_coach(credits);
  const name = typeof b.tier === "string" && Object.hasOwn(TIER_NAMES, b.tier) ? TIER_NAMES[b.tier] : undefined;
  return name ? w.cr_buy_coach_tier(name, credits) : w.cr_buy_coach_plan(credits);
}

/**
 * The Solo plan by name, untranslated, as the store and Plan & usage show it: Solo, Solo Plus or Solo Max as KIFF gives its
 * tier; on a Solo account whose tier KIFF doesn't give, or gives as one this doesn't know, "Your plan", so a larger tier is
 * never called Solo.
 */
export function planName(b: Pick<KIFFBalance, "tier">, lang: Lang): string {
  if (b.tier === "solo") return "Solo";
  if (typeof b.tier === "string" && Object.hasOwn(TIER_NAMES, b.tier)) return TIER_NAMES[b.tier]!;
  return wordsIn(lang).cr_your_plan;
}

/** From this share of a Solo plan's own credits used, the balance warns (docs/accounts.md, "The balance read"). */
export const SOLO_WARN_PCT = 80;

/**
 * A Solo plan's own meter this period: the share of its included credits used, 0 to 100, floored. KIFF's `left` holds the
 * packs, which are drawn only once the period's credits are used, so the plan's own left is `left − packs_left`. Null on
 * any other kind, or a Solo account KIFF gives no included credits for, where KIFF's own meter stands.
 */
export function soloOwnMeter(b: Pick<KIFFBalance, "kind" | "included" | "left" | "packs_left">): { pct: number } | null {
  const included = count(b.included);
  if (b.kind !== "solo" || included <= 0) return null;
  const left = Math.min(included, Math.max(0, count(b.left) - count(b.packs_left)));
  return { pct: Math.floor(((included - left) * 100) / included) };
}

export function soloIncluded(b: Pick<KIFFBalance, "kind" | "included">): number {
  return b.kind === "solo" && b.included > 0 ? b.included : SOLO_INCLUDED_CREDITS;
}

/**
 * How many new jobs a month Coach's included help sets up, roughly, as kiff.dev's pricing page and the store listings say
 * it from KIFF's set-up allowance (its `SetupAllowance` constant). Words only: KIFF counts Coach's allowance, never tafs cloud.
 */
export const COACH_JOBS_A_MONTH = 4;

/** Euro cents as the apps show them: "€12", or "€12.34". */
function euros(cents: number, lang: Lang = "en"): string {
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat(locale(lang), { style: "currency", currency: ACCOUNT_CURRENCY, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })
    .format(cents / 100);
}

/** The day the period starts again: its end's date, as KIFF bounds it (UTC). "1 Dec". */
function startsAgain(b: KIFFBalance, lang: Lang = "en"): string {
  return day(new Date(b.period.end), lang);
}

const seats = (n: number, lang: Lang = "en") => wordsIn(lang).cr_seats(number(n, lang), plural(lang, n));

/** The balance read (GET /v1/usage/balance): the balance now, in words. */
export interface BalanceView {
  balance: {
    state: KIFFBalance["state"];
    why: string | null;
    meter_pct: number | null;
    words: string;
    detail: string | null;
    warning: string | null;
    /**
     * Raise the limit, offered: its words, the limit now that the raise signs (`from_cents`, in the currency's smallest
     * unit), and that currency (ISO 4217), for the app to format `from_cents` itself.
     */
    raise: { words: string; from_cents: number; currency: string } | null;
    /**
     * What the app may offer this person in the store. `first_month` is the First month pack, offered
     * only while Solo runs, among the packs: `{ready: true, words: null}`. `coach` says what Coach's
     * help includes, set wherever `buy` is, for the app to show under the Solo offer. `tiers`: Solo Plus and Solo Max may be
     * bought, or changed to in the store that bills the plan, exactly as KIFF's `can_buy.tiers` says (false from a KIFF
     * before it). `null`: not offered, as before a plan, where a pack can't be bought.
     */
    buy: { solo: boolean; packs: boolean; tiers: boolean; first_month: { ready: boolean; words: string | null } | null; coach: string } | null;
    /**
     * Whether Plan & usage shows the Credits panel: false only with no plan and no run this period or
     * the last, the two periods the panel shows, as for an account just made.
     */
    credits_panel: boolean;
  };
  plan_line: string;
  plan_tone: KIFFBalance["state"];
  home_line: string | null;
}

/**
 * What waiting means, and what lets the tafs go on, in words for this reader: on Solo a pack, on
 * Company a raise for whoever may make one (an admin of the account otherwise, by role, never by
 * email), else the period starting again. The words a refused chat or Run now shows too.
 */
export function waitingWords(b: Pick<KIFFBalance, "kind" | "why" | "can_raise" | "raise_to_cents" | "can_buy" | "period">, lang: Lang = "en"): string {
  const w = wordsIn(lang);
  const day = startsAgain(b as KIFFBalance, lang);
  const again = w.cr_w_again(day);
  switch (b.why ?? (b.kind === "none" ? "no_plan" : b.kind === "company" ? "limit_reached" : "credits_used_up")) {
    case "no_plan":
      return w.cr_w_no_plan;
    case "limit_reached":
      if (b.can_raise && b.raise_to_cents > 0) return endSentence(w.cr_w_limit_raise(day));
      if (b.can_raise) return endSentence(w.cr_w_limit_ceiling(again));
      return w.cr_w_limit_admin;
    default:
      if (b.can_buy?.packs) return endSentence(w.cr_w_used_pack(again));
      return endSentence(w.cr_w_used_wait(day));
  }
}

/**
 * The balance, in tafs cloud's words (docs/accounts.md, "The balance read"): its line and second
 * line, the bar, the warning from 80% and while waiting, the raise for whoever may make it, what may
 * be bought, and the plan's lines for Settings and Home. The apps draw them as they are. `ranLately`:
 * a run counted this period or the last; with no plan and none, the Credits panel has nothing to show.
 */
export function balanceView(b: KIFFBalance, lang: Lang = "en", ranLately = true): BalanceView {
  const w = wordsIn(lang);
  const c = (n: number) => credits(n, lang);
  const eur = (cents: number) => euros(cents, lang);
  const waiting = b.state === "waiting";
  // On Solo, the bar and the 80% warning measure the plan's own credits this period, as its line says them: KIFF's meter
  // counts the packs in too, so 2,700 used of a 3,000 plan with 6,000 in packs would read 30% beside "300 left".
  const own = soloOwnMeter(b);
  const pct = own ? own.pct : typeof b.meter_pct === "number" ? Math.max(0, Math.min(100, Math.floor(b.meter_pct))) : null;
  const state: KIFFBalance["state"] = own && !waiting ? (own.pct >= SOLO_WARN_PCT ? "warning" : "ok") : b.state;
  const p = w.cr_pct(pct ?? 0);
  const raise = b.kind === "company" && b.can_raise && b.raise_to_cents > 0
    ? { words: w.cr_raise_to(eur(b.raise_to_cents)), from_cents: b.limit_cents, currency: ACCOUNT_CURRENCY } : null;
  // The First month pack is bought once Solo runs, like any pack, and shown only then, among the
  // packs: before a plan, a lone pack that can't be bought only reads as an upsell.
  const firstMonth = b.can_buy?.once === true && b.kind === "solo" && b.can_buy.packs === true ? { ready: true, words: null } : null;
  const buy = b.can_buy && (b.can_buy.solo || b.can_buy.packs || b.can_buy.tiers === true)
    ? { solo: b.can_buy.solo === true, packs: b.can_buy.packs === true, tiers: b.can_buy.tiers === true, first_month: firstMonth, coach: coachLine(b, lang, c(soloIncluded(b))) } : null;
  let words: string, detail: string | null = null, warning: string | null = null, plan: string, home: string | null = null;
  switch (b.kind) {
    case "solo": {
      // KIFF's left holds the packs too, and packs never expire: the plan's line says the plan's own credits this period,
      // and the packs are their own line.
      const name = planName(b, lang);
      const left = Math.max(0, count(b.left) - count(b.packs_left));
      words = waiting ? w.cr_plan_used_up(name) : w.cr_plan_left(name, c(left));
      const parts: string[] = [];
      if (count(b.packs_left) > 0) parts.push(w.cr_packs_left(c(count(b.packs_left))));
      if (count(b.over) > 0) parts.push(w.cr_over_part(c(count(b.over))));
      detail = parts.length ? parts.join(" · ") : null;
      // Packs held carry the tafs on past the plan's credits, whatever can be bought: never "they wait", never "buy one".
      if (state === "warning") {
        warning = count(b.packs_left) > 0 ? w.cr_solo_warn_have_packs(p)
          : b.can_buy?.packs ? w.cr_solo_warn_pack(p) : endSentence(w.cr_solo_warn_wait(p, startsAgain(b, lang)));
      }
      plan = waiting ? w.cr_plan_waiting(name) : w.cr_plan_line_left(name, c(left));
      if (state === "warning") home = w.cr_solo_home(p);
      break;
    }
    case "company": {
      const team = w.cr_company(seats(count(b.seats), lang));
      if (count(b.beyond) === 0) {
        words = w.cr_co_used_of(team, number(count(b.used), lang), c(count(b.included)));
        // While the tafs wait at the limit, the warning says it and how to go on: the limit's line isn't said again.
        detail = waiting ? null : w.cr_co_detail_limit(eur(count(b.limit_cents)));
      } else {
        words = w.cr_co_used_beyond(team, eur(count(b.beyond_cents)), eur(count(b.limit_cents)));
        detail = w.cr_co_detail_beyond;
      }
      if (b.state === "warning") warning = w.cr_co_warn(p);
      plan = waiting ? w.cr_co_plan_waiting : w.cr_co_plan(team, c(count(b.used)));
      if (b.state === "warning") home = w.cr_co_home(p);
      break;
    }
    case "unbounded": {
      const name = b.billed_by === "contract" ? w.cr_agreement : w.cr_no_limit;
      words = w.cr_ub_words(name, count(b.used) > 0 ? w.cr_used(c(count(b.used))) : w.cr_none_yet);
      plan = w.cr_ub_plan(name, c(count(b.used)));
      break;
    }
    default:
      words = w.cr_no_plan;
      plan = w.cr_no_plan_line;
      break;
  }
  if (waiting) {
    warning = waitingWords(b, lang);
    home = warning;
  }
  return {
    balance: { state, why: waiting ? (b.why ?? null) : null, meter_pct: b.kind === "solo" || b.kind === "company" ? pct : null,
      words, detail, warning, raise, buy, credits_panel: b.kind !== "none" || ranLately },
    plan_line: plan, plan_tone: state, home_line: home,
  };
}

/** One row of KIFF's credits by day (GET /v1/me/usage/credits/days): a taf's or Coach's (setup) counted runs on a day. */
export interface KIFFCreditDay { day: string; agent: string; runtime_agent: string; name?: string; setup: boolean; credits: number; runs: number }

/** KIFF's credits by day for the current period, or the one before, in the account's zone. */
export interface KIFFCreditDays { period: { start: string; end: string }; current: boolean; time_zone: string; days: KIFFCreditDay[] }

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * KIFF's credits by day, for the export: only for whoever manages billing, which KIFF checks too (403 is passed on as
 * it came). An answer that isn't a list of days, or a row that isn't one, is unreadable, never a shorter file.
 */
export async function readCreditDays(token: string, previous: boolean, doFetch: Fetch = fetch, base = KIFF_API): Promise<KIFFCreditDays> {
  const q = periodQuery(previous);
  const k = await read<Partial<KIFFCreditDays>>(`/v1/me/usage/credits/days${q ? `?${q}` : ""}`, token, doFetch, base);
  if (!k.period || typeof k.period.start !== "string" || typeof k.period.end !== "string" || !Array.isArray(k.days)) throw new CreditsError(503, UNREADABLE);
  const days = k.days.map((d: Partial<KIFFCreditDay>) => {
    if (!d || typeof d.day !== "string" || !DAY.test(d.day) || typeof d.agent !== "string" || typeof d.runtime_agent !== "string") throw new CreditsError(503, UNREADABLE);
    return { day: d.day, agent: d.agent, runtime_agent: d.runtime_agent, ...(typeof d.name === "string" ? { name: d.name } : {}),
      setup: d.setup === true, credits: count(d.credits), runs: count(d.runs) };
  });
  return { period: k.period, current: k.current === true, time_zone: typeof k.time_zone === "string" ? k.time_zone : "UTC", days };
}

/**
 * A cell as a spreadsheet reads it as text: one that starts with `=`, `+`, `-`, `@`, a tab or a carriage return gets a
 * leading `'`, so it's never a formula; then, as RFC 4180 has it, one holding a comma, a quote or a line break is
 * quoted, its quotes doubled.
 */
export function csvCell(value: string | number): string {
  let s = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The export's columns: a row per day and taf, Coach's apart. Names stay English, as a file read by tools. */
export const CREDITS_CSV_HEADER = ["date", "taf", "taf_id", "credits", "runs"] as const;

/**
 * The period's credits as CSV: a row per day (in the account's zone) and taf, as KIFF counted them, the same figures
 * and the same rows Plan & usage shows (creditsView). A taf the person may see (`opens`) is named by tafs cloud's own
 * name for it, its `taf_id` the one `GET /v1/tafs` gives, KIFF's lines for it on a day added up; the rest of a day's
 * runs go on one row with no id: "Other tafs" when any is a taf the person doesn't use or oversee, else "Removed tafs".
 * Coach's runs are "Coach". Nothing about a run but its count and credits, and nobody who started one. Lines end in
 * CRLF, as RFC 4180 has it.
 */
export function creditsCSV(k: KIFFCreditDays, tafs: readonly CreditsTaf[], lang: Lang = "en"): string {
  const w = wordsIn(lang);
  type Row = { day: string; kind: "taf" | "coach" | "rest"; name: string; id: string; credits: number; runs: number; unseen?: boolean };
  const rows: Row[] = [];
  const at = new Map<string, Row>();
  const add = (key: string, row: Row) => {
    const was = at.get(key);
    if (!was) { at.set(key, row); rows.push(row); return; }
    was.credits += row.credits; was.runs += row.runs; was.unseen = was.unseen || row.unseen;
  };
  for (const d of k.days) {
    if (d.setup) { add(`${d.day}\u0000coach`, { day: d.day, kind: "coach", name: "Coach", id: "", credits: d.credits, runs: d.runs }); continue; }
    const t = tafs.find((x) => x.id === d.runtime_agent) ?? tafs.find((x) => x.kiffAgent === d.agent);
    if (t?.opens) add(`${d.day}\u0000taf\u0000${t.id}`, { day: d.day, kind: "taf", name: t.name, id: t.id, credits: d.credits, runs: d.runs });
    else add(`${d.day}\u0000rest`, { day: d.day, kind: "rest", name: "", id: "", credits: d.credits, runs: d.runs, unseen: t !== undefined });
  }
  const lines = [CREDITS_CSV_HEADER.join(",")];
  for (const r of rows) {
    const name = r.kind !== "rest" ? r.name : r.unseen ? w.cr_other_tafs : w.cr_removed_tafs;
    lines.push([r.day, name, r.id, r.credits, r.runs].map(csvCell).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}
