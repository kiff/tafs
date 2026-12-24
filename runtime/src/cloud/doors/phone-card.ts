/**
 * A proposed phone line as a card in Coach's chat and a line in Needs you (b-tc-coach-approvals: every approval a Coach
 * change needs comes in Coach's chat as the next card, and Needs you lists it). The line's approvals are the taf's doors
 * step (phone-connect.ts): the notice, Connect's two tools, the phone Card and "Get this number". The card opens that step
 * by the route tafs cloud names, so no app writes its own rule for where it goes.
 *
 * - The card is tafs cloud's, never written by Coach: made from taf_phone_line's own answer, with the last four digits only.
 * - While the line waits it carries `route`; once claimed, or once its offer lapsed, it's answered with its outcome's words
 *   and no route. An app that doesn't know the type skips it.
 */
import { newestFirst } from "../newest-first.js";
import { wordsIn, type Lang } from "../words/index.js";

/** The taf's doors step, where the phone line is set up (app/routes.json). */
export const PHONE_LINE_ROUTE = (taf: string) => `taf/${taf}/setup/starts-when`;

export interface PhoneLineCard {
  type: "phone_line";
  id: string;
  taf: { id: string; name: string };
  last4: string;
  credits: number;
  expires: string;
}

export type PhoneLineState = "waiting" | "claimed" | "lapsed";

/** The card for taf_phone_line's answer, or nothing for an answer that isn't a proposal. */
export function phoneLineCardOf(text: unknown): PhoneLineCard | undefined {
  let a: { taf?: unknown; taf_id?: unknown; line?: { last4?: unknown; credits_a_month?: unknown }; until?: unknown };
  try { a = JSON.parse(String(text)); } catch { return undefined; }
  const id = typeof a.taf_id === "string" ? a.taf_id : "";
  const last4 = typeof a.line?.last4 === "string" && /^\d{4}$/.test(a.line.last4) ? a.line.last4 : "";
  const credits = typeof a.line?.credits_a_month === "number" ? a.line.credits_a_month : NaN;
  const expires = typeof a.until === "string" && !Number.isNaN(Date.parse(a.until)) ? a.until : "";
  if (!id || !last4 || !Number.isFinite(credits) || !expires) return undefined;
  return { type: "phone_line", id: `phone-line-${id}`, taf: { id, name: typeof a.taf === "string" ? a.taf : "" }, last4, credits, expires };
}

/**
 * Whether the line ending in `last4` was claimed: a phone door of the taf whose own number ends in those digits. A phone
 * door for another number (a later proposal claimed after this one lapsed) leaves this one unclaimed, so a card never
 * names digits the taf didn't get.
 */
export function phoneLineClaimed(doors: ReadonlyArray<{ kind: string; address?: string }>, last4: string): boolean {
  return /^\d{4}$/.test(last4) && doors.some((d) => d.kind === "phone" && (d.address ?? "").replace(/\D/g, "").endsWith(last4));
}

/**
 * The card as the apps draw it, in the person's language: the route while it waits, its outcome once it doesn't. Its line
 * says the account's flow: with one approval (`one`, phoneOneApprovalOn), approving claims the number; otherwise the claim
 * asks again.
 */
export function phoneLineShown(card: PhoneLineCard, state: PhoneLineState, lang: Lang, one = false) {
  const w = wordsIn(lang);
  const words = { title: w.pl_title(card.taf.name), line: one ? w.pl_one_intro(card.credits, card.taf.name) : w.pl_intro(card.credits), open: w.pl_open };
  if (state === "waiting") return { ...card, route: PHONE_LINE_ROUTE(card.taf.id), words, answer: undefined };
  const said = state === "claimed" ? w.pl_claimed(card.taf.name, card.last4) : w.pl_lapsed;
  return { ...card, route: undefined, words, answer: { state: "answered" as const, words: said } };
}

/** Needs you's phone lines: each proposal that waits (not claimed, its offer not lapsed), the latest
 * offer first: each says until when it holds, and none since when. */
export function phoneLinesWaiting(lines: Array<{ taf: { id: string; name: string }; last4: string; until: string; claimed: boolean }>, now: Date, lang: Lang) {
  const w = wordsIn(lang);
  return lines
    .filter((l) => !l.claimed && Date.parse(l.until) > now.getTime())
    .sort((a, b) => newestFirst({ since: a.until }, { since: b.until }))
    .map((l) => ({ taf: l.taf, last4: l.last4, expires: l.until, route: PHONE_LINE_ROUTE(l.taf.id),
      words: { title: w.pl_title(l.taf.name), line: w.pl_waiting(l.last4), open: w.pl_open } }));
}
