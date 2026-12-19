import { HIDDEN } from "./brand.js";
/**
 * Text that may be a stranger's words (an email's sender, a model's answer to one), as plain text for every app to
 * draw and every voice to read: no control, format or direction character, so nothing reorders what is shown or hides
 * a part of it. kiff/agents' result tool cleans the same way (tool/result, Plain); a change here is made there too.
 */

/** The format characters words need, kept: the zero-width non-joiner and joiner (Persian, the Indic scripts, emoji sequences). */
const KEPT = new Set(["\n", "\t", "\u200c", "\u200d"]);

/** s as plain text: line breaks, tabs and the joiners kept, every other control, format or direction character and U+FFFD taken out, trimmed. */
export function plain(s: string): string {
  return s.replace(/[\p{Cc}\p{Cf}\ufffd]/gu, (c) => (KEPT.has(c) ? c : "")).trim();
}

/** s as plain text on one line. */
export function line(s: string): string {
  return plain(s).split(/\s+/u).filter(Boolean).join(" ");
}

/**
 * The characters a reader can't see: a soft hyphen, zero-width characters, bidi controls, the deprecated shaping controls
 * U+206A to U+206F, and the tag characters U+E0000 to U+E007F, which draw nothing and can carry words no person sees (as
 * brand.ts HIDDEN reads an address). A mark is matched as it reads, without them, so one placed inside the word still counts.
 */
export const INVISIBLE = /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\u{e0000}-\u{e007f}]/gu;

/**
 * INVISIBLE's characters that neither break words nor turn text around: the soft hyphen, U+061C, U+180E, U+2060 to U+2064,
 * the deprecated shaping controls, U+FEFF and the tag block. A line cleaned its own way for its own use (a space for a
 * zero-width space or a direction mark, say) takes these out too, with nothing in their place.
 */
export const UNSEEN = /[\u00ad\u061c\u180e\u2060-\u2064\u206a-\u206f\ufeff\u{e0000}-\u{e007f}]/gu;

/** What a stranger's file name or subject loses on any door before a knock, case or prompt takes it: INVISIBLE's characters. */
export const HIDDEN_IN_NAMES = INVISIBLE;

/** What may stand between a mark's words: up to three characters that aren't letters, digits or a line end (`_`, `\_`, a dash, a dot). */
const MARK_GAP = "[^a-z0-9\\n]{0,3}";

/**
 * The line a door's taf ends an answer with when it leaves part of it for a person (doors.ts FOR_OWNER), in any case or
 * spacing. It's tafs's own mark, so the person never sees it: not in the reply, and not in the taf's chat.
 */
export const FOR_OWNER_ANY = new RegExp(`tafs${MARK_GAP}for${MARK_GAP}owner`, "gi");

/**
 * The line a door's taf ends an answer with to propose what becomes of the message (doors.ts PROPOSAL), in any case or
 * spacing, wherever it is and however often: the whole line is tafs's own, so the person never sees it, not in the reply
 * and not in the taf's chat.
 */
export const PROPOSAL_LINE_ANY = new RegExp(`^[^\\n]*tafs${MARK_GAP}proposal[^\\n]*(?:\\n|$)`, "gim");
const PROPOSAL_IN_LINE = new RegExp(`tafs${MARK_GAP}proposal`, "i");
const FOR_OWNER_IN = new RegExp(FOR_OWNER_ANY.source, "i");

/** The answer's proposal lines, each as it reads (without INVISIBLE), in order. */
export function proposalLines(s: string): string[] {
  return s.split("\n").map((l) => l.replace(INVISIBLE, "")).filter((l) => PROPOSAL_IN_LINE.test(l));
}

/** Whether the answer carries the owner's mark (FOR_OWNER), as it reads. */
export function hasForOwner(s: string): boolean {
  return FOR_OWNER_IN.test(s.replace(INVISIBLE, ""));
}

/**
 * A door run's answer without tafs's own marks: every proposal line, and the owner's mark, each matched as it reads. Only
 * a line with a mark changes; every other line goes exactly as written, invisible characters (an emoji's joiner) and all.
 */
export function withoutMarks(s: string): string {
  const out: string[] = [];
  for (const l of s.split("\n")) {
    const reads = l.replace(INVISIBLE, "");
    if (PROPOSAL_IN_LINE.test(reads)) continue;
    out.push(FOR_OWNER_IN.test(reads) ? reads.replace(FOR_OWNER_ANY, "") : l);
  }
  return out.join("\n");
}

/**
 * A run's answer as the apps show it, without tafs's own marks (withoutMarks): plain text, at most `max` characters (code points, so a cut never splits one),
 * with `answer_cut` when it was longer. Nothing when the run wrote nothing.
 */
export function answerOf(output: string | undefined, max: number): { answer?: string; answer_cut?: true } {
  const answer = [...plain(withoutMarks(output ?? ""))];
  if (!answer.length) return {};
  return answer.length > max ? { answer: answer.slice(0, max).join(""), answer_cut: true } : { answer: answer.join("") };
}

/** brand.ts HIDDEN, every match. */
const HIDDEN_ALL = new RegExp(HIDDEN.source, "gu");

/**
 * Whether words show anything: what's left once every hidden character is gone (brand.ts HIDDEN, and INVISIBLE for the joiners
 * words keep elsewhere) and the spaces around. trim() alone keeps a zero-width space and the rest. It covers the apps' hidden
 * set (table B) and a few more that draw no word either (direction marks, U+061C); a few it counts as hidden draw a mark of
 * their own (U+0600-0605, U+06DD, U+08E2), which only ever refuses more. Every "has words" gate of tafs cloud's reads this.
 */
export function showsWords(s: string): boolean {
  return s.replace(HIDDEN_ALL, "").replace(INVISIBLE, "").trim() !== "";
}
