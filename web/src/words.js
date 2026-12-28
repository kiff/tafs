// The apps' words (app/strings/<lang>/*.json), read as every tafs app reads them (tafs-macos docs/shared.md): a line by its
// key, a value by its `{name}`, a count by its plural form in the language. Nothing is worded here.

/** The files of app/strings the web's screens read. A key the code names must be in one of them (test/words.test.js). */
export const FILES = Object.freeze(["common", "setup", "brief", "sign_in", "settings", "device", "home", "taf", "needs_you", "pair", "error", "onboarding", "coach", "overview", "chat", "extension", "approval", "connect", "app", "card", "usage", "halt_all", "halt", "record", "receipt", "calendar", "billing", "export", "report", "people", "work", "version", "drive", "sample"]);

/** The language to show: the first one the person prefers that ships (its variant's base, else its base language), else English. */
export function pickLanguage(preferred, languages) {
  const shipped = new Set(languages.shipped);
  // A script or region the language ships in only another script of (zh-CN against zh-Hant, sr-Cyrl against sr-Latn) never
  // stands in for it: the next preferred language is tried, then English.
  const SCRIPTS = { zh: { Hant: ["Hant", "TW", "HK", "MO"] }, sr: { Latn: ["Latn"] } };
  for (const tag of preferred) {
    if (shipped.has(tag)) return tag;
    const variant = Object.keys(languages.variants ?? {}).find((v) => v.toLowerCase() === tag.toLowerCase());
    if (variant && shipped.has(variant)) return variant;
    const [base, ...rest] = tag.split("-");
    if (shipped.has(base)) return base;
    const scripted = languages.shipped.find((s) => s.split("-")[0] === base && s.includes("-"));
    if (scripted) {
      const [, script] = scripted.split("-");
      const marks = SCRIPTS[base]?.[script] ?? [script];
      if (rest.some((r) => marks.some((m) => m.toLowerCase() === r.toLowerCase()))) return scripted;
    }
  }
  return "en";
}

/**
 * Reads one language's files from `base` (the repository's `app/strings`), as every app and the served pack read them:
 * English, then the variant's base language (`languages.json`'s `variants`: pt-BR's is pt), then the language itself, each
 * line standing over the one before.
 */
export async function loadTable(fetchFn, base, lang, variants = {}) {
  const read = async (l) => {
    const parts = await Promise.all(FILES.map(async (f) => {
      const res = await fetchFn(`${base}/${l}/${f}.json`);
      // English stands under every line, so it must be there; another language's missing file reads as English.
      if (!res.ok && l === "en") throw new Error(`words: ${f}`);
      return res.ok ? res.json() : {};
    }));
    return Object.assign({}, ...parts);
  };
  const en = await read("en");
  if (lang === "en") return en;
  const under = variants[lang] && variants[lang] !== "en" ? await read(variants[lang]) : {};
  return { ...en, ...under, ...(await read(lang)) };
}

/**
 * How a language makes a name's possessive, and says "this name", as app/strings/generate.py's POSSESSIVE and THIS (every
 * app reads the one table): a name ending in one of the letters takes the first suffix, any other the second ("Refunds'",
 * "Rae's"); a name starting with one takes the first word ("cet appareil", "ce Mac"). A language with no rule writes the
 * name as it is: its lines word themselves around it. Every shipped language has every line, so a line is in its page's
 * language, or a variant's base under it.
 */
const POSSESSIVE = { en: ["s", "'", "'s"], de: ["sßxz", "'", "s"] };
const THIS = { fr: ["aeiouyhàâäéèêëîïôöùûüœæ", "cet ", "ce "] };

function derived(name, form, lang) {
  const base = lang.split("-")[0];
  if (!name) return name;
  if (form === "possessive") {
    const rule = POSSESSIVE[base];
    return rule ? name + (rule[0].includes(name.at(-1).toLowerCase()) ? rule[1] : rule[2]) : name;
  }
  const rule = THIS[base];
  if (!rule) return name;
  const word = rule[0].includes(name[0].toLowerCase()) ? rule[1] : rule[2];
  return (form === "This" ? word[0].toUpperCase() + word.slice(1) : word) + name;
}

function fill(text, values, lang = "en") {
  return text.replace(/\{([a-z][a-z0-9_]*)(?:\|(possessive|this|This))?\}/g, (all, name, form) =>
    !(name in values) ? all : form ? derived(String(values[name]), form, lang) : String(values[name]));
}

/** `w(key, values)` and `w.count(key, n, values)`, over a table, in `lang`. A missing key reads as itself, so a test catches it. */
export function makeWords(table, lang) {
  const plural = new Intl.PluralRules(lang);
  const w = (key, values = {}) => {
    const line = table[key];
    return typeof line === "string" ? fill(line, values, lang) : key;
  };
  w.count = (key, n, values = {}) => {
    const forms = table[key];
    if (!forms || typeof forms !== "object") return key;
    const form = forms[plural.select(n)] ?? forms.other;
    return fill(form, { ...values, count: n }, lang);
  };
  w.lang = lang;
  return w;
}
