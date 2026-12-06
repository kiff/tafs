/**
 * How a call goes in each language the apps speak, from Microsoft's own pages: "Voice Live API language support" (the
 * speech model's languages: one it doesn't list "returns results … but the quality will be low") and "Language and voice
 * support for the Speech service", Speech to text (the locales its transcription takes).
 *
 * - `quality`: `low` where the speech model, which hears and speaks the call, doesn't list the language. The call still
 *   starts, and its start carries `language_line`, which says so in the person's language (voice-lines.ts).
 * - `speech`: the locale the person's words are transcribed in. Left out, it's the language's likely locale (CLDR, as
 *   `Intl.Locale.maximize()` gives it), which Microsoft's list has. Named only where that isn't so: our `pt` is
 *   European, and Microsoft has Bengali and Urdu for India only. `null` where Microsoft has none for the language as the
 *   app writes it (Serbian it transcribes in Cyrillic only; Turkmen not at all): the language is then detected.
 */
export const VOICE_LANGUAGES: Readonly<Record<string, { quality: "good" | "low"; speech?: string | null }>> = {
  en: { quality: "good" }, de: { quality: "good" }, fr: { quality: "good" }, es: { quality: "good" }, it: { quality: "good" },
  pt: { quality: "good", speech: "pt-PT" }, nl: { quality: "good" }, pl: { quality: "good" }, "pt-BR": { quality: "good" },
  ko: { quality: "good" }, ja: { quality: "good" }, et: { quality: "good" }, lt: { quality: "good" }, lv: { quality: "good" },
  cs: { quality: "good" }, sk: { quality: "good" }, sl: { quality: "good" }, hu: { quality: "good" }, ro: { quality: "good" },
  bg: { quality: "good" }, hr: { quality: "good" }, tr: { quality: "good" }, id: { quality: "good" }, vi: { quality: "good" },
  th: { quality: "good" }, "zh-Hant": { quality: "good" }, ar: { quality: "good" }, el: { quality: "good" },
  "sr-Latn": { quality: "good", speech: null }, sq: { quality: "low" }, ka: { quality: "low" }, hy: { quality: "good" },
  az: { quality: "good" }, bn: { quality: "low", speech: "bn-IN" }, he: { quality: "good" }, ca: { quality: "good" },
  mk: { quality: "good" }, mn: { quality: "low" }, ne: { quality: "good" }, km: { quality: "low" }, lo: { quality: "low" },
  tk: { quality: "low", speech: null }, hi: { quality: "good" }, ur: { quality: "good", speech: "ur-IN" },
};

/** The locale a language's words are transcribed in, or undefined for none (an unknown language, or `speech: null`). */
export function speechLocale(lang: string | undefined): string | undefined {
  const row = VOICE_LANGUAGES[String(lang ?? "")];
  if (!row || row.speech === null) return undefined;
  if (row.speech) return row.speech;
  const likely = new Intl.Locale(lang!).maximize();
  return likely.region ? `${likely.language}-${likely.region}` : undefined;
}

/** Whether a call in the language may go badly: true only where the data says `low`. */
export function lowQuality(lang: string | undefined): boolean {
  return VOICE_LANGUAGES[String(lang ?? "")]?.quality === "low";
}
