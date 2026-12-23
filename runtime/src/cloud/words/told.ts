import { eld } from "eld/medium";
import { franc } from "franc";

/**
 * Which language a person's words are in, told only when two libraries read it the same (23 Dec, a design
 * measured on 101,854 of our own sentences): eld and franc, each sure of itself, agreeing on every paragraph long enough to
 * read. Either alone named a wrong language for 2.6% to 15% of sentences; agreeing, 0.24% from 40 letters, and 0.07% from 90.
 * What a message means is never read, and no list of ours decides: this says which language, or nothing.
 */

/** A paragraph this long, in letters, can be named firmly (0.14% wrong on our own catalogs, 23 Dec). */
export const TOLD_MIN_LETTERS = 40;
/**
 * A paragraph this long, and under TOLD_MIN_LETTERS, is read too, but only ever said with the person's way out ("reads
 * as"): on our own catalogs, 0.34% wrong from 30 letters and 0.57% from 20, against 1.28% under 20. A count's sixth row
 * ("Remind me every Friday to send the timesheets.", 38 letters) went unread under the first floor, and was answered in
 * the app's German.
 */
export const TOLD_SOFT_MIN_LETTERS = 20;

/** franc's ISO 639-3 codes, as eld's ISO 639-1 ones, for the languages tafs speaks. */
const FROM_ISO3: Record<string, string> = {
  eng: "en", deu: "de", fra: "fr", spa: "es", ita: "it", por: "pt", nld: "nl", pol: "pl", kor: "ko", jpn: "ja",
  est: "et", ekk: "et", lit: "lt", lav: "lv", lvs: "lv", ces: "cs", slk: "sk", slv: "sl", hun: "hu", ron: "ro", bul: "bg",
  tur: "tr", vie: "vi", tha: "th", cmn: "zh", arb: "ar", ara: "ar", ell: "el", als: "sq", sqi: "sq", kat: "ka", hye: "hy",
  azj: "az", aze: "az", ben: "bn", heb: "he", cat: "ca", mkd: "mk", khk: "mn", mon: "mn", npi: "ne", nep: "ne", khm: "km",
  lao: "lo", tuk: "tk", hin: "hi", urd: "ur",
};

/** Close pairs the two can't be trusted to tell apart, never named (Croatian, Serbian, Bosnian; Indonesian, Malay). */
const NEVER_TOLD = new Set(["hr", "sr", "bs", "id", "ms"]);

/** Each language this tells, by its name in English, as the lines to Coach and the tafs are written. */
export const TOLD_NAMES: Readonly<Record<string, string>> = {
  en: "English", de: "German", fr: "French", es: "Spanish", it: "Italian", pt: "Portuguese", nl: "Dutch", pl: "Polish",
  ko: "Korean", ja: "Japanese", et: "Estonian", lt: "Lithuanian", lv: "Latvian", cs: "Czech", sk: "Slovak", sl: "Slovenian",
  hu: "Hungarian", ro: "Romanian", bg: "Bulgarian", tr: "Turkish", vi: "Vietnamese", th: "Thai", zh: "Chinese", ar: "Arabic",
  el: "Greek", sq: "Albanian", ka: "Georgian", hy: "Armenian", az: "Azerbaijani", bn: "Bengali", he: "Hebrew", ca: "Catalan",
  mk: "Macedonian", mn: "Mongolian", ne: "Nepali", km: "Khmer", lo: "Lao", tk: "Turkmen", hi: "Hindi", ur: "Urdu",
};

/** A tafs language as these codes name it: its first part ("pt-BR" → "pt", "zh-Hant" → "zh", "sr-Latn" → "sr"). */
export const toldCodeOf = (lang: string): string => lang.split("-")[0]!;

const letters = (s: string): number => (s.match(/\p{L}/gu) ?? []).length;

/** One paragraph's language, when both say the same and it's one this tells; else none. */
function paragraphTold(p: string): string | undefined {
  const byEld = eld.detect(p);
  if (!byEld.isReliable()) return undefined;
  const byFranc = FROM_ISO3[franc(p)];
  return byFranc && byFranc === byEld.language && TOLD_NAMES[byFranc] && !NEVER_TOLD.has(byFranc) ? byFranc : undefined;
}

/**
 * What the person's words say of their language: told (`whole` when every paragraph was read, none left out for being
 * short), untold (long enough, and the two or the paragraphs disagree), or short.
 */
export type Told = { told: string; whole: boolean } | { untold: true } | { short: true };

/**
 * The language of the person's own words: told when every paragraph of TOLD_MIN_LETTERS or more is read as one language by
 * both; untold when one of those isn't, or two differ (an English ask over a French mail); short when none is that long
 * ("yes", "7h30", "Do it now.").
 */
export function toldLanguage(words: string): Told {
  const paragraphs = words.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => letters(p) > 0);
  const long = paragraphs.filter((p) => letters(p) >= TOLD_MIN_LETTERS);
  const read = paragraphs.filter((p) => letters(p) >= TOLD_SOFT_MIN_LETTERS);
  const longTold = long.map(paragraphTold);
  // A long paragraph the two don't agree on, or two long ones told apart: the rule, word for word.
  if (longTold.some((l) => !l) || new Set(longTold).size > 1) return { untold: true };
  const told = read.map(paragraphTold).filter((l): l is string => !!l);
  if (!told.length) return long.length ? { untold: true } : { short: true };
  if (new Set(told).size > 1) return { untold: true };
  // Whole only when every paragraph is long and told: a short ask over a long pasted mail ("What does this customer
  // want?" over French) reads as the mail's, and a message of 20 to 39 letters is never whole.
  return { told: told[0]!, whole: long.length === paragraphs.length && longTold.length === paragraphs.length };
}
