// The language the extension's words are in, and its direction. Chrome serves the English catalog for a language the extension
// doesn't ship (Persian, Pashto, Kurdish…), so both come from the catalog served (`catalog_lang`, written into each catalog by
// app/strings/chrome.py), never from Chrome's interface language: a Persian Chrome reads English words, left to right. The
// direction is the language's own, from the browser's CLDR data (`Intl.Locale`'s text info), never a list of ours.

/** The language of the lines Chrome serves the extension, as a tag ("ar", "pt-BR"). */
export function wordsLanguage(getMessage) {
  return getMessage("catalog_lang") || "en";
}

/** "rtl" or "ltr" for a language tag, from CLDR. A tag the browser can't read is left to right. */
export function direction(tag) {
  try {
    const locale = new Intl.Locale(tag);
    // `textInfo` in newer Chrome; `getTextInfo()` in the Chrome versions before it (from 99, below the manifest's 116).
    const info = locale.textInfo ?? locale.getTextInfo?.();
    return info?.direction === "rtl" ? "rtl" : "ltr";
  } catch {
    return "ltr";
  }
}
