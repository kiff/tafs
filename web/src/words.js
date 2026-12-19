// The apps' words (app/strings/<lang>/*.json), read as every tafs app reads them (tafs-macos docs/shared.md): a line by its
// key, a value by its `{name}`, a count by its plural form in the language. Nothing is worded here.

/** The files of app/strings the web's screens read. A key the code names must be in one of them (test/words.test.js). */
export const FILES = Object.freeze(["common", "sign_in", "settings", "device", "home", "taf", "needs_you", "pair", "error", "onboarding", "coach", "overview", "chat", "extension", "approval", "connect", "app", "card", "usage", "halt_all", "halt", "record", "receipt", "calendar", "billing", "export", "report", "people", "work", "version", "drive"]);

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

function fill(text, values) {
  return text.replace(/\{([a-z_]+)\}/g, (all, name) => (name in values ? String(values[name]) : all));
}

/** `w(key, values)` and `w.count(key, n, values)`, over a table, in `lang`. A missing key reads as itself, so a test catches it. */
export function makeWords(table, lang) {
  const plural = new Intl.PluralRules(lang);
  const w = (key, values = {}) => {
    const line = table[key];
    return typeof line === "string" ? fill(line, values) : key;
  };
  w.count = (key, n, values = {}) => {
    const forms = table[key];
    if (!forms || typeof forms !== "object") return key;
    const form = forms[plural.select(n)] ?? forms.other;
    return fill(form, { ...values, count: n });
  };
  w.lang = lang;
  return w;
}
