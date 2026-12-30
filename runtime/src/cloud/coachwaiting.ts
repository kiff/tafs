/**
 * Coach's cards that wait on their person (docs/api.md, Coach waiting): a Coach chat paused on a card its
 * person answers (an approval, a sign-in, questions, a confirm), unanswered and not past its time. Home counts each
 * such chat once in `needs_you` and lists it in `coach_waiting`, so Home never says "Nothing needs you." while
 * Coach waits for them. Only the person who started the chat sees it: it opens their own chat.
 *
 * A chat whose yes came in after its person had written, and came to nothing, waits as well until Coach has been told: no
 * card is left there that could say it (handler.ts, lateYeses).
 *
 * A setup's result card isn't one: a taf whose setup stopped partway is Home's `setting_up`, with its own way back.
 *
 * The person can set one aside, or all of them: a "not now" tafs cloud answers, never an approval. Nothing is signed or
 * sent, the chat's run ends, and a connection it asked for a taf that doesn't exist yet is withdrawn (handler.ts).
 */
import type { Run } from "./agents.js";
import { isSettled } from "./agents.js";
import { newestFirst } from "./newest-first.js";
import { stillOpen } from "./still-open.js";
import type { Lang } from "./words/index.js";
import { endSentence, plural, wordsIn } from "./words/index.js";

/** The cards a person answers in Coach's chat that count as waiting on them. */
const WAITS_ON_YOU = new Set(["approval", "sign_in", "questions", "confirm"]);
/** Of those, the ones that ask for an approval, said as such. */
const APPROVES = new Set(["approval", "sign_in"]);

const NONE: ReadonlySet<string> = new Set();

/**
 * How long a Coach chat that waits on its person is counted in Needs you: its first day. After it, it's said in one line
 * with the others, and counted nowhere, until it ends at COACH_WAITING_KEPT_MS: Needs you counts what an answer can still
 * change, and a setup left for a day is one the person has set aside in all but name.
 */
export const COACH_COUNTED_MS = 24 * 3600_000;

/** Coach's waiting chats, split: those counted (their first day) and those older, said by their number alone. */
export function coachCounted(rows: CoachWaiting[], now: Date): { counted: CoachWaiting[]; older: CoachWaiting[] } {
  const fresh = (r: CoachWaiting) => !(now.getTime() - Date.parse(r.since) >= COACH_COUNTED_MS);
  return { counted: rows.filter(fresh), older: rows.filter((r) => !fresh(r)) };
}

/** The one line for Coach's chats older than a day, opening Coach's own list of chats; undefined for none. */
export function coachWaitingOlder(older: CoachWaiting[], lang: Lang = "en"): { count: number; words: { line: string; open: string } } | undefined {
  if (!older.length) return undefined;
  const w = wordsIn(lang);
  return { count: older.length, words: { line: w.coach_waiting_older(older.length, plural(lang, older.length)), open: w.coach_waiting_open } };
}

/** A Coach chat that has waited on its person this long ends on its own (sweepStaleCoach), as if set aside. */
export const COACH_WAITING_KEPT_MS = 48 * 3600_000;

export interface CoachWaiting {
  /** Coach's taf and the chat to open. */
  taf: string;
  session: string;
  run: string;
  /** When the chat paused for it. */
  since: string;
  /** The line names the chat, what it waits for and since when; `set_aside` ends it, as "not now". */
  words: { line: string; open: string; set_aside: string };
}

/**
 * The cards of a run that wait on its person now, with the connection or draft each names, and `whole` on an approval that
 * holds its new taf. `ended` are requests planque has ended (request-ended.ts): a card that asks for one can't be answered
 * any more, so it waits on nobody, though its chat goes on.
 */
export function waitingCards(r: Run, now: Date, ended: ReadonlySet<string> = NONE): Array<{ id: string; type: string; grant?: string; draft?: string; whole?: true }> {
  return (r.requirements ?? []).flatMap((q) => {
    if (q.kind !== "card" || isSettled(q)) return [];
    const card = (q.input ?? {}) as { id?: unknown; type?: unknown; grant?: unknown; draft?: unknown; taf?: unknown };
    if (typeof card.type !== "string" || !WAITS_ON_YOU.has(card.type)) return [];
    if (!stillOpen(q.expires, now)) return [];
    if (typeof card.grant === "string" && ended.has(card.grant)) return [];
    return [{ id: typeof card.id === "string" ? card.id : q.call_id, type: card.type,
      ...(typeof card.grant === "string" && card.grant ? { grant: card.grant } : {}),
      ...(typeof card.draft === "string" && card.draft ? { draft: card.draft } : {}),
      ...(card.type === "approval" && card.taf && typeof card.taf === "object" ? { whole: true as const } : {}) }];
  });
}

/** The longest name a waiting row gives what it waits on, cut at a word with "…". */
const NAMED_MAX = 80;

/**
 * What a run's waiting card is about, in Coach's own words on the card: its title, else its first question, else its
 * text. A row then names what waits now ("Which day should it remind you?"), never only the chat's first message, which
 * may be another job's (a new job asked in a finished chat). Undefined when the card says nothing.
 */
/** A card's line or a chat's title as the name before the colon: one line, its closing marks off in every script the
 * apps ship (no "taf.: Coach", no "¿…: Coach"), and the Spanish opening mark with them. */
function nameOf(said: string): string {
  return shortened(said.trim().replace(/\s+/g, " ").replace(/[\s?!.:;,。．？！、，؟،۔।։…]+$/u, "").replace(/^[¿¡]+/u, ""));
}

export function waitingOn(r: Run, now: Date, ended: ReadonlySet<string> = NONE): string | undefined {
  for (const q of r.requirements ?? []) {
    if (q.kind !== "card" || isSettled(q)) continue;
    const card = (q.input ?? {}) as { type?: unknown; title?: unknown; text?: unknown; questions?: unknown; grant?: unknown };
    if (typeof card.type !== "string" || !WAITS_ON_YOU.has(card.type)) continue;
    if (!stillOpen(q.expires, now)) continue;
    if (typeof card.grant === "string" && ended.has(card.grant)) continue;
    const first = Array.isArray(card.questions) ? (card.questions[0] as { text?: unknown } | undefined)?.text : undefined;
    const said = [card.title, first, card.text].find((x): x is string => typeof x === "string" && x.trim() !== "");
    // The row adds its own ": Coach is waiting…", so the name keeps no end punctuation of its own ("Which day?").
    if (said) return nameOf(said);
  }
  return undefined;
}

function shortened(line: string): string {
  if (line.length <= NAMED_MAX) return line;
  const cut = line.slice(0, NAMED_MAX);
  const at = cut.lastIndexOf(" ");
  return `${(at > NAMED_MAX / 2 ? cut.slice(0, at) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

/** The person's Coach runs that wait on them, one per chat. */
export function waitingRuns(paused: Run[], coach: string, subject: string, now: Date, ended: ReadonlySet<string> = NONE): Run[] {
  const out = new Map<string, Run>();
  for (const r of paused) {
    if (r.agent !== coach || r.status !== "PAUSED") continue;
    if (r.requester?.kind !== "member" || r.requester.id !== subject) continue;
    if (!waitingCards(r, now, ended).length || out.has(r.session)) continue;
    out.set(r.session, r);
  }
  return [...out.values()];
}

/**
 * The chats of `coach` paused on a card `subject` answers, newest first, one per chat. A card past its `expires` no
 * longer waits: kiff/agents ends it. Each row names what waits, in the card's own words (`waitingOn`); a card that says
 * nothing is named by its chat, as Coach's history does (`titles`, by session); with neither, the row says what it
 * waits for alone.
 */
/**
 * Since when a thing has waited, for a waiting line: its time when that's today where the person is (`at`, HH:MM, which
 * the lines' `_at` words say as a time), else its day and month (`day`), in the person's language and zone. A line about
 * something made a minute ago never reads as a date.
 */
export function waitedSince(since: string, now: Date, lang: Lang, zone: string): { at: string } | { day: string } {
  const when = new Date(since);
  const dayOf = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  if (dayOf(when) === dayOf(now)) return { at: new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(when) };
  return { day: new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { timeZone: zone, day: "numeric", month: "short" }).format(when) };
}

/**
 * `late`: chats whose yes came in after a message of their person's and came to nothing, which Coach hasn't been told yet. They
 * wait as a question does, one line a chat, and none where the chat waits already.
 */
export function coachWaitingOf(paused: Run[], coach: string, subject: string, now: Date, lang: Lang = "en", zone = "UTC",
  titles: Map<string, string> = new Map(), late: Array<{ session: string; run: string; name: string; since: string }> = [],
  ended: ReadonlySet<string> = NONE): CoachWaiting[] {
  const w = wordsIn(lang);
  const row = (session: string, run: string, since: string, approves: boolean, on: string | undefined): CoachWaiting => {
    const titled = titles.get(session)?.trim();
    const title = on ?? (titled ? nameOf(titled) || undefined : undefined);
    const when = waitedSince(since, now, lang, zone);
    const named = (t: string) => "at" in when
      ? (approves ? w.coach_waiting_named_approval_at(t, when.at) : w.coach_waiting_named_answer_at(t, when.at))
      : (approves ? w.coach_waiting_named_approval(t, when.day) : w.coach_waiting_named_answer(t, when.day));
    const line = title ? endSentence(named(title)) : (approves ? w.coach_waiting_approval : w.coach_waiting_answer);
    return { taf: coach, session, run, since, words: { line, open: w.coach_waiting_open, set_aside: w.coach_waiting_set_aside } };
  };
  const rows = waitingRuns(paused, coach, subject, now, ended).map((r) =>
    row(r.session, r.id, r.updated || r.created, waitingCards(r, now, ended).some((c) => APPROVES.has(c.type)), waitingOn(r, now, ended)));
  for (const y of late) if (!rows.some((r) => r.session === y.session)) rows.push(row(y.session, y.run, y.since, false, nameOf(y.name) || undefined));
  return rows.sort(newestFirst);
}

/** Home's "Set all aside", naming the count it ends, with the one ask: only for two or more. */
export function coachWaitingClear(rows: CoachWaiting[], lang: Lang = "en"): { words: { button: string; title: string; text: string; yes: string; no: string } } | undefined {
  if (rows.length < 2) return undefined;
  const w = wordsIn(lang);
  return { words: { button: w.coach_waiting_clear, title: w.coach_waiting_clear_title(rows.length), text: w.coach_waiting_clear_text,
    yes: w.coach_waiting_clear, no: w.coach_waiting_clear_no } };
}
