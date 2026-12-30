/**
 * The Start card (design: a new taf waits for its person's Start): kiff/agents' confirm with `starts`, a taf's id. Coach
 * shows it and its person taps it. tafs cloud writes its words, so it names the taf and its version as they are, never as
 * Coach says them, and binds its Start to what it named: the taf, its version, its Cards at their revisions and when it
 * works. A tap on an older card, or on another taf's, starts nothing.
 */
import { createHash } from "node:crypto";

import type { CardRevision, Schedule } from "./agents.js";
import { type Lang, wordsIn } from "./words/index.js";

/** What keeps a taf from starting, as things stand: what the tap is refused with, and what its card says before it. */
export interface StartNeed {
  status: number;
  code: string;
  words: string;
  /** Nothing they do here starts it: their card has no Start. */
  elsewhere?: true;
}

/** A device that can only view: its Start is on the phone. */
export const VIEW_ONLY = "view_only";

/** What a Start card starts, as it is now: its version and digest are absent when they couldn't be read. */
export interface Starting {
  name: string;
  version?: number;
  digest?: string;
  needs?: StartNeed;
  /** When it works, and that its first time is at the tap: absent once it's started, and when it works from its chat. */
  first?: string;
  /** Its person tapped an older card of it, which started nothing: what this one says about it. */
  changed?: string;
}

/** A Start card's two answers, as kiff/agents takes them. */
export const START = "start";
export const LATER = "later";

/** The taf a component starts: a confirm's `starts`. Undefined on any other component. */
export function startsOf(component: unknown): string | undefined {
  const c = component as { type?: unknown; starts?: unknown } | null | undefined;
  return c && typeof c === "object" && c.type === "confirm" && typeof c.starts === "string" && c.starts ? c.starts : undefined;
}

/** A Start card of tafs cloud's own, by the taf it starts: one Coach made in the chat and showed none for. */
const OWN = "start.";
export const ownStartID = (taf: string): string => `${OWN}${taf}`;
export const ownStartOf = (id: string): string | undefined => (id.startsWith(OWN) && id.length > OWN.length ? id.slice(OWN.length) : undefined);

/** A taf Coach made in a chat, and where its Start stands there: `offered` by a card of Coach's that's open or answered. */
export interface MadeTaf { taf: string; session: string; run: string; time: string; seq: number; offered?: true }

/** A chat's event, as much as a Start is read from. */
interface ChatEvent { kind: string; run: string; seq: number; time: string; body?: unknown }

/** Whether one event came after another: by the instant, since the same one can be written with more or fewer decimals. */
export const cameAfter = (a: { time: string; seq: number }, b: { time: string; seq: number }): boolean =>
  Date.parse(a.time) > Date.parse(b.time) || (Date.parse(a.time) === Date.parse(b.time) && a.seq > b.seq);

/**
 * The tafs made in these chats (a result, or an approval that held its taf whole, answered with its taf), each where it was made, or where Coach's last Start card
 * for it closed with no answer: the person wrote instead, or it stopped waiting. Whether a new taf has its Start is read
 * from here and never left to Coach.
 */
export function madeIn(chats: ReadonlyArray<{ session: { id: string }; events: ReadonlyArray<ChatEvent> } | undefined>): MadeTaf[] {
  const later = (a: ChatEvent, b: ChatEvent | undefined): boolean => !b || cameAfter(a, b);
  const made = new Map<string, { at: ChatEvent; session: string }>();
  const shown = new Map<string, { at: ChatEvent; session: string }>();
  const answers: ChatEvent[] = [];
  for (const c of chats) {
    for (const e of c?.events ?? []) {
      const body = (e.body ?? {}) as { type?: unknown; answer?: { taf_id?: unknown } | null };
      if (e.kind === "component") {
        const taf = startsOf(body);
        if (taf && later(e, shown.get(taf)?.at)) shown.set(taf, { at: e, session: c!.session.id });
      }
      if (e.kind !== "answered") continue;
      answers.push(e);
      // A result hands a taf over, and an approval that holds its taf whole makes it from the yes (madeAnswer): either names it.
      const taf = body.type === "result" || body.type === "approval" ? body.answer?.taf_id : undefined;
      if (typeof taf === "string" && taf && later(e, made.get(taf)?.at)) made.set(taf, { at: e, session: c!.session.id });
    }
  }
  return [...made].map(([taf, m]) => {
    const card = shown.get(taf);
    const place = (x: { at: ChatEvent; session: string }): MadeTaf => ({ taf, session: x.session, run: x.at.run, time: x.at.time, seq: x.at.seq });
    if (!card) return place(m);
    const id = (card.at.body as { id?: unknown }).id;
    const answer = answers.filter((e) => e.run === card.at.run && e.seq > card.at.seq && (e.body as { id?: unknown }).id === id).at(-1);
    const { wrote, unanswered } = (answer?.body ?? {}) as { wrote?: unknown; unanswered?: unknown };
    if (!answer || !(unanswered === true || (typeof wrote === "string" && wrote))) return { ...place(card), offered: true };
    return place({ at: answer, session: card.session });
  });
}

/** What a Start stands on: the taf, its version, its Cards at their revisions, in any order, and when it works. */
export function startDigest(taf: string, version: number, cards: ReadonlyArray<CardRevision>, times: ReadonlyArray<Schedule>): string {
  const held = cards.map((c) => [c.id, c.revision] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return createHash("sha256").update(JSON.stringify([taf, version, held, times.map((s) => [s.kind ?? "cron", s.cron, s.at ?? "", s.time_zone || "UTC", s.skip ?? []])])).digest("hex");
}

/**
 * The card as its person sees it: the taf's name and version, when it works, what its Start still needs, and Start and Not
 * now, in their language. It's all in `text`, which every app draws: a confirm has no title, and some apps draw none. Its Start carries
 * the digest of what it names. With none (it couldn't be read just now, or the card is answered already) it carries none,
 * and a tap on it starts nothing. Whoever can't start it here has no Start, and neither has a taf that isn't there any more.
 */
export function startCard(component: unknown, lang: Lang, s: Starting | undefined): unknown {
  const { starts: _starts, title: _title, options: _options, agrees: _agrees, ...rest } = component as Record<string, unknown>;
  const w = wordsIn(lang);
  const later = { value: LATER, label: w.start_later };
  if (!s) return { ...rest, options: [later] };
  return {
    ...rest, text: [w.start_title(s.name), w.start_line(s.version), s.first, s.changed, s.needs?.words].filter(Boolean).join(" "),
    options: [...(s.needs?.elsewhere ? [] : [{ value: s.digest ? `${START}:${s.digest}` : START, label: w.start_yes }]), later],
  };
}

/** The Start a person tapped, with the digest its card carried; undefined for any other answer. */
export function tappedStart(answer: unknown): { digest?: string } | undefined {
  if (answer === START) return {};
  if (typeof answer !== "string" || !answer.startsWith(`${START}:`)) return undefined;
  return { digest: answer.slice(START.length + 1) };
}
