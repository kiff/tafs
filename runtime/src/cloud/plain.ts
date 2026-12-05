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
 * The line a door's taf ends an answer with when it leaves part of it for a person (doors.ts FOR_OWNER), in any case or
 * spacing. It's tafs's own mark, so the person never sees it: not in the reply, and not in the taf's chat.
 */
export const FOR_OWNER_ANY = /tafs[\s_-]*for[\s_-]*owner/gi;

/**
 * A run's answer as the apps show it, without the owner's mark: plain text, at most `max` characters (code points, so a cut never splits one),
 * with `answer_cut` when it was longer. Nothing when the run wrote nothing.
 */
export function answerOf(output: string | undefined, max: number): { answer?: string; answer_cut?: true } {
  const answer = [...plain((output ?? "").replace(FOR_OWNER_ANY, ""))];
  if (!answer.length) return {};
  return answer.length > max ? { answer: answer.slice(0, max).join(""), answer_cut: true } : { answer: answer.join("") };
}
