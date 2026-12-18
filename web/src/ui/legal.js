// The legal pages' addresses, as the macOS 12 app's `LegalPages`: KIFF's and tafs's Terms and Privacy, in the page's language
// where kiff.dev has one, else English.

const SITES = new Set(["de", "es", "fr", "it", "nl", "pl", "pt", "pt-br", "ko", "ja", "et", "lt", "lv", "cs", "sk", "sl", "hu", "ro", "bg", "hr", "tr", "id", "vi", "th", "zh", "ar", "sr", "sq", "ka", "hy", "az", "bn", "he", "ca", "mk", "mn", "ne", "km", "lo", "tk", "hi", "ur"]);

export function site(lang) {
  return { "zh-Hant": "zh", "sr-Latn": "sr", "pt-BR": "pt-br" }[lang] ?? lang;
}

const at = (lang, path) => (SITES.has(site(lang)) ? `https://kiff.dev/${site(lang)}/${path}` : `https://kiff.dev/${path}`);

export const legal = {
  kiffTerms: (l) => at(l, "terms"),
  kiffPrivacy: (l) => at(l, "privacy"),
  tafsTerms: (l) => at(l, "tafs/terms"),
  tafsPrivacy: (l) => at(l, "tafs/privacy"),
};
