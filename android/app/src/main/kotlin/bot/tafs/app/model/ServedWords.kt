package bot.tafs.app.model

import java.util.regex.Pattern

/**
 * Whether the app shows a served words line (tafs cloud's `GET /v1/app/words`) in place of its own line for the same key: the
 * same rule in every app, checked against `vectors/served-words.json`, with `app/strings/served.py` as its reference
 * (docs/android-app.md, "Served words"). A served line stands for a key only when the key is in the build and isn't held, the line has the
 * build's shape (a plain line for a plain line, exactly the build's plural forms), each form has the build's placeholders token
 * for token in any order, it has something to show, and it adds no hidden character, markup, address or phone number the
 * build's form doesn't have. Anything else keeps the build's own line, for that key alone.
 *
 * Python's `\s`, `\w` and `\d` are Unicode classes; Java's are ASCII and Android's are ICU's, so each is spelled out here as
 * Python reads it, and the app and the reference agree on every phone.
 */
object ServedWords {
  /** A line as app/strings writes it: a plain line, or a count's plural forms. */
  sealed interface Line {
    data class Plain(val text: String) : Line
    data class Count(val forms: Map<String, String>) : Line
  }

  /** Python's `\s`: what `str.isspace` takes. */
  private const val SPACE = """\x{09}-\x{0D}\x{1C}-\x{20}\x{85}\x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}"""

  /** Python's `\w`: a letter, a number or an underscore. */
  private const val WORD = """\p{L}\p{N}_"""

  /** Python's `\d`: a decimal digit of any script. */
  private const val DIGIT = """\p{Nd}"""

  private val PLACEHOLDER = Regex("""\{[^{}]*\}""")
  private val MARKUP =
    Regex("""\[[^\]]*\]\([^)]*\)|<[$SPACE]*/?[$SPACE]*[A-Za-z!][^>]*>?|&(?:[A-Za-z][A-Za-z0-9]*|#[0-9]+|#[xX][0-9A-Fa-f]+);""")
  private val EMAIL = Regex("""[^$SPACE@<>()\[\]]+@[^$SPACE@<>()\[\]]+\.[^$SPACE@<>()\[\]]+""")
  private val URL =
    Pattern.compile("""(?:[A-Za-z][A-Za-z0-9+.-]*://|www\.)[^$SPACE<>()\[\]]+""", Pattern.CASE_INSENSITIVE or Pattern.UNICODE_CASE).toRegex()
  private val DOMAIN = Regex("""(?<![$WORD@.-])(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,24}(?![$WORD@-])""")
  private val PHONE = Regex("""\+?$DIGIT(?:[$SPACE().-]*$DIGIT){6,}""")

  /** The held rules (`app/strings/held.json`): a feature's whole file, a prefix, or a key. */
  data class Held(val files: Set<String>, val prefixes: List<String>, val keys: Set<String>) {
    fun holds(key: String): Boolean =
      key.substringBefore('.') in files || prefixes.any { key.startsWith(it) } || key in keys
  }

  private fun space(c: Int): Boolean =
    c in 0x09..0x0D || c in 0x1C..0x20 || c == 0x85 || c == 0xA0 || c == 0x1680 || c in 0x2000..0x200A ||
      c == 0x2028 || c == 0x2029 || c == 0x202F || c == 0x205F || c == 0x3000

  /** A control, format or direction character, or a line or paragraph separator: what doesn't show as text. */
  private fun hiddenType(c: Int): Boolean = when (Character.getType(c).toByte()) {
    Character.CONTROL, Character.FORMAT, Character.LINE_SEPARATOR, Character.PARAGRAPH_SEPARATOR -> true
    else -> false
  }

  private fun hidden(text: String): Set<Int> = text.codePoints().toArray().filter(::hiddenType).toSet()

  private fun shows(text: String): Boolean = text.codePoints().anyMatch { !space(it) && !hiddenType(it) }

  private fun digits(text: String): String =
    buildString { text.codePoints().filter { Character.getType(it) == Character.DECIMAL_DIGIT_NUMBER.toInt() }.forEach { appendCodePoint(it) } }

  /** What in a line could take a person somewhere: its markup, web and e-mail addresses, domains and phone numbers. */
  private fun links(text: String): Set<String> {
    val found = HashSet<String>()
    MARKUP.findAll(text).mapTo(found) { it.value }
    URL.findAll(text).mapTo(found) { it.value }
    EMAIL.findAll(text).mapTo(found) { it.value }
    val bare = EMAIL.replace(URL.replace(text, " "), " ")
    DOMAIN.findAll(bare).mapTo(found) { it.value.lowercase(java.util.Locale.ROOT) }
    PHONE.findAll(bare).mapTo(found) { "tel:" + digits(it.value) }
    return found
  }

  /** Whether one served form may stand for the build's same form. */
  fun formUsable(built: String, served: String): Boolean =
    shows(served) &&
      PLACEHOLDER.findAll(served).map { it.value }.sorted().toList() == PLACEHOLDER.findAll(built).map { it.value }.sorted().toList() &&
      built.let(::hidden).containsAll(hidden(served)) &&
      links(built).containsAll(links(served))

  /** Whether the app shows [served] for a key whose own line is [built] (null: the key isn't in this build). */
  fun usable(built: Line?, served: Line?, held: Boolean = false): Boolean = when {
    built == null || held || served == null -> false
    built is Line.Count -> served is Line.Count && served.forms.keys == built.forms.keys &&
      built.forms.all { (form, text) -> formUsable(text, served.forms.getValue(form)) }
    built is Line.Plain -> served is Line.Plain && formUsable(built.text, served.text)
    else -> false
  }

  /**
   * A served line as tafs cloud sent it: a string, or an object of strings (a count's forms). Anything else, a form that isn't
   * a string included, is no line, and the build's own stays.
   */
  fun line(sent: kotlinx.serialization.json.JsonElement?): Line? = when (sent) {
    is kotlinx.serialization.json.JsonPrimitive -> if (sent.isString) Line.Plain(sent.content) else null
    is kotlinx.serialization.json.JsonObject -> {
      val forms = sent.mapValues { (_, v) -> (v as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content }
      if (forms.values.any { it == null }) null else Line.Count(forms.mapValues { it.value!! })
    }
    else -> null
  }
}
