// The apps' words (app/strings/<lang>/*.json), read as every tafs app reads them (tafs-macos docs/shared.md): a line by its
// key, a value by its `{name}`, a count by its plural form in the language. Nothing is worded here.

/** The files of app/strings the web's screens read. A key the code names must be in one of them (test/words.test.js). */
export const FILES = Object.freeze(["common", "sign_in", "settings", "device", "home", "taf", "needs_you", "pair", "error", "onboarding", "coach", "overview"]);

/** The language to show: the first one the person prefers that ships (its variant's base, else its base language), else English. */
export function pickLanguage(preferred, languages) {
  const shipped = new Set(languages.shipped);
  for (const tag of preferred) {
    if (shipped.has(tag)) return tag;
    const base = tag.split("-")[0];
    const variant = Object.keys(languages.variants ?? {}).find((v) => v.toLowerCase() === tag.toLowerCase());
    if (variant && shipped.has(variant)) return variant;
    const near = languages.shipped.find((s) => s === base || s.split("-")[0] === base);
    if (near) return near;
  }
  return "en";
}

/** Reads one language's files from `base` (the repository's `app/strings`), with English under it for a line it lacks. */
export async function loadTable(fetchFn, base, lang) {
  const read = async (l) => {
    const parts = await Promise.all(FILES.map(async (f) => {
      const res = await fetchFn(`${base}/${l}/${f}.json`);
      return res.ok ? res.json() : {};
    }));
    return Object.assign({}, ...parts);
  };
  const en = await read("en");
  return lang === "en" ? en : { ...en, ...(await read(lang)) };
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
