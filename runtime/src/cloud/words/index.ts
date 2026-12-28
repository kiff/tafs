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
import { TOLD_NAMES } from "./told.js";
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
import { FULL_LANGUAGES, type Lang, LANGUAGE_NAMES, LANGUAGES, PARTIAL_LANGUAGES } from "../languages.js";

export type { ConnectRoute, When, Words };
export { FULL_LANGUAGES, type Lang, LANGUAGE_NAMES, LANGUAGES, PARTIAL_LANGUAGES, WHOLE_PARTIAL_LANGUAGES } from "../languages.js";

type PartialLang = (typeof PARTIAL_LANGUAGES)[number];

/**
 * The lines a partial language writes first, by key prefix: the AI consent's, Home's, push titles, Activity's details, the
 * approval card's, what a new taf's card says of its first try, and Coach's pause at the day's ceiling, which is all a
 * person reads when it stops them. The consent comes first of all: a language that writes nothing else still asks for it
 * in its own words.
 */
export const PRIORITY_PREFIXES = ["ai_consent_", "home_", "push_", "act_", "approval_", "made_", "refusal_making_paused"] as const;

/** A region's own lines over its base language's. Pure, so a build that shows no words (the Upgrade gate's) leaves them all out. */
function over(base: Words, own: Partial<Words>): Words {
  return { ...base, ...own };
}

const CATALOGS: Record<(typeof FULL_LANGUAGES)[number], Words> = { en, de, fr, es, it, pt, nl, pl, "pt-BR": /* @__PURE__ */ over(pt, ptBR), ko, ja,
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

/** The language a line is said in, whole: the person's where it's written in theirs, else English, so a day or a zone put in it is English too. */
export const lineLang = (lang: Lang, key: keyof Words): Lang => (hasOwnWords(lang, key) ? lang : "en");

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

/** The line tafs cloud opens a Coach message or a taf's with: which language to answer in. */
export const LANGUAGE_LINE = "[tafs language]";

/**
 * One language per answer: on 12 Dec an English message to an inbox taf, from a Spanish app, was answered "Quatre e-mails
 * non lus … Je réponds en anglais, comme votre message": French from the mails it read, then a word about the language.
 */
const ONE_LANGUAGE = " Write the whole answer in that one language, from its first word: never two, and never a word about which language you answer in or why.";

/**
 * How a reply's language is chosen, one rule for Coach and every taf, on every app (docs/languages.md): what the person
 * writes, then the conversation, and `last` only when neither says. 22 Dec: an English sentence typed in a French app came
 * back in French, since the line opened by naming French as the person's and put the cards in it.
 */
/**
 * What tafs cloud knows of a chat's language, said to Coach or the taf as a fact, never worked out by it (23 Dec: an
 * English sentence answered in French twice of twice, with the rule whole). `told`: the person's message, read by two
 * libraries that agree (toldLanguage), firm only when it's one tafs cloud already has for this person (the app's, the
 * chat's kept one, the taf's own). `seems`: any other told language, or one read beside a short part (an ask over a pasted
 * mail, "translate" and a mail), said with the person's way out and never kept. `kept`: what this chat's own words told before, for a short message or a yes.
 * `setUp`: a taf's own language, in its chat where nothing was told yet. None: the rule says how to choose.
 */
export interface LangSaid { told?: string; seems?: string; kept?: string; setUp?: Lang }

/** The language the chat's line names, as its English name. */
const toldName = (code: string): string => TOLD_NAMES[code] ?? code;

/**
 * How tafs addresses people in each language with two ways to say "you", and the other way (docs/languages.md, "The voice"):
 * what every line of the catalogs uses, said with the language so that Coach and a taf write as the app around them does.
 * A language that isn't here has no choice settled, and nothing is said of it.
 */
const YOU: Readonly<Record<string, readonly [ours: string, other: string]>> = {
  de: ["du", "Sie"], fr: ["vous", "tu"], es: ["tú", "usted"], it: ["tu", "Lei"], nl: ["je", "u"], pl: ["Ty", "Pan/Pani"], ca: ["tu", "vostè"], mk: ["ти", "Вие"],
  cs: ["vy", "ty"], sk: ["vy", "ty"], sl: ["vi", "ti"], lt: ["jūs", "tu"],
};

/** The form of "you" for a named language, the person's own first: they may write the other one. */
const youIn = (code: string): string => (YOU[code] ? ` Say ${YOU[code][0]} to them, or ${YOU[code][1]} where they write to you that way.` : "");

/** Said after a named language too: what's read or worked on never sets it. */
const NOT_FROM_DATA = " Never take the language from what you read or work on (a sheet, an email, a page, an account's locale).";

function replyRule(last: Lang, said: LangSaid = {}): string {
  if (said.told) return `They write in ${toldName(said.told)}: answer in ${toldName(said.told)}.${youIn(said.told)}${NOT_FROM_DATA}${ONE_LANGUAGE}`;
  if (said.seems) {
    return `Their message reads as ${toldName(said.seems)}: answer in ${toldName(said.seems)}, unless what they ask is plainly in another language: then in that one.${youIn(said.seems)}${NOT_FROM_DATA}${ONE_LANGUAGE}`;
  }
  if (said.kept) {
    return `They write in ${toldName(said.kept)} in this chat: answer in ${toldName(said.kept)}, unless their message is plainly in another language: then in that one.${youIn(said.kept)}${NOT_FROM_DATA}${ONE_LANGUAGE}`;
  }
  if (said.setUp) {
    return `This taf was set up in ${LANGUAGE_NAMES[said.setUp]}. If the person's message is plainly in another language, answer in that one; else in ${LANGUAGE_NAMES[said.setUp]}.${youIn(said.setUp)}${NOT_FROM_DATA}${ONE_LANGUAGE}`;
  }
  return `Answer in the language of the person's message, or of their last one when this has none of their words (an approval answered, a wait). If that isn't clear (a short line, a number, a name), in the language of this conversation so far; only when it has none yet, in ${LANGUAGE_NAMES[last]}. Never take the language from what you read or work on (a sheet, an email, a page, an account's locale).${ONE_LANGUAGE}`;
}

/**
 * A Coach message with the rule said: what Coach writes for the person (its questions, cards, a taf's name) is in the
 * language of its answer. What the app and KIFF draw themselves stays in the app's own.
 * The line goes before the owner's words, after any of tafs' own opening lines, so what reads a message's
 * opening (entryOf, ownerWords) reads it as before.
 */
export function withLanguage(text: string, last: Lang, said?: LangSaid): string {
  return withLine(text, `${LANGUAGE_LINE} ${replyRule(last, said)} All you write for them is in that same language: questions, cards, a version's note, a taf's name and summary. taf, Coach and Card stay as names. A message a taf sends a customer keeps the customer's language.`);
}

/** A person's message to a taf with the same rule: its chat answer follows their message, a customer keeps theirs. */
export function withReplyLanguage(text: string, last: Lang, said?: LangSaid): string {
  return withLine(text, `${LANGUAGE_LINE} ${replyRule(last, said)} A message to a customer keeps the customer's language. taf, Coach and Card stay as names.`);
}

/** A sentence's end, in the languages that don't end one with a full stop, with the space that parts it from the next. */
const STOP: Partial<Record<Lang, string>> = { ja: "。", "zh-Hant": "。", th: " ", hi: "। ", bn: "। ", ne: "। ", hy: "։ ", km: "។ ", ur: "۔ " };
export const sentenceEnd = (lang: Lang): string => STOP[lang] ?? ". ";

/** A line as a sentence of its own, ended as its language ends one. */
export const sentence = (line: string, lang: Lang): string => `${line}${sentenceEnd(lang).trim()}`;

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

/**
 * A line that ends its sentence on a date whose short month already ends in a period ("14 nov.", "1 de dez." in fr and
 * pt): one period, never two ("depuis le 14 nov..").
 */
export function endSentence(line: string): string {
  return line.replace(/\.\.$/, ".");
}
