/**
 * The languages tafs speaks: which there are, their names, and the one sentence a taf's instructions carry about its
 * owner's. Apart from the words themselves (words/), which no definition holds: the Upgrade's gate asks for a read of every
 * file a definition is built from, and a new line on a button isn't one.
 */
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
