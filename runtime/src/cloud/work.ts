import { type Fired, type Run, stoppedAtFreeSum } from "./agents.js";
import { type Lang, plural, type When, wordsIn } from "./words/index.js";
import type { RunCredits } from "./credits.js";
import type { DeliveryView } from "./delivery.js";
import { checkCause, type Health, healthLine } from "./health.js";
import type { Sent } from "./doors/model.js";
import { isYourStep, type YourStepView, yourStepsOf } from "./yourstep.js";

/**
 * Where a taf's work stands, as both apps show it (docs/reliability.md, "The taf's view"):
 * worked out here from its runs as kiff/agents keeps them, with every line in words and every
 * time already written in the account's time zone. An app formats nothing.
 */

/** A taf's status, the most pressing first. */
export type WorkStatus = "halted" | "needs_you" | "retrying" | "working" | "waiting_on_app" | "paused" | "idle";

/** What else says where a taf stands: halted, its schedule off, no schedule at all, its next run. */
export interface TafNow {
  /** Its person hasn't started it yet (handler.ts Taf.waits). */
  waits?: boolean;
  paused?: boolean; halted?: boolean; unscheduled?: boolean; next?: string | null; fired?: Fired[];
  /** It has an open door: with no schedule, it works from its doors as well as its chat. */
  doors?: boolean;
  /** The app its check reads, by its connection's own name (connections.ts checkAppOf): its lines name it, else "the app". */
  checkApp?: string;
  /** An app one of its connections needs signing in again to, by the connection's own name, `""` with none (connections.ts signedOutApp). */
  signedOut?: string;
  /** Whose work it is, for a run its account's free sum stopped (freeSumLine). */
  who?: Who;
}

/** What the home list shows of a taf's work. */
export interface WorkSummary {
  status: WorkStatus;
  line: string;
  /** How many of its recent requests need the owner. */
  needs_you: number;
  /**
   * Only when its line says something went wrong (its last check couldn't read, its last run stopped at a cap or
   * failed, its health): an app draws that, never "Working" or the next run, which read as all's well.
   */
  attention?: true;
}

/** One request as the taf's page shows it, newest first. */
export interface RequestView {
  id: string;
  at: string;
  state: "done" | "working" | "retrying" | "needs_you" | "waiting" | "stopped" | "failed";
  line: string;
  /** What a waiting run waits for, in the connection's words, when it waits for a vendor's event (the slow-tools design). */
  waiting_for?: string;
  /** Why a failed run stopped, as kiff/agents' code (`runFailure`), when it has one: its words are the line. */
  code?: string;
  /** A step the taf handed its owner, waiting for "Done" or "Skip it" (yourstep.ts): its line is the step's. */
  your_step?: YourStepView;
  /** What it used, from KIFF's usage record (credits.ts, runCredits), ready to draw; absent until KIFF counts it, or when the record can't be read. */
  credits?: RunCredits;
  /** Where its result went: the door's reply as far as tafs cloud sent it, and each place of the taf's own (delivery.ts). */
  deliveries: Array<{ place: "door_reply"; state: Sent["status"]; line: string; send_again?: true; waits?: true } | DeliveryView>;
}

/**
 * A firing that didn't end in finished work, as the taf's page shows it: one its schedule skipped (nothing was
 * run), one whose check couldn't read the app, and one whose run didn't finish (its work goes to the next run,
 * or was dropped). An app that doesn't know a `why` draws its `words` plainly.
 */
export interface SkippedView {
  due: string;
  why: "missed" | "busy" | "switching" | "check_failed" | "retrying" | "unfinished" | "too_large" | "credits" | "sign_in";
  words: string;
}

/**
 * The firings the page lists, with why each is there. A halt's skip has its own words elsewhere. Work too big
 * for one run, and work waiting for credits, are listed too: no run started, and the owner can fix either.
 */
const SKIPPED_WHY: Record<string, SkippedView["why"]> = {
  skipped_missed: "missed", skipped_busy: "busy", skipped_switching: "switching",
  failed_check: "check_failed", failed_retrying: "retrying", failed_unfinished: "unfinished",
  skipped_too_large: "too_large", skipped_credits: "credits",
  // A run its stopped sign-in held before it started (browser batch 2, kiff/agents' held_sign_in): no run, no failure.
  held_sign_in: "sign_in",
};

/** How many skipped firings the page shows, newest first, and from how far back. */
const SKIPPED_SHOWN = 5;
const SKIPPED_DAYS = 7;

/**
 * The firings of the taf's schedule that didn't end in finished work lately, in words: one that came too
 * late, while its last run was still working or while the taf switched versions, one whose check couldn't
 * read the app, and one whose run didn't finish.
 */
export function skippedOf(fired: Fired[], zone: string, now: Date, lang: Lang = "en"): SkippedView[] {
  const w = wordsIn(lang);
  const since = now.getTime() - SKIPPED_DAYS * 86_400_000;
  return fired
    .filter((f) => SKIPPED_WHY[f.outcome] !== undefined && new Date(f.due).getTime() >= since)
    .slice(0, SKIPPED_SHOWN)
    .map((f) => {
      const why = SKIPPED_WHY[f.outcome]!;
      const when = whenIn(f.due, zone, now, lang);
      const words = {
        missed: w.work_skipped_late, busy: w.work_skipped_busy, switching: w.work_skipped_switching,
        // A check of its own cause (health.ts checkCause) failed, the app wasn't unreadable.
        check_failed: checkCause(f.reason) ? w.work_check_stuck : w.work_check_failed, retrying: w.work_run_retrying, unfinished: w.work_run_unfinished,
        too_large: w.work_skipped_too_large, credits: w.work_skipped_credits, sign_in: w.work_skipped_sign_in,
      }[why](when);
      return { due: new Date(f.due).toISOString(), why, words };
    });
}

/** A needs_you older than this no longer counts on the list: it stays on the taf's page. */
const NEEDS_YOU_DAYS = 7;

/**
 * The day a time falls on, as every app shows it (b-tc-activity-record, one served rule): nothing for today (the time
 * alone), yesterday by name, the other days of the week either side by weekday, and any day further off by its date
 * ("Sun 13 Dec"), with the year once it isn't this year. Days are counted in the account's zone. `style` is the
 * weekday's length: "short" beside a time, "long" for a day's title.
 */
export function dayOf(at: Date, zone: string, now: Date, lang: Lang, style: "short" | "long"): { day?: string; rel?: true } {
  const tz = validZone(zone);
  const locale = lang === "en" ? "en-GB" : lang;
  const ymd = (x: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(x);
  const a = ymd(at), b = ymd(now);
  const ago = Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
  if (ago === 0) return {};
  if (ago === 1) return { day: new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-1, "day"), rel: true };
  // Within the week either side, a weekday names one day; a week away it would name today's own weekday.
  if (Math.abs(ago) < 7) return { day: new Intl.DateTimeFormat(locale, { timeZone: tz, weekday: style }).format(at) };
  return { day: new Intl.DateTimeFormat(locale, { timeZone: tz, weekday: style, day: "numeric", month: "short", ...(a.slice(0, 4) === b.slice(0, 4) ? {} : { year: "numeric" }) }).format(at) };
}

/** A word that stands alone, as a title or at the start of a line: its first letter as a capital, where the script has one. */
export function standing(word: string, lang: Lang): string {
  return word.charAt(0).toLocaleUpperCase(lang) + word.slice(1);
}

/** A time as the owner reads it, standing alone: "14:20" today, "Yesterday 14:20", "Fri 14:20", "Sun 13 Dec 14:20". */
export function timeIn(at: string | Date, zone: string, now: Date, lang: Lang = "en"): string {
  const t = whenIn(at, zone, now, lang);
  return t.day ? `${t.rel ? standing(t.day, lang) : t.day} ${t.hm}` : t.hm;
}

/** A time as a line says it in the person's language: hours and minutes, and its day (dayOf) when it isn't today. */
export function whenIn(at: string | Date, zone: string, now: Date, lang: Lang = "en"): When {
  const d = typeof at === "string" ? new Date(at) : at;
  const tz = validZone(zone);
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return { hm, ...dayOf(d, tz, now, lang, "short") };
}

function validZone(zone: string): string {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: zone || "UTC" });
    return zone || "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * A failed run's code and its words for people, when kiff/agents gave both (`code`, `error`): passed on to the
 * apps as they are, so a new code needs no tafs release. A run with no code has none: its error text is never shown
 * as words for people where a code would be. The words are one line, at most 400 characters.
 */
export function runFailure(r: { status?: unknown; error?: unknown; code?: unknown; tally?: Run["tally"]; resets_at?: unknown }, lang: Lang = "en",
  when: { zone?: string; now?: Date } = {}): { code: string; words: string } | undefined {
  if (r.status !== "ERROR" || typeof r.code !== "string" || !/^[a-z_]{1,40}$/.test(r.code) || typeof r.error !== "string") return undefined;
  // A day's AI limit says when it goes on, in the person's zone and language; with no time kiff/agents can be read
  // for, its own words pass through below, never a line with no time in it.
  const limit = LIMIT_WORDS[r.code];
  const resets = typeof r.resets_at === "string" ? new Date(r.resets_at) : undefined;
  if (limit && resets && !Number.isNaN(resets.getTime())) {
    const time = whenIn(resets, when.zone ?? "UTC", when.now ?? new Date(), lang);
    return { code: r.code, words: wordsIn(lang)[sentAny(r.tally) ? limit[1] : limit[0]](time) };
  }
  // A code tafs cloud knows is worded from its own catalog, in the person's language; any other passes
  // kiff/agents' words through, so a new code needs no tafs release (docs/languages.md).
  const own = CODE_WORDS[r.code];
  // A run that had sent something (a call that went through) already acted: it says it stopped partway, not that it
  // stopped, and makes no claim about credits. A failed run uses none either way (KIFF counts it free). What the run
  // did decides, never how it got there.
  if (own === "code_ai_unavailable" && sentAny(r.tally)) return { code: r.code, words: wordsIn(lang).code_ai_unavailable_partway };
  if (own) return { code: r.code, words: wordsIn(lang)[own] };
  const flat = r.error.replace(/\s+/g, " ").trim();
  if (!flat) return undefined;
  return { code: r.code, words: flat.length > 400 ? `${flat.slice(0, 399)}…` : flat };
}

/**
 * A failed run's reason, as the apps read it: kiff/agents' own code (`ai_unavailable`), `timeout` for a run that
 * reached its time limit, else `failed`. An app that doesn't know a code shows the words, with no Retry.
 */
export function failureCode(r: { error?: unknown; code?: unknown; status?: unknown; tally?: Run["tally"] }): string {
  const coded = runFailure(r);
  if (coded) return coded.code;
  return FAILED_WORDS[typeof r.error === "string" ? r.error.trim() : ""] === "run_failed_time" ? "timeout" : "failed";
}

/**
 * Whether trying a failed run's message again is safe: only when its record proves nothing it did acted, never when
 * the record can't say. Not safe when kiff/agents resumed it after a crash (`resumes`) or its lease ran out (it may
 * have acted with its turns not stored yet), when `sent` is absent (a kiff/agents that doesn't count writes), or when
 * it had turns but no `tally` to say what they did. Safe when `sent` is 0 and either it never had a turn, or its tally
 * shows no call sent, held or of unknown outcome and nothing went through. Sent again, the message could act twice.
 */
export function retrySafe(r: { tally?: Run["tally"]; done?: unknown[]; sent?: number; turns?: number; resumes?: number; error?: unknown }): boolean {
  if ((r.resumes ?? 0) > 0 || FAILED_LEASE.has(typeof r.error === "string" ? r.error.trim() : "")) return false;
  if (r.sent !== 0) return false;
  if (Array.isArray(r.done) && r.done.length > 0) return false;
  // A tally that shows anything acted settles it, whatever the turns.
  if (Object.values(r.tally ?? {}).some((t) => (t?.sent ?? 0) > 0 || (t?.held ?? 0) > 0 || (t?.unknown ?? 0) > 0)) return false;
  return (r.turns ?? 0) === 0 || r.tally !== undefined;
}

/**
 * Whether a failed run offers Try again (the thread's `failed.retry`, the stream's `end.retry`): only when sending it
 * again is safe (retrySafe) and could work. At a day's AI limit (`ai_limit_account`, `ai_limit_service`) it would only
 * stop at the limit again, so not before kiff/agents' `resets_at`, nor when it gives none to read.
 */
export function retryOffered(r: Parameters<typeof retrySafe>[0] & { code?: unknown; resets_at?: unknown }, now: Date): boolean {
  if (r.code === "ai_limit_account" || r.code === "ai_limit_service") {
    const resets = Date.parse(typeof r.resets_at === "string" ? r.resets_at : "");
    if (!(resets <= now.getTime())) return false;
  }
  return retrySafe(r);
}

/** kiff/agents' words for a run whose invocation stopped mid-work: what it did isn't all recorded. */
const FAILED_LEASE = new Set(["its lease ran out: the invocation crashed or timed out"]);

/** Whether a run's record has a call that went through: kiff/agents' `tally`, any tool's `sent` above 0. */
function sentAny(tally: Run["tally"] | undefined): boolean {
  return Object.values(tally ?? {}).some((t) => typeof t?.sent === "number" && t.sent > 0);
}

/**
 * How a run's counted calls went, from kiff/agents' tally (never the model's words): `sent`, the calls that went;
 * `missed`, those that weren't sent (refused, failed, or held and never answered); `unknown`, those whose answer never
 * came. A run with no tally counts none, and a count that isn't a whole positive number counts nothing.
 */
export function missedOf(tally: Run["tally"] | undefined): { sent: number; missed: number; unknown: number } {
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  let sent = 0, missed = 0, unknown = 0;
  for (const t of Object.values(tally ?? {})) {
    sent += n(t?.sent);
    missed += n(t?.refused) + n(t?.failed) + n(t?.held);
    unknown += n(t?.unknown);
  }
  return { sent, missed, unknown };
}

/** Whether every call a run counted was sent: none refused, failed, held or unknown (none counted is all sent). */
export function allSent(tally: Run["tally"] | undefined): boolean {
  const { missed, unknown } = missedOf(tally);
  return !missed && !unknown;
}

/**
 * The line of a run that answered while not every counted call was sent ("Done" only when each was), or undefined: the
 * time, then a clause for the calls that didn't go through and one for those whose outcome isn't known, by count only,
 * never a tool, an address or a refusal's words. None sent at all says so.
 */
export function endedLine(r: Run, at: When, lang: Lang): string | undefined {
  if (allSent(r.tally)) return undefined;
  const { sent, missed, unknown } = missedOf(r.tally);
  const w = wordsIn(lang);
  const parts = [w.work_ended_at(at)];
  if (!sent && !unknown) parts.push(w.work_steps_none_through);
  else if (!sent && !missed) parts.push(w.work_steps_all_unknown);
  else {
    if (missed) parts.push(w.work_steps_not_through(missed, plural(lang, missed)));
    if (unknown) parts.push(w.work_steps_unknown(unknown, plural(lang, unknown)));
  }
  return parts.join(" · ");
}

/** The run codes tafs cloud words itself, by catalog key. */
const CODE_WORDS: Record<string, "code_ai_unavailable"> = { ai_unavailable: "code_ai_unavailable" };

/** The day's AI limits kiff/agents stops a run at, by their lines: before it acted, and partway. */
const LIMIT_WORDS: Record<string, ["code_ai_limit_account" | "code_ai_limit_service", "code_ai_limit_account_partway" | "code_ai_limit_service_partway"]> = {
  ai_limit_account: ["code_ai_limit_account", "code_ai_limit_account_partway"],
  ai_limit_service: ["code_ai_limit_service", "code_ai_limit_service_partway"],
};

/**
 * kiff/agents' words for how a run failed (runner/runner.go's Failed*, run/runs.go's lease and claim errors): a
 * fixed set, in English, saying what failed and never why. tafs cloud says each in the person's language. Any
 * other text is kept for an English reader ("It failed: …") and reads as a plain "It failed" in any other
 * language: never English inside another language's screen.
 */
const FAILED_WORDS: Record<string, "run_failed_error" | "run_failed_time" | "run_failed_start" | "run_failed_tools" | "run_failed_switching" | "run_failed_access" | "run_failed_halted"
  | "run_needs_you_restarts" | "run_needs_you_never_started" | "run_failed_after_held"> = {
  "the run failed": "run_failed_error",
  "its lease ran out: the invocation crashed or timed out": "run_failed_error",
  "the run reached its time limit": "run_failed_time",
  "the agent could not be built": "run_failed_start",
  "the run could not be started": "run_failed_start",
  "no invocation claimed it in time": "run_failed_start",
  // A run whose first turn never came back made no call: it reads as not started, never as stopped partway.
  "the run failed before its first step, so nothing was done": "run_failed_start",
  "the AI provider refused the agent's tools, so the run didn't start": "run_failed_tools",
  "the agent is switching versions, so the run didn't start": "run_failed_switching",
  "the person who asked may no longer use this agent, so the run stopped": "run_failed_access",
  "the agent is halted, so the run didn't go on": "run_failed_halted",
  "it could not be started in the background": "run_failed_start",
  "it could not continue once KIFF resolved its held calls": "run_failed_after_held",
  // A run past its last try, said as its error and as the reason it needs you (run/runs.go, NeedsYou, NeverStarted).
  "It stopped 3 times while it worked, and was restarted each time from its last safe step. It needs you to look at it.": "run_needs_you_restarts",
  "It couldn't start: no invocation picked it up after 3 tries. It needs you to look at it.": "run_needs_you_never_started",
};

/**
 * Why a run needs the owner, in the person's language when it's one of kiff/agents' own reasons (a run past its
 * last try); any other reason is shown as it came, and none reads as "Needs you".
 */
export function needsYouLine(reason: string | null | undefined, lang: Lang = "en"): string {
  const w = wordsIn(lang);
  const text = (reason ?? "").trim();
  const key = FAILED_WORDS[text];
  return key ? w[key] : text || w.work_needs_you;
}

/** A failed run's line in the person's language, from kiff/agents' words for it. */
export function failedLine(error: string | null | undefined, lang: Lang = "en"): string {
  const w = wordsIn(lang);
  const text = (error ?? "").trim();
  const key = FAILED_WORDS[text];
  if (key) return w[key];
  return text && lang === "en" ? w.work_failed_because(text) : w.work_failed;
}

/** The taf a run is of, as the person knows it; `coach` when it's their Coach. */
export interface Who {
  name: string;
  coach?: boolean;
}

/**
 * A run KIFF's sum for an account with no plan stopped, in the person's words: what's done and that it can go on, or that
 * what comes before a plan is used up. Undefined for any other run. A reason tafs cloud doesn't know gets the first, which
 * sells nothing.
 */
export function freeSumLine(r: Pick<Run, "stop" | "stop_why">, who: Who, lang: Lang = "en"): string | undefined {
  if (!stoppedAtFreeSum(r)) return undefined;
  const w = wordsIn(lang);
  if (r.stop_why !== "allowance_used") return w.allowance_share(who.name);
  return who.coach ? w.allowance_used_coach : w.allowance_used_taf(who.name);
}

/** One run as a request: its state and the words for it. `who`: the run's taf, for the words that name it. */
export function requestOf(r: Run, zone: string, now: Date, sent: Sent[] = [], again = new Set<string>(), own: DeliveryView[] = [], lang: Lang = "en", who?: Who): RequestView {
  const w = wordsIn(lang);
  const at = (t: string | Date) => whenIn(t, zone, now, lang);
  // The newest stamp per run: a reply sent again replaces the one that wasn't.
  const last = sent.find((s) => s.run === r.id);
  const deliveries: RequestView["deliveries"] = last ? [{
    place: "door_reply" as const, state: last.status,
    // A reply held for the owner (replies `ask`, a concern, or a writer the taf couldn't answer) was never sent to the
    // provider: it waits for them, and never reads as a refusal.
    // Answered in part (FOR_OWNER): the reply went, and the rest still waits for the owner.
    line: last.status === "sent" ? (last.waits ? `${w.work_replied_at(at(last.at))} · ${w.act_held}` : w.work_replied_at(at(last.at)))
      : last.status === "held" ? w.act_held : w.work_reply_not_sent(last.why ?? w.work_provider_refused),
    ...(last.waits ? { waits: true as const } : {}),
    ...(last.status === "not_sent" && again.has(r.id) ? { send_again: true as const } : {}),
  }] : [];
  deliveries.push(...own);
  const base = { id: r.id, at: r.created, deliveries };
  if (r.state === "needs_you") return { ...base, state: "needs_you", line: needsYouLine(r.reason, lang) };
  if (r.state === "retrying") {
    const of = r.try && r.of ? w.work_try_of(r.try, r.of) : "";
    return { ...base, state: "retrying", line: r.next_at ? w.work_retry_at(at(r.next_at), of) : w.work_retry_soon(of) };
  }
  switch (r.status) {
    case "PENDING":
    case "RUNNING":
      return { ...base, state: "working", line: w.work_working };
    case "PAUSED": {
      // A step handed to the owner reads as theirs to do, never as an approval: it comes first.
      const step = yourStepsOf(r, lang)[0];
      if (step) return { ...base, state: "waiting", line: step.words.line, your_step: step };
      if (r.requirements?.some((q) => q.exception && !q.answered && !isYourStep(q))) return { ...base, state: "waiting", line: w.work_waiting_approval };
      // An open card is the owner's to answer: it comes before any wait on the app, so an owner's question is never drawn as the app's.
      if (r.requirements?.some((q) => q.kind === "card" && !q.answered)) return { ...base, state: "waiting", line: w.work_waiting_answer };
      const wait = r.requirements?.find((q) => q.kind === "event" && !q.answered && q.wait)?.wait;
      if (wait) {
        const words = wait.words?.trim() || w.work_waiting_event(wait.event);
        return { ...base, state: "waiting", line: words, waiting_for: words };
      }
      return { ...base, state: "waiting", line: w.work_waiting_answer };
    }
    case "COMPLETED": {
      // A hand-off the receiving taf didn't finish (delivery.ts): the run's own work is done, and its
      // managers have something to do, so it reads as theirs, never as "Done".
      const dead = own.find((d) => d.needs_you);
      if (dead) return { ...base, state: "needs_you", line: dead.line };
      // A run cut off at its turn or cost cap ended without finishing: it stopped, and says why (never "Done").
      if (r.stop === "turn_cap") return { ...base, state: "stopped", line: w.work_capped_turns(at(r.updated)) };
      // Not its own cost limit: the account's sum before a plan. With no name to say it of, only that it stopped.
      if (stoppedAtFreeSum(r)) return { ...base, state: "stopped", line: (who && freeSumLine(r, who, lang)) ?? w.work_stopped_at(at(r.updated)) };
      if (r.stop === "cost_cap") return { ...base, state: "stopped", line: w.work_capped_cost(at(r.updated)) };
      // Its reply was cut off at its length limit, or the AI declined to go on: stopped, and says which.
      if (r.stop === "max_token") return { ...base, state: "stopped", line: w.work_stopped_out_of_room(at(r.updated)) };
      if (r.stop === "refused") return { ...base, state: "stopped", line: w.work_stopped_declined(at(r.updated)) };
      // Done only when it answered (or a run from before stops were kept): any other stop, one tafs doesn't know
      // included, reads as stopped, never as success.
      if (r.stop && r.stop !== "answered") return { ...base, state: "stopped", line: w.work_stopped_at(at(r.updated)) };
      // It answered: "Done" only when every call it made was sent, by their records; otherwise what happened to them
      // (endedLine). The state stays done: only its words change.
      return { ...base, state: "done", line: endedLine(r, at(r.updated), lang) ?? w.work_done_at(at(r.updated)) };
    }
    case "CANCELLED":
      return { ...base, state: "stopped", line: w.work_stopped };
    default: {
      const coded = runFailure(r, lang, { zone, now });
      if (coded) return { ...base, state: "failed", line: coded.words, code: coded.code };
      return { ...base, state: "failed", line: failedLine(r.error, lang) };
    }
  }
}

/** A taf's status and line on the list, from its recent runs, newest first. */
/** `dead`: the lines of its hand-offs the receiving taf didn't finish (delivery.ts), each one the managers' to send again. */
export function summaryOf(runs: Run[], how: boolean | TafNow, zone: string, now: Date, lang: Lang = "en", health?: Health, dead: string[] = []): WorkSummary {
  const w = wordsIn(lang);
  const { waits = false, paused = false, halted = false, unscheduled = false, next = null, fired = [], checkApp, doors = false, signedOut, who } = typeof how === "boolean" ? { paused: how } as TafNow : how;
  // Halted stops everything, its holds included: that comes first.
  if (halted) return { status: "halted", line: w.work_halted, needs_you: 0 };
  const recent = runs.filter((r) => now.getTime() - Date.parse(r.updated) < NEEDS_YOU_DAYS * 86_400_000);
  const needs = recent.filter((r) => r.state === "needs_you" || (r.status === "PAUSED" && r.requirements?.some((q) => q.exception && !q.answered)));
  const asking = needs.length + dead.length;
  if (asking) {
    const first = needs[0] ? requestOf(needs[0], zone, now, [], undefined, [], lang).line : dead[0]!;
    return { status: "needs_you", line: asking === 1 ? first : w.work_needs_you_count(asking, plural(lang, asking)), needs_you: asking };
  }
  const retrying = runs.find((r) => r.state === "retrying");
  if (retrying) return { status: "retrying", line: requestOf(retrying, zone, now, [], undefined, [], lang).line, needs_you: 0 };
  if (runs.some((r) => r.status === "RUNNING" || r.status === "PENDING")) return { status: "working", line: w.work_working, needs_you: 0 };
  // A run waiting for a connected app's event (the slow-tools design): the taf isn't idle, and the line is the
  // connection's words for the wait. A run that also needs the owner was counted above. Named apart from the
  // home item's `state: "waiting"`, which means a call held for the owner.
  const waiting = runs.find((r) => {
    const open = (r.requirements ?? []).filter((q) => !q.answered);
    return r.status === "PAUSED" && open.length > 0 && open.every((q) => q.kind === "event" && q.wait);
  });
  if (waiting) return { status: "waiting_on_app", line: requestOf(waiting, zone, now, [], undefined, [], lang).line, needs_you: 0 };
  // Made and signed, and nothing starts it but its person's Start.
  if (waits) return { status: "idle", line: w.work_waits_start, needs_you: 0, attention: true };
  if (paused) return { status: "paused", line: w.work_paused, needs_you: 0 };
  // An app it uses is signed out: it can't reach it, so never "Ready" or the next run, which would read as all's well
  // (the owner's findings, 18 Dec). The brief's own words, as Needs you's reconnect row says it.
  if (signedOut !== undefined) return { status: "idle", line: signedOut ? w.brief_connection_question(signedOut) : w.apps_reconnect, needs_you: 0, attention: true };
  // What went wrong last comes before the next run, which would read as all's well: its latest firing's check
  // that couldn't read first (a Run now's too), then its health, then its last run stopped at a cap or failed.
  const newest = fired[0];
  if (newest?.outcome === "failed_check") {
    const when = whenIn(newest.due, zone, now, lang);
    return { status: "idle", line: checkCause(newest.reason) ? w.work_check_stuck(when) : w.work_check_failed(when, checkApp), needs_you: 0, attention: true };
  }
  if (health && health.level !== "healthy") return { status: "idle", line: healthLine(health.reasons[0]!, lang, zone, now, checkApp), needs_you: 0, attention: true };
  const ended = runs.find((r) => r.status === "COMPLETED" || r.status === "ERROR");
  if (ended && !unscheduled && (ended.status === "ERROR" || (ended.stop && ended.stop !== "answered"))) {
    return { status: "idle", line: requestOf(ended, zone, now, [], undefined, [], lang, who).line, needs_you: 0, attention: true };
  }
  if (unscheduled) return { status: "idle", line: doors ? w.work_from_doors : w.work_from_chat, needs_you: 0 };
  if (next) return { status: "idle", line: w.work_next_run(whenIn(next, zone, now, lang)), needs_you: 0 };
  const last = runs.find((r) => r.status === "COMPLETED");
  // The last one cut off at a cap says so, as its request does.
  if (last && last.stop && last.stop !== "answered") return { status: "idle", line: requestOf(last, zone, now, [], undefined, [], lang, who).line, needs_you: 0, attention: true };
  // The last one answered while not every call it made was sent says so, as its request does, never "Last done".
  if (last && (!last.stop || last.stop === "answered") && !allSent(last.tally)) return { status: "idle", line: requestOf(last, zone, now, [], undefined, [], lang).line, needs_you: 0 };
  return { status: "idle", line: last ? w.work_last_done(whenIn(last.updated, zone, now, lang)) : w.work_nothing_yet, needs_you: 0 };
}

/** The taf's page: counts per state, and the recent requests with what was sent. */
export function workOf(runs: Run[], zone: string, now: Date, sent: Sent[], again = new Set<string>(), own = new Map<string, DeliveryView[]>(), lang: Lang = "en",
  credits = new Map<string, RunCredits>(), who?: Who): { counts: Record<RequestView["state"], number>; requests: RequestView[] } {
  const requests = runs.map((r) => {
    const q = requestOf(r, zone, now, sent, again, own.get(r.id) ?? [], lang, who);
    const c = credits.get(r.id);
    return c ? { ...q, credits: c } : q;
  });
  const counts = { done: 0, working: 0, retrying: 0, needs_you: 0, waiting: 0, stopped: 0, failed: 0 };
  for (const q of requests) counts[q.state]++;
  return { counts, requests };
}
