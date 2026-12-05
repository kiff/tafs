package bot.tafs.app.kiff

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

/**
 * A held mail send as it will leave (docs/approvals.md, "A held mail send"): KIFF's `mail` on a held call, built from the call's own
 * arguments, never from the taf's account of it. The card draws it in place of the reason's lines; Send is Approve once, and Change
 * refuses it with the person's own words ([changeNote]).
 *
 * Read whole or not at all ([read]): a missing To, a part of the wrong shape, a file with no name or no file, or any field this build
 * doesn't name leaves it null, and the card draws `reason_text` as before. A part that is here is never guessed at.
 */
@Serializable
data class HeldMail(
  val to: List<String>,
  val cc: List<String> = emptyList(),
  val bcc: List<String> = emptyList(),
  val from: String? = null,
  val subject: String? = null,
  /** The body with its line breaks, the disclosure line in it. */
  val body: String = "",
  /** The body is HTML: shown as written, never rendered. */
  val html: Boolean = false,
  val files: List<File> = emptyList(),
  /** The mailbox's signature is added below. */
  val signature: Boolean = false,
  /** It answers in an existing conversation. */
  val reply: Boolean = false,
  /** It saves a draft and sends nothing. */
  val draft: Boolean = false,
) {
  /**
   * A file in the call: [name] is the taf's own label for it, never read from the file; [file] (KIFF's `s3key`) is the file the
   * mail app actually attaches. Both are drawn, and the name always as the taf's.
   */
  @Serializable
  data class File(val name: String, val file: String, val mimetype: String? = null, val size: String? = null)

  companion object {
    private val FIELDS = setOf("to", "cc", "bcc", "from", "subject", "body", "format", "attachments", "signature", "reply", "draft")
    private val FILE_FIELDS = setOf("name", "s3key", "mimetype", "size")

    /** The longest note Change sends, in code points, as KIFF counts it. */
    const val NOTE_MAX = 280

    /** KIFF's `mail`, or null when any of it can't be read. */
    fun read(element: JsonElement?): HeldMail? {
      val o = element as? JsonObject ?: return null
      if (o.keys.any { it !in FIELDS }) return null
      val to = addresses(o["to"]) ?: return null
      if (to.isEmpty()) return null
      val cc = if ("cc" in o) addresses(o["cc"]) ?: return null else emptyList()
      val bcc = if ("bcc" in o) addresses(o["bcc"]) ?: return null else emptyList()
      val from = if ("from" in o) line(o["from"]) ?: return null else null
      val subject = if ("subject" in o) text(o["subject"])?.let(KiffMapping::visible) ?: return null else null
      val body = if ("body" in o) text(o["body"])?.let(KiffMapping::visibleLines) ?: return null else ""
      val html = when (text(o["format"])) {
        "text" -> false
        "html" -> true
        else -> return null
      }
      val files = if ("attachments" in o) files(o["attachments"]) ?: return null else emptyList()
      val signature = flag(o, "signature") ?: return null
      val reply = flag(o, "reply") ?: return null
      val draft = flag(o, "draft") ?: return null
      return HeldMail(to, cc, bcc, from, subject, body, html, files, signature, reply, draft)
    }

    /**
     * The person's words for Change, as KIFF takes a refusal's `note`, the same rule as the iPhone's: control characters but a
     * newline are dropped (a tab too), and so are the bidi embeddings, overrides and isolates (U+202A-202E, U+2066-2069), which can
     * show the words in another order than the one signed, and the tag characters (U+E0000-E007F), which draw as nothing but read
     * as letters. Every other character stays, ZWNJ, ZWJ, LRM and RLM included. Then trimmed. Null when nothing is left or it's
     * longer than [NOTE_MAX] code points. What comes back is exactly what is shown, counted, signed and sent.
     */
    fun changeNote(raw: String): String? {
      val note = cleanNote(raw)
      return note.takeIf { it.isNotEmpty() && it.codePointCount(0, it.length) <= NOTE_MAX }
    }

    /** Whether [raw], once cleaned as [changeNote] cleans it, is longer than KIFF takes. */
    fun noteTooLong(raw: String): Boolean = cleanNote(raw).let { it.codePointCount(0, it.length) > NOTE_MAX }

    private fun dropped(c: Int): Boolean =
      (c != '\n'.code && Character.getType(c) == Character.CONTROL.toInt()) || c in 0x202A..0x202E || c in 0x2066..0x2069 || c in 0xE0000..0xE007F

    private fun cleanNote(raw: String): String {
      val kept = StringBuilder()
      raw.codePoints().forEach { if (!dropped(it)) kept.appendCodePoint(it) }
      return kept.toString().trim()
    }

    private fun text(e: JsonElement?): String? = (e as? JsonPrimitive)?.takeIf { it.isString }?.content

    private fun line(e: JsonElement?): String? = text(e)?.let(KiffMapping::visible)?.takeIf { it.isNotBlank() }

    private fun addresses(e: JsonElement?): List<String>? {
      val list = e as? JsonArray ?: return null
      return list.map { line(it) ?: return null }
    }

    private fun flag(o: JsonObject, key: String): Boolean? {
      val e = o[key] ?: return false
      return (e as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull
    }

    private fun files(e: JsonElement?): List<File>? {
      val list = e as? JsonArray ?: return null
      return list.map { item ->
        val f = item as? JsonObject ?: return null
        if (f.keys.any { it !in FILE_FIELDS }) return null
        val name = line(f["name"]) ?: return null
        val file = line(f["s3key"]) ?: return null
        val mimetype = if ("mimetype" in f) line(f["mimetype"]) ?: return null else null
        // KIFF writes the size as the call's text ("2048"); a bare number reads the same. Digits only, so never negative.
        val size = if ("size" in f) (f["size"] as? JsonPrimitive)?.content?.takeIf { it.isNotEmpty() && it.all(Char::isDigit) } ?: return null else null
        File(name, file, mimetype, size)
      }
    }
  }
}
