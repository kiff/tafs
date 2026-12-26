import type { eld as Eld } from "eld/small";
import type { franc as Franc, francAll as FrancAll } from "franc";
import { errorKind } from "../logsafe.js";

/**
 * Which language a person's words are in, told only when two libraries read it the same (23 Dec, a design
 * measured on 101,854 of our own sentences): eld and franc, each sure of itself, agreeing on every paragraph long enough to
 * read. Either alone named a wrong language for 2.6% to 15% of sentences; agreeing, 0.24% from 40 letters, and 0.07% from 90.
 * What a message means is never read, and no list of ours decides: this says which language, or nothing.
 */

interface Readers { eld: typeof Eld; franc: typeof Franc; francAll: typeof FrancAll }
let readers: Promise<Readers | undefined> | undefined;

/**
 * The two libraries, loaded once and kept. The server loads them as a copy starts (lambda.ts), before its first call:
 * loaded at the first sentence, somebody waited 3.0 seconds for them, since a call has a part of a processor and a start a
 * whole one; and begun beside a call's reads, those reads stand still for as long as the load computes. eld in its small
 * size: it reads our own sentences as the medium one does (0.55% and 0.54% wrong of 25,948 lines of 20 to 39 letters, 0.15%
 * of 24,734 longer ones), for some 80 MB less (26 Dec: with the medium one every copy stood at 493 of its 512 MB). Never
 * imported at the top of a file, so a library that can't be loaded never keeps the server from starting: undefined then,
 * for as long as this copy lives, since a module that failed isn't run again. The language is then not known, and never
 * taken for English.
 */
export function loadReaders(): Promise<Readers | undefined> {
  return readers ??= (async () => {
    const mb = () => Math.round(process.memoryUsage().rss / 1024 / 1024);
    const from = Date.now(), before = mb();
    try {
      const [{ eld }, { franc, francAll }] = await Promise.all([import("eld/small"), import("franc")]);
      // Read once here: a library that loads and can't read is one that couldn't be loaded.
      eld.detect("hello").isReliable();
      franc("hello");
      console.log(JSON.stringify({ event: "language_library", ms: Date.now() - from, mb_before: before, mb_after: mb() }));
      return { eld, franc, francAll };
    } catch (err) {
      console.error(`language library: ${errorKind(err)}`);
      return undefined;
    }
  })();
}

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

/**
 * Two letters that Turkish doesn't have, and Turkmen has in nearly every sentence (of our lines of 40 letters or more, in
 * 647 of 656, and in none of 647 Turkish ones). eld doesn't know Turkmen: it takes it for Turkish, and is sure of it.
 */
const NOT_TURKISH = /[ýň]/iu;

/** Whether eld's answer may name the language of these words. */
function nameable(lang: string, words: string): boolean {
  return !!TOLD_NAMES[lang] && !NEVER_TOLD.has(lang) && !(lang === "tr" && NOT_TURKISH.test(words.normalize("NFC")));
}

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

/** franc's first three answers, as eld's codes. */
const francFirstThree = ({ francAll }: Readers, p: string): (string | undefined)[] => francAll(p).slice(0, 3).map(([c]) => FROM_ISO3[c]);

/**
 * Languages read under TOLD_MIN_LETTERS only when both are sure, never on franc's first three: told wrong too often
 * that way on our own catalogs (Turkish, Bulgarian, Hindi; 23 Dec, 25,694 lines of 20 to 39 letters).
 */
const BOTH_SURE_WHEN_SHORT = new Set(["tr", "bg", "hi"]);

/**
 * One paragraph's language: eld sure of one this tells, and franc's answer the same; under TOLD_MIN_LETTERS, franc having
 * it in its first three is enough. Measured on 25,694 of our lines of 20 to 39 letters: 67.2% told, 0.55% of those wrong,
 * against 58.6% and 0.49% with both sure; English sentences told rose from 51% to 82%.
 */
function paragraphTold(by: Readers, p: string): string | undefined {
  const byEld = by.eld.detect(p);
  const lang = byEld.language;
  if (!byEld.isReliable() || !nameable(lang, p)) return undefined;
  if (FROM_ISO3[by.franc(p)] === lang) return lang;
  return letters(p) < TOLD_MIN_LETTERS && !BOTH_SURE_WHEN_SHORT.has(lang) && francFirstThree(by, p).includes(lang) ? lang : undefined;
}

/** The shortest piece of a message read for a language the person is already known to use (ownWordsIn). */
export const PIECE_MIN_LETTERS = 10;

/**
 * A language the person is already known to use (`known`: the app's, the chat's kept one, the taf's own), when a piece of
 * their message reads as it: the message is cut at each line, sentence end, colon and dash, and a piece of
 * PIECE_MIN_LETTERS or more reads as a language when eld's first answer is that language, and eld is sure of it or franc
 * has it in its first three. The person's own words win over what they paste: "Was will dieser Kunde?" over an English
 * mail, on a German app, is German (the count's rows 7 and 14, 23 Dec: named as the mail's, with a way out, the answer
 * followed the mail both ways). **What's asked is the shorter side:** where pieces eld is sure are another language are
 * there too, and the known language's pieces have more letters, the known language is the paste ("What does this customer
 * want?" over a French mail, on a French app), and nothing is named. Measured, 23 Dec: of thirteen ways of asking over a
 * mail in four languages, twelve right, the one left "translate" with no mark between it and the mail; of 29 asks in
 * another language over a mail in the app's, 3 still named as the mail's, against 29 without the count; ordinary messages
 * in the app's language of 20 letters or more named firmly, 99.25%; short whole messages in another language taken for
 * English, 1.28% from 10 to 19 letters (nearly all labels) and 0.36% from 20 to 39.
 */
export async function ownWordsIn(words: string, known: readonly (string | undefined)[]): Promise<string | undefined> {
  const pieces = words.split(/\n|[.!?:。！？：]|\s-\s|[–—]/u).map((p) => p.trim()).filter((p) => letters(p) >= PIECE_MIN_LETTERS);
  const by = pieces.length ? await loadReaders() : undefined;
  if (!by) return undefined;
  const read = pieces.map((p) => {
    const byEld = by.eld.detect(p);
    const lang = byEld.language;
    const eldSure = byEld.isReliable();
    const reads = !!lang && known.includes(lang) && nameable(lang, p) && (eldSure || francFirstThree(by, p).includes(lang));
    return { lang, eldSure, reads, n: letters(p) };
  });
  for (const lang of new Set(read.filter((r) => r.reads).map((r) => r.lang))) {
    const ours = read.filter((r) => r.reads && r.lang === lang).reduce((n, r) => n + r.n, 0);
    const other = read.filter((r) => r.eldSure && r.lang && r.lang !== lang).reduce((n, r) => n + r.n, 0);
    if (other > 0 && ours > other) continue;
    return lang;
  }
  return undefined;
}

/**
 * What the person's words say of their language: told (`whole` when every paragraph was read, none left out for being
 * short), untold (long enough, and the two or the paragraphs disagree), or short.
 */
export type Told = { told: string; whole: boolean } | { untold: true } | { short: true };

/**
 * The language of the person's own words: told when every paragraph of TOLD_MIN_LETTERS or more is read as one language by
 * both; untold when one of those isn't, or two differ (an English ask over a French mail); short when none is that long
 * ("yes", "7h30", "Do it now."), which needs no library; untold too when the libraries couldn't be loaded.
 */
export async function toldLanguage(words: string): Promise<Told> {
  const paragraphs = words.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => letters(p) > 0);
  const long = paragraphs.filter((p) => letters(p) >= TOLD_MIN_LETTERS);
  const read = paragraphs.filter((p) => letters(p) >= TOLD_SOFT_MIN_LETTERS);
  if (!read.length) return { short: true };
  const by = await loadReaders();
  if (!by) return { untold: true };
  const longTold = long.map((p) => paragraphTold(by, p));
  // A long paragraph the two don't agree on, or two long ones told apart: the rule, word for word.
  if (longTold.some((l) => !l) || new Set(longTold).size > 1) return { untold: true };
  const told = read.map((p) => paragraphTold(by, p)).filter((l): l is string => !!l);
  if (!told.length) return long.length ? { untold: true } : { short: true };
  if (new Set(told).size > 1) return { untold: true };
  // Whole only when every paragraph is long and told: a short ask over a long pasted mail ("What does this customer
  // want?" over French) reads as the mail's, and a message of 20 to 39 letters is never whole.
  return { told: told[0]!, whole: long.length === paragraphs.length && longTold.length === paragraphs.length };
}
