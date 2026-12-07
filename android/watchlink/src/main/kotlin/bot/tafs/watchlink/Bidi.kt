package bot.tafs.watchlink

/**
 * Right to left, the same on the phone and the watch (docs/android-app.md, "Right to left"; docs/watch-wear.md): which languages
 * are written right to left, a value set apart inside a sentence, and text with its direction characters taken out. The phone's
 * `Res` and the watch's `Res` both fill their lines through [isolated], so a Latin name or an amount keeps its own direction in
 * an Arabic sentence on either screen, as iOS's `Words.isolated` (#1557).
 */
object Bidi {
  private val written = java.util.concurrent.ConcurrentHashMap<String, Boolean>()
  private val scripts = java.util.concurrent.ConcurrentHashMap<Character.UnicodeScript, Boolean>()

  /**
   * Whether [language] is written right to left, from Unicode's and CLDR's data, never a list of ours:
   *  - a tag that names its script ("ms-Arab", "sd-Deva") reads as that script's letters do, by their bidi class;
   *  - otherwise, as CLDR's name for the language in the language itself reads ("العربية", "עברית", "اردو"), by its first
   *    letter's bidi class, as the JDK and Android both carry it.
   * For every language the apps ship this is Apple's `Locale.characterDirection` too (the Mac's `Words.writesRightToLeft`), and
   * a device test checks it against Android's own layout direction for each language the app offers. A bare language CLDR
   * has no name of its own for here (Divehi on the JDK) reads left to right. Android's codes and `languages.json`'s alike:
   * "iw" is Hebrew, "pt_BR" is "pt-BR". Kept per language and script, so the answers stay as few as the languages.
   */
  fun rightToLeft(language: String): Boolean {
    val locale = java.util.Locale.forLanguageTag(language.replace('_', '-'))
    return written.getOrPut("${locale.language}-${locale.script}") {
      scriptRightToLeft(locale.script) ?: firstLetterRightToLeft(locale.getDisplayLanguage(locale))
    }
  }

  /** Whether the script an ISO 15924 code names ("Arab", "Thaa") is written right to left, as its letters are; null for none. */
  private fun scriptRightToLeft(code: String): Boolean? {
    if (code.isEmpty()) return null
    val script = try { Character.UnicodeScript.forName(code) } catch (e: IllegalArgumentException) { return null }
    return scripts.getOrPut(script) {
      var c = 0
      while (c <= Character.MAX_CODE_POINT && !(Character.isLetter(c) && Character.UnicodeScript.of(c) == script)) c++
      c <= Character.MAX_CODE_POINT && firstLetterRightToLeft(String(Character.toChars(c)))
    }
  }

  /** Whether the first letter with a strong direction in [text] is a right-to-left one (bidi class R or AL). */
  private fun firstLetterRightToLeft(text: String): Boolean {
    var i = 0
    while (i < text.length) {
      val c = text.codePointAt(i)
      when (Character.getDirectionality(c)) {
        Character.DIRECTIONALITY_LEFT_TO_RIGHT -> return false
        Character.DIRECTIONALITY_RIGHT_TO_LEFT, Character.DIRECTIONALITY_RIGHT_TO_LEFT_ARABIC -> return true
      }
      i += Character.charCount(c)
    }
    return false
  }

  /**
   * In a right-to-left language each text value is set apart (U+2068 FIRST STRONG ISOLATE … U+2069 POP DIRECTIONAL ISOLATE),
   * so a taf's or person's name in Latin letters takes its own direction without turning the sentence around it. Inside, the
   * value carries no direction character of its own, so none can close it early, whoever calls. Left to right, and for numbers,
   * values are exactly as passed.
   */
  fun isolated(args: Array<out Any?>, language: String): Array<out Any?> =
    if (!rightToLeft(language)) args else Array(args.size) { i -> (args[i] as? CharSequence)?.let { "\u2068${withoutDirection(it.toString())}\u2069" } ?: args[i] }

  /** The text with U+202A–U+202E, U+2066–U+2069, U+200E, U+200F and U+061C taken out, and nothing else changed. */
  fun withoutDirection(text: String): String {
    val out = StringBuilder(text.length)
    var i = 0
    while (i < text.length) {
      val c = text.codePointAt(i)
      if (!(c in 0x202A..0x202E || c in 0x2066..0x2069 || c == 0x200E || c == 0x200F || c == 0x061C)) out.appendCodePoint(c)
      i += Character.charCount(c)
    }
    return out.toString()
  }
}
