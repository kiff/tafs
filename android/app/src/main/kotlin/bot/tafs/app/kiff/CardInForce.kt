package bot.tafs.app.kiff

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull

/**
 * What a taf may do by all its Cards in force, as KIFF says it (`GET /v1/me/agents/{agent}/card-lines?include=use`): its lines by
 * group, what's left of each limit, and its own sentences on the whole. The app draws each as it came and works out none: a sentence
 * that KIFF didn't send isn't there to draw, and an empty group never reads as "nothing".
 */
data class CardInForce(
  val groups: List<Group> = emptyList(),
  /** "Nothing asks you first." as KIFF words it for these Cards; null where it doesn't say so. */
  val asksNone: String? = null,
  /** "In its apps it only reads…", which stands by itself, whatever asks. */
  val onlyReads: String? = null,
  val left: List<Left> = emptyList(),
  /** Why there are no lines, in KIFF's words: drawn alone. */
  val unread: String? = null,
  /**
   * The lines KIFF folds, word for word, drawn under Details at the tab's foot and nowhere else ([of]): KIFF's own stop beside a
   * limit of its person's, as on the card before the yes. None where every line is folded: then none is.
   */
  val details: List<String> = emptyList(),
  /** This phone couldn't read KIFF's answer, and has none from before to draw: the tab says so, with Try again. */
  val failed: Boolean = false,
) {
  data class Group(val id: String, val heading: String, val lines: List<Line>)

  /** [term] is a line on a limit or a wait, beside those that say what its calls do. */
  data class Line(val words: String, val term: Boolean = false)

  /** What's left of a limit, in words, of what it is, and how much of it that is, 0 to 1: none where KIFF couldn't read its use. */
  data class Left(val words: String, val of: String?, val share: Float?)

  fun lines(group: String): List<Line> = groups.firstOrNull { it.id == group }?.lines.orEmpty()

  companion object {
    /**
     * KIFF's answer, or null where there's nothing in it this build can draw whole: a KIFF from before, a taf with no Card, or a line
     * that's blank or in a group it doesn't know. The tab is then as it was, never with a line missing.
     */
    fun of(answer: JsonObject): CardInForce? {
      words(answer["unread_words"])?.takeIf { answer["unread"] != null }?.let { return CardInForce(unread = it) }
      val lines = (answer["category_lines"] as? JsonArray)?.takeIf { it.isNotEmpty() } ?: return null
      val all = lines.map { e ->
        val o = e as? JsonObject ?: return null
        val group = text(o["group"])?.takeIf { it in DraftLine.GROUPS } ?: return null
        val heading = words(o["group_words"]) ?: DraftLine.heading(group) ?: return null
        val said = words(o["words"]) ?: return null
        // Anything but true keeps a line where it stands.
        val folded = (o["folded"] as? JsonPrimitive)?.let { !it.isString && it.content == "true" } == true
        Triple(group, heading, Line(said, term = text(o["category"]) == "limit")) to folded
      }
      // As the card before the yes (DraftLine.layout): what KIFF folds goes under Details, unless every line is folded.
      val folds = all.any { !it.second }
      val read = all.filter { !folds || !it.second }.map { it.first }
      return CardInForce(
        groups = DraftLine.GROUPS.mapNotNull { g -> read.filter { it.first == g }.takeIf { it.isNotEmpty() }?.let { of -> Group(g, of.first().second, of.map { it.third }) } },
        details = if (folds) all.filter { it.second }.map { it.first.third.words } else emptyList(),
        asksNone = words(answer["asks_none"]),
        onlyReads = words(answer["only_reads"]),
        left = (answer["limits"] as? JsonArray).orEmpty().mapNotNull { left(it) },
      )
    }

    private fun left(e: JsonElement): Left? {
      val o = e as? JsonObject ?: return null
      val said = words(o["left_words"]) ?: return null
      val most = number(o["limit"])
      val now = number(o["remaining"])
      val share = if (text(o["status"]) == "ok" && most != null && now != null && most > 0) (now / most).coerceIn(0.0, 1.0).toFloat() else null
      return Left(said, words(o["of_words"]), share)
    }

    private fun text(e: JsonElement?): String? = (e as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull

    private fun number(e: JsonElement?): Double? = (e as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull

    /** Words as every signing screen reads KIFF's: no direction characters, and none that draw nothing. */
    private fun words(e: JsonElement?): String? = text(e)?.takeIf(KiffMapping::shows)?.let(KiffMapping::visible)
  }
}
