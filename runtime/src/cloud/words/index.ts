/**
 * tafs cloud's words in every language the apps ship (docs/languages.md, "tafs cloud's words"): English is the source.
 * The full languages (FULL_LANGUAGES) have every key, so none of their lines ships untranslated (the type says so, and a
 * test pins it). pt-BR is pt's words with Brazil's own on top (pt-BR.ts). The languages added since (PARTIAL_LANGUAGES)
 * may be partial: each line written replaces English's, every other reads English, the most-seen lines go first
 * (PRIORITY_PREFIXES), and a test prints each one's coverage until it reaches 100%.
 * The language is the app's own, sent as `Accept-Language`; anything else reads English. A language only
 * changes words: never what a Card allows, nor how an amount or a date is formatted beyond the locale.
 */
import { de } from "./de.js";
import { type ConnectRoute, en, type When, type Words } from "./en.js";
import { es } from "./es.js";
import { fr } from "./fr.js";
import { it } from "./it.js";
import { ko } from "./ko.js";
import { ja } from "./ja.js";
import { nl } from "./nl.js";
import { pl } from "./pl.js";
import { pt } from "./pt.js";
import { ptBR } from "./pt-BR.js";
import { bg } from "./bg.js";
import { cs } from "./cs.js";
import { et } from "./et.js";
import { hr } from "./hr.js";
import { hu } from "./hu.js";
import { id } from "./id.js";
import { lt } from "./lt.js";
import { lv } from "./lv.js";
import { ro } from "./ro.js";
import { sk } from "./sk.js";
import { sl } from "./sl.js";
import { th } from "./th.js";
import { tr } from "./tr.js";
import { vi } from "./vi.js";
import { zhHant } from "./zh-Hant.js";
import { ar } from "./ar.js";
import { el } from "./el.js";
import { srLatn } from "./sr-Latn.js";
import { sq } from "./sq.js";
import { ka } from "./ka.js";
import { hy } from "./hy.js";
import { az } from "./az.js";
import { bn } from "./bn.js";
import { he } from "./he.js";
import { ca } from "./ca.js";
import { mk } from "./mk.js";
import { mn } from "./mn.js";
import { ne } from "./ne.js";
import { km } from "./km.js";
import { lo } from "./lo.js";
import { tk } from "./tk.js";
import { hi } from "./hi.js";
import { ur } from "./ur.js";

export type { ConnectRoute, When, Words };

/**
 * The languages whose every line is written: the eight, pt-BR, ko, ja, and since 22 Nov batch 2's ten and batch 3's five,
 * which were partial (tafs#1702) until every line was written (tafs#1706).
 */
export const FULL_LANGUAGES = ["en", "de", "fr", "es", "it", "pt", "nl", "pl", "pt-BR", "ko", "ja",
  "et", "lt", "lv", "cs", "sk", "sl", "hu", "ro", "bg", "hr", "tr", "id", "vi", "th", "zh-Hant"] as const;
/**
 * The languages the apps ship whose lines are being written: what isn't yet reads English. A language tafs cloud adds
 * before every line is written comes here first, and moves to FULL_LANGUAGES at 100%. The apps' other eighteen (Greek
 * among them, written for the apps before they ship it), since 29 Nov: before, a person reading them got every line of
 * tafs cloud's in English.
 */
export const PARTIAL_LANGUAGES = ["ar", "el", "sr-Latn", "sq", "ka", "hy", "az", "bn", "he", "ca", "mk", "mn", "ne", "km", "lo",
  "tk", "hi", "ur"] as const;
/**
 * The partial languages written in full (docs/languages.md): kept partial only until their recipes are written, they
 * have every line, and a test fails a new line that leaves any of them reading English.
 */
export const WHOLE_PARTIAL_LANGUAGES = ["ar", "he", "ur"] as const satisfies readonly (typeof PARTIAL_LANGUAGES)[number][];
export const LANGUAGES = [...FULL_LANGUAGES, ...PARTIAL_LANGUAGES] as const;
export type Lang = (typeof LANGUAGES)[number];
type PartialLang = (typeof PARTIAL_LANGUAGES)[number];

/**
 * The lines a partial language writes first, by key prefix: the AI consent's, Home's, push titles, Activity's details, the
 * approval card's. The consent comes first of all: a language that writes nothing else still asks for it in its own words.
 */
export const PRIORITY_PREFIXES = ["ai_consent_", "home_", "push_", "act_", "approval_"] as const;

const CATALOGS: Record<(typeof FULL_LANGUAGES)[number], Words> = { en, de, fr, es, it, pt, nl, pl, "pt-BR": ptBR, ko, ja,
  et, lt, lv, cs, sk, sl, hu, ro, bg, hr, tr, id, vi, th, "zh-Hant": zhHant };
const PARTIAL: Record<PartialLang, Partial<Words>> = { ar, el, "sr-Latn": srLatn, sq, ka, hy, az, bn, he, ca, mk, mn, ne, km, lo,
  tk, hi, ur };
const filled = new Map<PartialLang, Words>();

function isPartial(lang: Lang): lang is PartialLang {
  return (PARTIAL_LANGUAGES as readonly string[]).includes(lang);
}

/** The share of English's lines a language has written, 0 to 1: 1 for a full language. */
export function coverage(lang: Lang): number {
  if (!isPartial(lang)) return 1;
  const all = Object.keys(en);
  const own = PARTIAL[lang] as Record<string, unknown>;
  return all.filter((k) => own[k] !== undefined).length / all.length;
}

/**
 * Whether a language has a line in its own words, not English's in its place: a full language has every line, a partial
 * one only those it wrote. A text served only where it's written (a switch's sheet) asks this, never wordsIn, which fills
 * a partial language from English.
 */
export function hasOwnWords(lang: Lang, key: keyof Words): boolean {
  return !isPartial(lang) || PARTIAL[lang][key] !== undefined;
}

/** A partial language's own lines, as written (the coverage test reads them). */
export function writtenIn(lang: Lang): Partial<Words> {
  return isPartial(lang) ? PARTIAL[lang] : CATALOGS[lang];
}

/** A regional variant's base language ("pt" for "pt-BR"), for what's kept per base language only (a recipe's words, kiff.dev's pages). */
export function baseLanguage(lang: Lang): Exclude<Lang, "pt-BR"> {
  return lang === "pt-BR" ? "pt" : lang;
}

/** The words of a language: a partial one's own lines over English's. */
/**
 * The brand kit's words in a language, every key there: a partial language's brand block, written before a key was added,
 * reads English's for that key (and for each missing line of its nested blocks), never undefined.
 */
export function brandWordsIn(lang: Lang): Words["brand"] {
  const b = wordsIn(lang).brand as Partial<Words["brand"]>;
  const e = en.brand;
  return { ...e, ...b, fields: { ...e.fields, ...b.fields }, help: { ...e.help, ...b.help }, actions: { ...e.actions, ...b.actions },
    where: { ...e.where, ...b.where }, slots: { ...e.slots, ...b.slots }, preview: { ...e.preview, ...b.preview }, refused: { ...e.refused, ...b.refused } };
}

export function wordsIn(lang: Lang): Words {
  if (!isPartial(lang)) return CATALOGS[lang];
  let words = filled.get(lang);
  if (!words) {
    words = { ...en, ...Object.fromEntries(Object.entries(PARTIAL[lang]).filter(([, v]) => v !== undefined)) } as Words;
    filled.set(lang, words);
  }
  return words;
}

/**
 * The path of kiff.dev's pages in a language ("" for English): Traditional Chinese's are under `/zh`, every other
 * language's under its base language, pt-BR's under `/pt`.
 */
export function pagePath(lang: Lang): string {
  if (lang === "en") return "";
  return lang === "zh-Hant" ? "zh" : baseLanguage(lang);
}

/** Chinese where it's written in Traditional characters, when a tag gives its region and no script. */
const HANT_REGIONS = new Set(["TW", "HK", "MO"]);
/** Codes Java and Android once used for a language: an Android 11 to 13 phone may still send "in" for Indonesian. */
const OLD_CODES: Record<string, string> = { in: "id", iw: "he", ji: "yi" };

/**
 * The best of the languages for an `Accept-Language` header: the highest `q` whose tag is one of them as it is
 * (`pt-BR`, `zh-Hant`), else whose base language is (`de-AT` reads `de`, `pt-PT` reads `pt`), in the order given among
 * equals; English when none is, or there's no header. Chinese is Traditional by its script or by its region (`zh-TW`,
 * `zh-HK`, `zh-MO`); Simplified Chinese isn't one of them. An old code reads as the new one (`in` is `id`).
 */
export function languageFrom(header: string | undefined): Lang {
  if (!header) return "en";
  let best: { lang: Lang; q: number; at: number } | undefined;
  header.split(",").slice(0, 20).forEach((part, at) => {
    const [tag, ...params] = part.trim().split(";");
    const parts = (tag ?? "").trim().replace(/_/g, "-").split("-");
    const base = OLD_CODES[(parts[0] ?? "").toLowerCase()] ?? (parts[0] ?? "").toLowerCase();
    const script = parts.slice(1).find((p) => /^[A-Za-z]{4}$/.test(p));
    const region = (parts.slice(1).find((p) => /^([A-Za-z]{2}|\d{3})$/.test(p)) ?? "").toUpperCase();
    const hant = base === "zh" && (script?.toLowerCase() === "hant" || (!script && HANT_REGIONS.has(region)));
    // A language the apps name by its script (sr-Latn), then by its region (pt-BR), then the base language.
    const scripted = script ? `${base}-${script[0]!.toUpperCase()}${script.slice(1).toLowerCase()}` : "";
    const lang = [hant ? "zh-Hant" : "", scripted, `${base}-${region}`, base].find((t) => t && (LANGUAGES as readonly string[]).includes(t));
    if (!lang) return;
    const qp = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    const q = qp ? Number(qp.slice(2)) : 1;
    if (!Number.isFinite(q) || q <= 0 || q > 1) return;
    if (!best || q > best.q) best = { lang: lang as Lang, q, at };
  });
  return best?.lang ?? "en";
}

/**
 * The plural form of n in a language, for words that count: Intl's categories (Polish has few and many). Our `pt` is
 * European, where 0 is plural ("0 tafs"); CLDR's plain `pt` is Brazilian, where 0 is singular, as in our `pt-BR`.
 */
export function plural(lang: Lang, n: number): Intl.LDMLPluralRule {
  return new Intl.PluralRules(lang === "pt" ? "pt-PT" : lang).select(n);
}

/**
 * How often, in the person's language: a whole number of hours as hours ("Every 4 hours", "Every hour"), anything
 * else in minutes ("Every 15 minutes"). Never "Every 240 minutes".
 */
export function everyWords(lang: Lang, minutes: number): string {
  const w = wordsIn(lang);
  return minutes >= 60 && minutes % 60 === 0 ? w.dial_every_hours(minutes / 60, plural(lang, minutes / 60)) : w.dial_every_minutes(minutes);
}

/** A phrase that opens a line, as it reads inside one ("Every 4 hours" → "every 4 hours"). */
export function midLine(phrase: string): string {
  return phrase.charAt(0).toLocaleLowerCase() + phrase.slice(1);
}

/** Each language's name in English, for the lines Coach and the tafs read (they're written in English, as their instructions). */
export const LANGUAGE_NAMES: Record<Lang, string> = {
  en: "English", de: "German", fr: "French", es: "Spanish", it: "Italian", pt: "European Portuguese", nl: "Dutch", pl: "Polish",
  "pt-BR": "Brazilian Portuguese", ko: "Korean", ja: "Japanese",
  et: "Estonian", lt: "Lithuanian", lv: "Latvian", cs: "Czech", sk: "Slovak", sl: "Slovenian", hu: "Hungarian", ro: "Romanian",
  bg: "Bulgarian", hr: "Croatian", tr: "Turkish", id: "Indonesian", vi: "Vietnamese", th: "Thai", "zh-Hant": "Traditional Chinese",
  ar: "Arabic", el: "Greek", "sr-Latn": "Serbian (Latin script)", sq: "Albanian", ka: "Georgian", hy: "Armenian", az: "Azerbaijani",
  bn: "Bengali", he: "Hebrew", ca: "Catalan", mk: "Macedonian", mn: "Mongolian", ne: "Nepali", km: "Khmer", lo: "Lao",
  tk: "Turkmen", hi: "Hindi", ur: "Urdu",
};

/** The line tafs cloud opens a Coach message with for a person whose app is in another language than English. */
export const LANGUAGE_LINE = "[tafs language]";

/**
 * One language per answer: on 12 Dec an English message to an inbox taf, from a Spanish app, was answered "Quatre e-mails
 * non lus … Je réponds en anglais, comme votre message": French from the mails it read, then a word about the language.
 */
const ONE_LANGUAGE = " Write the whole answer in that one language, from its first word: never two, and never a word about which language you answer in or why.";

/** How a reply's language is chosen, said to Coach and to every taf (docs/languages.md). */
function replyRule(lang: Lang): string {
  const name = LANGUAGE_NAMES[lang];
  return `The person writing reads ${name} (${lang}), from their app. Answer them in the language of their message, or of their last one when this has none of their words (an approval answered, a wait); if that isn't clear (a short line, a number, a name), in ${name}. Never take the language from what you read or work on (a sheet, an email, a page, an account's locale).${ONE_LANGUAGE}`;
}

/**
 * A Coach message with the person's language said, English included: Coach answers in the language of their
 * message, else in their app's, never in a data source's (14 Nov an English app's plan came out in French; 18 Nov
 * a French Google account turned a taf's English chat French). What the app shows them is in the app's language.
 * The line goes before the owner's words, after any of tafs' own opening lines, so what reads a message's
 * opening (entryOf, ownerWords) reads it as before. `before` is kept for callers; every message says it now.
 */
export function withLanguage(text: string, lang: Lang, _before: Lang = "en"): string {
  return withLine(text, `${LANGUAGE_LINE} ${replyRule(lang)} Write what the app shows them (questions, cards, a version's note, a taf's summary) in ${LANGUAGE_NAMES[lang]}. taf, Coach and Card stay as names. A message a taf sends a customer keeps the customer's language.`);
}

/**
 * How a reply's language is chosen for a request from the Chrome extension: no language is named for the person. The extension
 * sends its browser's own, which says nothing about them (a French Chrome, an English owner: "Wiki lookup" came back in French).
 */
function extensionReplyRule(): string {
  return `Answer in the language of the person's message; if that isn't clear (a short line, a number, a name), in the language of this conversation so far, else in English. Never take the language from what you read or work on (a sheet, an email, a page, an account's locale).${ONE_LANGUAGE}`;
}

/**
 * A person's message to a taf with the same rule: its chat answer follows their message, a customer keeps theirs. From the
 * extension (`fromExtension`) the fallback is the conversation's language, never the browser's.
 */
export function withReplyLanguage(text: string, lang: Lang, fromExtension = false): string {
  return withLine(text, `${LANGUAGE_LINE} ${fromExtension ? extensionReplyRule() : replyRule(lang)} A message to a customer keeps the customer's language. taf, Coach and Card stay as names.`);
}

/** The line tafs cloud puts in a message with the person's own zone and time. */
export const ZONE_LINE = "[tafs time zone]";

/**
 * A Coach message with the person's own zone said, UTC too: kiff/agents' date line is in UTC, and the hour they name is
 * kept with their place. Coach writes the hour as they said it, never one converted to UTC (a 09:00 drafted as "0 8 * * 1"),
 * and names the place beside it, so nobody agrees to an hour of somewhere else. Placed as the language line is.
 */
export function withZone(text: string, zone: string | undefined, now: Date): string {
  const place = zone && localNow(zone, now) ? zone : "UTC";
  return withLine(text, `${ZONE_LINE} The person's time zone is ${place}: it's ${localNow(place, now) ?? utcNow(now)} there now. Every time you write or say (a cron, an at, a time in a message) is in it, as they say it: never convert it. When you say when a taf runs, name the place with the hour, as people there do.`);
}

/**
 * A message to a taf with the person's own date and time, when their zone isn't UTC: kiff/agents' "Today is" line is in
 * UTC, so near midnight its date isn't theirs, and a taf asked "what's the date?" said UTC's. The zone is the device's
 * (or a call's, kept from the phone that started it), else the account's. Placed as the language line is.
 */
export function withPersonTime(text: string, zone: string | undefined, now: Date): string {
  const local = localNow(zone, now);
  if (!local) return text;
  return withLine(text, `${ZONE_LINE} The person's time zone is ${zone}: it's ${local} there now. Say every date and time to them in it, never in UTC: the "Today is" line is UTC's.`);
}

const utcNow = (now: Date): string => inZone("UTC", now);
const inZone = (zone: string, now: Date): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);

/** The date and time in an IANA zone, from the platform's own zone data (CLDR), or undefined for UTC, none or a bad zone. */
export function localNow(zone: string | undefined, now: Date): string | undefined {
  if (!zone || zone === "UTC") return undefined;
  try {
    return inZone(zone, now);
  } catch {
    return undefined;
  }
}

/** The line tafs cloud puts in a Coach message that carried the page the person had open (docs/chat.md, "Coach reads the page you're on"). */
export const PAGE_LINE = "[tafs page read]";

/**
 * A Coach message that carried a page, with the page's host said in tafs cloud's envelope. kiff/agents keeps the message,
 * never the page beside it, so without this line a later turn sees Coach's answers about a page with nothing behind them, and
 * Coach said it had never read one. The host alone: it's
 * what page consent "1" keeps for the chat's life (consent.ts); the address's path, the title and the text are kept nowhere.
 */
export function withPageRead(text: string, host: string): string {
  return withLine(text, `${PAGE_LINE} ${host} The owner sent this message with the page they had open on ${host}. If that page is given to you in this turn, you read it. Its text isn't kept after this turn: later, say you read it then, and if you need what it said, ask for the page again. Never say you didn't read a page you were given.`);
}

/** The line tafs cloud puts in a taf's message with its own credit use (credits.ts ownCreditsLine). */
export const USAGE_LINE = "[tafs usage]";

/** A message to a taf with its own credit use, when it was read: placed as the language and time lines are. */
export function withOwnCredits(text: string, line: string | undefined): string {
  return line ? withLine(text, `${USAGE_LINE} ${line}`) : text;
}

/** The line tafs cloud puts in a message to a taf its person hasn't started yet. */
export const START_LINE = "[tafs start]";

/** A message to a taf, saying it hasn't started when it waits for its person's Start, so its answer never says otherwise. */
export function withStart(text: string, waits: boolean | undefined): string {
  return waits ? withLine(text, `${START_LINE} The person hasn't started you yet: what you do now is practice, and nothing is sent or changed. Never say something went out, was changed or is under way. They start you from their chat with Coach.`) : text;
}

/** The lines only tafs cloud writes, one list: what takes them out of a person's text, and what shows a message as theirs. */
export const TAFS_LINES: readonly string[] = [LANGUAGE_LINE, ZONE_LINE, USAGE_LINE, START_LINE, PAGE_LINE];

/** A person's text without any line that starts as one of tafs' own (the language, time-zone, usage, start and page lines), which only tafs cloud writes. */
export function withoutTafsLines(text: string): string {
  const own = TAFS_LINES.map((l) => l.toLowerCase());
  // Any case, any leading space, anywhere in the message: "[TAFS Language]" reads the same to a model.
  return text.split("\n").filter((l) => !own.some((o) => l.trimStart().toLowerCase().startsWith(o))).join("\n");
}

/** A line of tafs' own before the owner's words, after any opening lines, so what reads a message's opening reads it as before. */
function withLine(text: string, line: string): string {
  // A door's knock quotes the message after the owner's words: the line goes last, out of the quote.
  if (text.startsWith("[door knock ")) return `${text}\n\n${line}`;
  const at = text.lastIndexOf("\nThe owner says: ");
  if (text.startsWith("[") && at >= 0) return `${text.slice(0, at)}\n${line}${text.slice(at)}`;
  return `${line}\nThe owner says: ${text}`;
}

/** What a taf's instructions say of its owner's language, when it isn't English: its reports and alerts to them go in it. */
export function ownerLanguageLine(lang: Lang): string | undefined {
  if (lang === "en") return undefined;
  return `Your owner reads ${LANGUAGE_NAMES[lang]} (${lang}): write what's for them in it (your reports, summaries and alerts; a chat answer follows the language of their message). A message to anyone else, such as a customer, keeps that person's language. Names stay as they are: taf, Coach, Card.`;
}

/** The owner's language as ownerLanguageLine wrote it into instructions, or undefined. */
export function ownerLanguageIn(text: string): Lang | undefined {
  const m = /Your owner reads [A-Za-z ]+ \(([a-z]{2}(?:-[A-Z]{2})?)\):/.exec(text);
  return m && (LANGUAGES as readonly string[]).includes(m[1]!) ? (m[1] as Lang) : undefined;
}

/**
 * A line that ends its sentence on a date whose short month already ends in a period ("14 nov.", "1 de dez." in fr and
 * pt): one period, never two ("depuis le 14 nov..").
 */
export function endSentence(line: string): string {
  return line.replace(/\.\.$/, ".");
}
