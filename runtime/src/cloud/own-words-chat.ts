/**
 * What a person wrote to Coach themselves in the chat a taf is handed over in, for the taf's own instructions
 * (own-words.ts): the messages they typed or said, and each answer they picked, with its question.
 *
 * Never Coach's words, a file, or a yes to rules, an approval or a sign-in. A secret typed in a message is masked, as one
 * in a page's text is, so it isn't kept with the taf.
 */
import type { SessionEvent } from "./agents.js";
import { parseDoorMessage } from "./doors/doors.js";
import { CONTINUE_SAID } from "./drive.js";
import { ownerWords } from "./improve.js";
import type { OwnWord } from "./own-words.js";
import { maskSecrets } from "./page-secrets.js";
import { showsWords } from "./plain.js";

/**
 * A person's answer to a component, as an app writes it in a message (contract 1 on
 * kiff/agents#91): "[<type> <id>] <answer>", such as "[approval connect-stripe] declined".
 */
export const COMPONENT_ANSWER = /^\[(?:steps|notice|confirm|questions|approval|sign_in|result) ([^\]\s]+)\]/;

type Choice = { value?: unknown; label?: unknown };
type Card = { type?: unknown; id?: unknown; text?: unknown; agrees?: unknown; options?: Choice[]; questions?: Array<{ id?: unknown; text?: unknown; options?: Choice[] }> };

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const labelOf = (options: Choice[] | undefined, v: unknown) => String((Array.isArray(options) ? options : []).find((o) => o?.value === v)?.label ?? v);

/** A questions card's answers, `{"<question>": {value} | {values} | {own}}`, each with its question, in the card's order. */
function picked(card: Card | undefined, answer: unknown): OwnWord[] {
  let given = answer;
  if (typeof given === "string") try { given = JSON.parse(given); } catch { return []; }
  if (!given || typeof given !== "object" || Array.isArray(given)) return [];
  return (Array.isArray(card?.questions) ? card.questions : []).flatMap((q) => {
    const a = (given as Record<string, { value?: unknown; values?: unknown; own?: unknown } | undefined>)[String(q.id)];
    const answered = typeof a?.value === "string" ? labelOf(q.options, a.value)
      : Array.isArray(a?.values) ? a.values.map((v) => labelOf(q.options, v)).join(", ")
      : str(a?.own);
    return str(q.text) && answered ? [{ asked: str(q.text), answered }] : [];
  });
}

/**
 * Their words for the taf handed over at the end of these events, oldest first: from the last taf or version made in the
 * same chat, or its beginning.
 */
export function wordsFromChat(events: readonly SessionEvent[]): OwnWord[] {
  type Answered = { id?: unknown; type?: unknown; answer?: unknown; words?: unknown; wrote?: unknown; unanswered?: unknown; answered_by?: unknown };
  const made = (e: SessionEvent) => {
    const b = (e.body ?? {}) as Answered, a = b.answer as { taf_id?: unknown; version?: unknown } | undefined;
    return e.kind === "answered" && b.type === "result" && !!a && typeof a === "object" && (a.taf_id !== undefined || a.version !== undefined);
  };
  const from = events.reduce((last, e, i) => (made(e) ? i + 1 : last), 0);
  const cards = new Map<string, Card>();
  const out: OwnWord[] = [];
  /** What one send is written as twice, a message and a card's `wrote`, by its time and words. */
  const once = new Set<string>();
  const say = (e: SessionEvent, text: unknown) => {
    const said = typeof text === "string" ? ownerWords(text.trim()) : "";
    if (!said || !showsWords(said) || said === CONTINUE_SAID || parseDoorMessage(said)) return;
    const card = COMPONENT_ANSWER.exec(said)?.[1];
    // A card's answer written as a message: a questions card's are picks, any other's isn't their words.
    if (card !== undefined) return said.startsWith("[questions ") ? pick(card, picked(cards.get(card), said.replace(COMPONENT_ANSWER, "").trim())) : undefined;
    const key = JSON.stringify([e.time, said]);
    if (!once.has(key)) out.push({ said: maskSecrets(said) });
    once.add(key);
  };
  const pick = (card: string, picks: OwnWord[]) => {
    for (const p of picks) {
      if (!("asked" in p)) continue;
      const key = JSON.stringify([card, p.asked, p.answered]);
      if (!once.has(key)) out.push({ asked: p.asked, answered: maskSecrets(p.answered) });
      once.add(key);
    }
  };
  events.forEach((e, i) => {
    if (e.kind === "component") { const c = e.body as Card; if (typeof c?.id === "string") cards.set(c.id, c); return; }
    if (i < from) return;
    if (e.kind === "owner_message") return say(e, (e.body as { text?: unknown } | undefined)?.text);
    if (e.kind === "spoken_turn") { const b = e.body as { by?: unknown; text?: unknown } | undefined; return b?.by === "person" ? say(e, b.text) : undefined; }
    if (e.kind !== "answered") return;
    const b = (e.body ?? {}) as Answered;
    if (b.unanswered === true || b.answered_by || typeof b.id !== "string") return;
    if (typeof b.wrote === "string" && showsWords(b.wrote)) return say(e, b.wrote);
    const card = cards.get(b.id);
    if (b.type === "questions") return pick(b.id, picked(card, b.answer));
    // A yes to the rules of a Card (`agrees`) belongs with the Card, not here.
    if (b.type === "confirm" && str(card?.text) && !card?.agrees && typeof b.answer === "string" && b.answer) {
      pick(b.id, [{ asked: str(card?.text), answered: labelOf(card?.options, b.answer) }]);
    }
  });
  return out;
}
