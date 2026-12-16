package bot.tafs.app.model

import bot.tafs.app.kiff.KiffMapping
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull

/**
 * The taf's running list beside its chat (docs/chat.md, "What I'm handling"): its open cases and its paused scheduled runs, as
 * tafs cloud serves them on the conversation read (`handling`, `more`). Served only while its switch is on, so an absent list
 * draws nothing. Every word is tafs cloud's (each row's `line`) or the app's own for the row's kind; nothing is worked out here
 * from a case's writer, subject or words. As the Mac's `Handling`.
 */
data class Handling(val rows: List<Row>, val more: Int) {
  enum class Kind { case, run }

  /** tafs cloud's state for an item, drawn only through its own [Row.line]; [other] is a state this app doesn't know yet. */
  enum class State { waitingOnYou, working, waitingOnThem, other }

  data class Row(
    /** The case's or the run's id, which opens it. */
    val item: String,
    val kind: Kind,
    val state: State,
    /** tafs cloud's words for the state ("Needs you"), drawn as served. */
    val line: String,
    /** When the item last moved, as served. */
    val since: String?,
    /** A case's door by its name in the person's language ("email"), as served: never on a run, never a writer's words. */
    val door: String?,
  )

  val isEmpty: Boolean get() = rows.isEmpty() && more == 0

  companion object {
    /**
     * The served list, read leniently: a row with no id, no line or a kind this app doesn't know is left out, and the rest
     * still draw; a list that isn't a list is none, never a failed chat. A door is read only on a case, and one that's blank
     * once its direction marks are gone is none.
     */
    fun read(handling: JsonElement?, more: JsonElement?): Handling? {
      val list = handling as? JsonArray ?: return null
      val rows = list.mapNotNull { (it as? JsonObject)?.let(::row) }
      val count = (more as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull?.coerceAtLeast(0) ?: 0
      return Handling(rows, count)
    }

    internal fun text(o: JsonObject, key: String): String? =
      (o[key] as? JsonPrimitive)?.takeIf { it.isString }?.content?.let(KiffMapping::visible)?.trim()?.takeIf { it.isNotEmpty() }

    /** One served row, read as the chat's list reads it; null when it can't be. The full page reads its rows the same way. */
    internal fun row(o: JsonObject): Row? {
      val item = text(o, "item") ?: return null
      val line = text(o, "line") ?: return null
      val kind = when (text(o, "kind")) {
        "case" -> Kind.case
        "run" -> Kind.run
        else -> return null
      }
      val state = when (text(o, "state")) {
        "waiting_on_you" -> State.waitingOnYou
        "working" -> State.working
        "waiting_on_them" -> State.waitingOnThem
        else -> State.other
      }
      return Row(item, kind, state, line, text(o, "since"), if (kind == Kind.case) text(o, "door") else null)
    }

    /** What names a row, in the account's own words: a case's door ("From email"), or a run's plain word. */
    fun name(row: Row): String? = when (row.kind) {
      Kind.case -> row.door?.let { Words.Chat.Handling.caseFrom(it) }
      Kind.run -> Words.Chat.Handling.run
    }
  }
}
