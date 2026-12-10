package bot.tafs.app.kiff

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull

/**
 * A taf's run result in its chat (docs/api.md, "A run's result"): what a run no person's
 * chat, agent or door started (an app's event, its timetable, Run now) found, as tafs cloud serves it in
 * `GET /v1/tafs/{id}/conversation`'s `results[]`. tafs cloud checks every result before it serves one (`result.ts`,
 * `checkedResult`: its kind, its caps, plain text only), so the phone reads what it's given and decides nothing about it. Every
 * word may be a stranger's (an email's sender): the card draws it as plain text, makes no link, loads nothing it names, and
 * nothing acts on it. `vectors/taf-result.json`'s `served` cases pin what this reads.
 */
data class TafResult(
  val kind: Kind,
  val title: String,
  val short: String,
  /** What "Want more?" reads; none when the taf wrote no more. */
  val more: String? = null,
  val text: String? = null,
  val fields: List<Pair<String, String>> = emptyList(),
  val items: List<String> = emptyList(),
  val columns: List<String> = emptyList(),
  val rows: List<List<String>> = emptyList(),
  /** For a file: the kind it was written as. */
  val of: Kind? = null,
  val file: ResultFile? = null,
) {
  /** A kind this app doesn't know draws its title and short line alone ([other]). */
  enum class Kind { summary, list, table, file, other }

  companion object {
    /** A result as tafs cloud serves it, or null when it can't be read: the run's plain answer then stands. */
    fun read(element: JsonElement?): TafResult? {
      val o = element as? JsonObject ?: return null
      val title = o.text("title")?.trim()?.ifEmpty { null } ?: return null
      val spoken = o["spoken"] as? JsonObject ?: return null
      val short = spoken.text("short")?.trim()?.ifEmpty { null } ?: return null
      val more = spoken.text("more")?.trim()?.ifEmpty { null }
      val kind = when (o.text("kind")) {
        "summary" -> Kind.summary
        "list" -> Kind.list
        "table" -> Kind.table
        "file" -> Kind.file
        null -> return null
        else -> return TafResult(Kind.other, title, short, more)
      }
      if (kind == Kind.file) {
        val f = o["file"] as? JsonObject ?: return null
        val id = f.text("id")?.ifEmpty { null } ?: return null
        val name = f.text("name")?.trim()?.ifEmpty { null } ?: return null
        val type = f.text("type") ?: return null
        val size = (f["size"] as? JsonPrimitive)?.longOrNull?.takeIf { it >= 0 } ?: return null
        val of = when (o.text("of")) { "summary" -> Kind.summary; "list" -> Kind.list; "table" -> Kind.table; else -> null }
        return TafResult(Kind.file, title, short, more, of = of, file = ResultFile(id, name, type, size))
      }
      val body = o["body"] as? JsonObject ?: JsonObject(emptyMap())
      return when (kind) {
        Kind.summary -> {
          val text = body.text("text")?.trim()?.ifEmpty { null }
          val fields = (body["fields"] as? JsonArray).orEmpty().mapNotNull { f ->
            val field = f as? JsonObject ?: return@mapNotNull null
            val label = field.text("label")?.trim()?.ifEmpty { null } ?: return@mapNotNull null
            label to (field.text("value")?.trim() ?: "")
          }
          if (text == null && fields.isEmpty()) null else TafResult(kind, title, short, more, text = text, fields = fields)
        }
        Kind.list -> {
          val items = (body["items"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.trim()?.ifEmpty { null } }
          if (items.isEmpty()) null else TafResult(kind, title, short, more, items = items)
        }
        Kind.table -> {
          val columns = (body["columns"] as? JsonArray).orEmpty().map { (it as? JsonPrimitive)?.contentOrNull?.trim() ?: "" }
          val rows = (body["rows"] as? JsonArray).orEmpty().mapNotNull { r -> (r as? JsonArray)?.map { (it as? JsonPrimitive)?.contentOrNull?.trim() ?: "" } }
          if (columns.isEmpty()) null else TafResult(kind, title, short, more, columns = columns, rows = rows)
        }
        else -> null
      }
    }

    private fun JsonObject.text(name: String): String? = (this[name] as? JsonPrimitive)?.takeIf { it.isString }?.content
  }
}

/** A long result's file, in Files for everyone on the account: opened through `GET /v1/files/{id}`. */
data class ResultFile(val id: String, val name: String, val type: String, val size: Long)

/**
 * One run's item in the taf's chat (tafs cloud's `ThreadResult`), keyed by `result.<run>` and replaced in place by its id as
 * the run goes on: working, waiting (on an app's event when [waitsOnApp], else on the person, as Needs you says), done or
 * stopped. With no [result], a done or stopped run carries its plain [answer], [answerCut] when tafs cloud cut it.
 */
data class RunResult(
  val id: String,
  val at: String,
  val session: String,
  val run: String,
  /** Where the run came from, in tafs cloud's words ("By Outlook · new email"). */
  val from: String,
  val state: State,
  val waitsOnApp: Boolean = false,
  val result: TafResult? = null,
  val answer: String? = null,
  val answerCut: Boolean = false,
  /**
   * The run's count from its record, in tafs cloud's words ("From the Record — done: 1 · waiting for you: 2"): drawn under the
   * card, never inside the taf's words, and read after them. None while the run works, or when it counted nothing.
   */
  val counted: String? = null,
) {
  enum class State { working, waiting, done, stopped }

  /**
   * Whether its card offers ▶ (read aloud): a result, on a run that isn't working, so a waiting, done or stopped run's result can
   * be read, and a plain answer never is (`vectors/taf-result.json`'s `read_aloud`).
   */
  val readsAloud: Boolean get() = result != null && state != State.working

  /** A done run that brought back neither a result nor an answer with words in it: it has nothing to show, so it draws no card. */
  val empty: Boolean get() = state == State.done && result == null && answer.isNullOrBlank()

  companion object {
    /** One of `results[]`, or null when the app can't read it: it's left out, never the thread with it. */
    fun read(element: JsonElement): RunResult? {
      val o = element as? JsonObject ?: return null
      fun text(name: String) = (o[name] as? JsonPrimitive)?.takeIf { it.isString }?.content
      val id = text("id")?.ifEmpty { null } ?: return null
      val at = text("at")?.takeIf { runCatching { java.time.Instant.parse(it) }.isSuccess } ?: return null
      val state = when (text("state")) {
        "working" -> State.working
        "waiting" -> State.waiting
        "done" -> State.done
        "stopped" -> State.stopped
        else -> return null
      }
      return RunResult(
        id = id, at = at, session = text("session") ?: "", run = text("run") ?: "", from = text("from")?.trim() ?: "", state = state,
        waitsOnApp = text("waits_on") == "app",
        result = TafResult.read(o["result"]),
        answer = text("answer")?.trim()?.ifEmpty { null },
        answerCut = (o["answer_cut"] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true,
        counted = text("counted")?.trim()?.ifEmpty { null },
      )
    }
  }
}
