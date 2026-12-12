/**
 * The voice's own words heard back through the person's microphone (a device whose echo cancelling is off, or a
 * loudspeaker turned up) are not the person's. The engine keeps what the voice said for ECHO_KEEP_MS, and in a turn
 * heard while the voice could be heard (ECHO_AFTER_MS), each sentence that closely matches one of those answers is dropped: never sent to the taf, never shown as the person's
 * words. The rest of the turn is kept (the owner's iPad call, 12 Dec: "I have a question. What would you like done with
 * it? I want to know what this is about.", whose middle sentence was the voice's own).
 *
 * "Closely" is measured on words, in order: a heard sentence of at least ECHO_MIN_WORDS words, ECHO_SHARE of which
 * appear in the same order in one answer the voice gave. A person repeating a word or two of it ("tomorrow?", "send
 * it") is kept, and so is a sentence that only shares some words with it. Scripts written without spaces (Chinese,
 * Japanese, Thai, Lao, Khmer) are compared a character at a time, two characters counting as one word toward
 * ECHO_MIN_WORDS. A language written without sentence marks (Thai) has its echo dropped only as a turn of its own.
 */

/** How long what the voice said is kept for the check, from when its last word was heard. */
export const ECHO_KEEP_MS = 20_000;
/**
 * Echo is heard while the voice plays: only a turn that overlapped the voice being heard, or began within this much of
 * its last word, is checked. An echo of three words or more begins while those words play, before the last one; this
 * only covers the app playing a little behind the relay. The same words said after it are the person's own, a quick
 * confirmation that repeats the voice's question included ("Yes, send the refund of 140 euros to Ana now.").
 */
export const ECHO_AFTER_MS = 500;
/** The words compared at most, of a heard sentence and of an answer, so one long transcript never stalls a turn. */
export const ECHO_MAX_WORDS = 120;
/** A heard sentence shorter than this is never taken for an echo: a person repeats a word on purpose. */
export const ECHO_MIN_WORDS = 3;
/** The share of a heard sentence's words that must appear, in order, in one answer the voice gave. */
export const ECHO_SHARE = 0.8;

const UNSPACED = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}";
const WORD = new RegExp(`[${UNSPACED}]\\p{M}*|[\\p{L}\\p{M}\\p{N}]+`, "gu");
const ONE_CHARACTER = new RegExp(`^[${UNSPACED}]`, "u");

/** A text's words, compared without case, accents' composition or punctuation. */
export function echoWords(text: string): string[] {
  return (text.normalize("NFKC").toLowerCase().match(WORD) ?? []).slice(0, ECHO_MAX_WORDS).map((w) => w.normalize("NFD").replace(/\p{M}+/gu, ""));
}

/** The longest run of a's words found in b in the same order (not necessarily side by side). */
function inOrder(a: string[], b: string[]): number {
  let prev = new Array<number>(b.length + 1).fill(0);
  for (const x of a) {
    const row = new Array<number>(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) row[j] = x === b[j - 1] ? prev[j - 1]! + 1 : Math.max(prev[j]!, row[j - 1]!);
    prev = row;
  }
  return prev[b.length]!;
}

/** How many words, two characters counting as one in scripts written without spaces. */
export function wordCount(words: readonly string[]): number {
  return words.reduce((n, w) => n + (ONE_CHARACTER.test(w) ? 0.5 : 1), 0);
}

/** Whether a heard sentence is the voice's own words from `said` (each answer already split by echoWords). */
export function isEcho(heard: string, said: readonly string[][]): boolean {
  const h = echoWords(heard);
  if (wordCount(h) < ECHO_MIN_WORDS) return false;
  return said.some((s) => inOrder(h, s) >= Math.ceil(h.length * ECHO_SHARE));
}

/**
 * Where a sentence ends, in every script the voice speaks: . ! ? ; and the Greek question mark, the Chinese and Japanese
 * full stops, Arabic and Urdu marks, the Devanagari and Bengali danda, Armenian, Amharic and Khmer full stops.
 */
const END = ".!?;\u037e\u3002\uff01\uff1f\uff0e\u061f\u06d4\u0964\u0965\u0589\u1362\u1367\u17d4";
const SENTENCE = new RegExp(`[^${END}]+[${END}]*`, "gu");

/** A heard turn without its echoed sentences, and how many were dropped. */
export function withoutEcho(heard: string, said: readonly string[][]): { text: string; dropped: number } {
  if (!said.length) return { text: heard, dropped: 0 };
  // Each sentence as heard, with the space before it, so what's kept reads exactly as the person said it.
  const sentences = heard.match(SENTENCE) ?? [];
  const kept = sentences.filter((x) => !isEcho(x, said));
  const dropped = sentences.length - kept.length;
  return { text: dropped ? kept.join("").trim() : heard, dropped };
}
