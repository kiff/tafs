/**
 * A taf's question that waits on its person (kiff/agents' `ask_owner` card, docs/chat.md "A taf's question"): the run
 * paused on it, unanswered and not past its day. Needs you lists each in `replies_waiting` and counts it once, so Home
 * never says "Nothing needs you." while a taf waits for an answer. The row opens the question's own chat: a message
 * typed there goes to the question, and the run goes on where it stopped (kiff/agents' wroteInstead).
 *
 * Only the person the run acts for sees it (its requester): the only one whose reply kiff/agents takes. A run with no
 * person behind it (a schedule's, a door's) isn't listed: no one can answer it, and it stops after its day.
 *
 * Decided by the run's own pause state and the card's type alone, never by what the question says: the same for every
 * taf, page and language.
 */
import type { Run } from "./agents.js";
import { isSettled } from "./agents.js";
import type { Lang } from "./words/index.js";
import { endSentence, wordsIn } from "./words/index.js";
import { waitedSince } from "./coachwaiting.js";
import { newestFirst } from "./newest-first.js";
import { stillOpen } from "./still-open.js";

/** The card type of a taf's own question for its person. */
export const ASK_OWNER = "ask_owner";

/** The longest a row quotes the question, cut at a word with "…". */
const QUOTED_MAX = 120;

export interface ReplyWaiting {
  /** The taf, the run that waits, and the chat to open, where a reply goes to the question. */
  taf: { id: string; name: string };
  run: string;
  session: string;
  /** The question card's id, for the chat to show it. */
  card: string;
  /** The question in the taf's own words, and its choices' labels, if it offers any. */
  question: string;
  choices: string[];
  /** When the run paused for it, and when it stops waiting. */
  since: string;
  until: string;
  words: { line: string; open: string };
}

/** The question a paused run waits on its person with, if any: its open `ask_owner` card, unanswered and not past its time. */
export function openQuestion(r: Run, now: Date): { id: string; text: string; choices: string[]; until: string } | undefined {
  if (r.status !== "PAUSED") return undefined;
  for (const q of r.requirements ?? []) {
    if (q.kind !== "card" || isSettled(q)) continue;
    const card = (q.input ?? {}) as { id?: unknown; type?: unknown; text?: unknown; options?: unknown };
    if (card.type !== ASK_OWNER) continue;
    if (!stillOpen(q.expires, now)) continue;
    const text = typeof card.text === "string" ? card.text.trim().replace(/\s+/g, " ") : "";
    const choices = Array.isArray(card.options)
      ? card.options.flatMap((o) => {
        const label = (o as { label?: unknown } | null)?.label;
        return typeof label === "string" && label.trim() ? [label.trim()] : [];
      })
      : [];
    return { id: typeof card.id === "string" && card.id ? card.id : q.call_id, text, choices, until: q.expires };
  }
  return undefined;
}

/**
 * The questions `subject`'s own runs of these tafs wait on them with, newest first, one per run. `runs` are each taf's
 * recent runs, in the order of `tafs`.
 */
export function repliesWaitingOf(tafs: ReadonlyArray<{ id: string; name: string }>, runs: ReadonlyArray<Run[] | undefined>, subject: string,
  now: Date, lang: Lang = "en", zone = "UTC"): ReplyWaiting[] {
  const w = wordsIn(lang);
  const out: ReplyWaiting[] = [];
  tafs.forEach((t, i) => {
    for (const r of runs[i] ?? []) {
      if (r.requester?.kind !== "member" || r.requester.id !== subject) continue;
      const q = openQuestion(r, now);
      if (!q) continue;
      const since = r.updated || r.created;
      const when = waitedSince(since, now, lang, zone);
      const quoted = shortened(q.text.replace(/[\s?!.:;,]+$/, "")) || t.name;
      out.push({ taf: { id: t.id, name: t.name }, run: r.id, session: r.session, card: q.id, question: q.text, choices: q.choices,
        since, until: q.until, words: { line: endSentence("at" in when ? w.reply_waiting_at(quoted, t.name, when.at) : w.reply_waiting(quoted, t.name, when.day)), open: w.your_turn_open } });
    }
  });
  return out.sort(newestFirst);
}

function shortened(line: string): string {
  if (line.length <= QUOTED_MAX) return line;
  const cut = line.slice(0, QUOTED_MAX);
  const at = cut.lastIndexOf(" ");
  return `${(at > QUOTED_MAX / 2 ? cut.slice(0, at) : cut).replace(/[\s,;:.]+$/, "")}…`;
}
