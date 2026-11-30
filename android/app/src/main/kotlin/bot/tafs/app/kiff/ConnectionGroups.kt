package bot.tafs.app.kiff

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * Connections v2 (kiff/work design/connections-v2.md): Account › Connect apps as tafs cloud sends it, already grouped, ordered
 * and worded. The phone draws the list as it comes: it never groups, sorts or words a line itself. Behind [enabled] until tafs
 * cloud's `connect-apps` contract carries `groups` (design §7); the design's fixture stands in until then, the same one the
 * Mac's draft reads.
 */
object ConnectionGroups {
  /** Off until tafs cloud's `connect-apps` contract carries `groups` (design §7). */
  @Volatile var enabled = false

  /** One browser block: a taf's sites on one browser, with its identity line (design §3, §4). */
  data class Block(
    val taf: String,
    val tafName: String,
    val grantIds: List<String>,
    /** In the order to draw, a site that needs the person first (the server's order). */
    val sites: List<String>,
    val identityWords: String,
    val healthWords: String?,
    /** "Also used by Rae": a grant another taf's Card uses too (design §3), worded by tafs cloud. */
    val usedByWords: String?,
    val status: String,
    val statusWords: String,
    val ref: String?,
    /** A Setup tile's third line ("2 actions · …"), when the block is a taf's tile. */
    val actionsWords: String?,
  ) {
    val id: String get() = grantIds.joinToString(",") + "|" + taf
  }

  /** One app connection's row (design §3, Apps). */
  data class Row(
    val grantId: String,
    val titleWords: String,
    val identityWords: String,
    val usedByWords: String?,
    val status: String,
    val statusWords: String,
  ) {
    val id: String get() = grantId
  }

  /** A group: a browser's, with its blocks, or the apps', with their rows. */
  sealed interface Group {
    val id: String

    data class Browser(
      val way: String,
      val chrome: String?,
      val chromeName: String?,
      val ref: String?,
      val titleWords: String,
      val blocks: List<Block>,
    ) : Group {
      override val id: String get() = "browser|$way|${chrome.orEmpty()}|${ref.orEmpty()}"
    }

    data class Apps(val rows: List<Row>) : Group {
      override val id: String get() = "apps"
    }
  }

  /**
   * Why the list can't be drawn as sent: a group of a kind this app doesn't know, or a line's words missing. The page then says
   * it couldn't load, never a part of the list: a list drawn in part would show the owner fewer connections than they have.
   */
  class Unreadable(val why: String) : Exception(why)

  /** The `groups` of tafs cloud's answer, strictly: every group's kind known and every line's words present. */
  fun decode(text: String): List<Group> {
    val top = runCatching { Json.parseToJsonElement(text) }.getOrNull() as? JsonObject ?: throw Unreadable("not an object")
    val groups = top["groups"] as? JsonArray ?: throw Unreadable("no groups")
    return groups.mapIndexed { i, raw ->
      val g = raw as? JsonObject ?: throw Unreadable("group $i")
      try {
        when (val kind = g.text("kind")) {
          "browser" -> browser(g)
          "apps" -> Group.Apps(g.list("rows").map { row(it) })
          else -> throw Unreadable("a group of kind $kind")
        }
      } catch (e: Unreadable) {
        throw Unreadable("group $i: ${e.why}")
      }
    }
  }

  private fun browser(g: JsonObject): Group.Browser {
    val way = g.text("way")
    if (way != "chrome" && way != "cloud") throw Unreadable("way $way")
    return Group.Browser(way, g.maybe("chrome"), g.maybe("chrome_name"), g.maybe("ref"), g.words("title_words"), g.list("blocks").map { block(it) })
  }

  private fun block(e: JsonElement): Block {
    val o = e as? JsonObject ?: throw Unreadable("a block")
    return Block(
      taf = o.text("taf"), tafName = o.text("taf_name"), grantIds = o.texts("grant_ids"), sites = o.texts("sites"),
      identityWords = o.words("identity_words"), healthWords = o.maybe("health_words"), usedByWords = o.maybe("used_by_words"),
      status = o.text("status"), statusWords = o.words("status_words"), ref = o.maybe("ref"), actionsWords = o.maybe("actions_words"),
    )
  }

  private fun row(e: JsonElement): Row {
    val o = e as? JsonObject ?: throw Unreadable("a row")
    return Row(
      grantId = o.text("grant_id"), titleWords = o.words("title_words"), identityWords = o.words("identity_words"),
      usedByWords = o.maybe("used_by_words"), status = o.text("status"), statusWords = o.words("status_words"),
    )
  }

  /** A required text field. */
  private fun JsonObject.text(key: String): String =
    (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: throw Unreadable("no $key")

  /** A required line of words: text, and not empty. */
  private fun JsonObject.words(key: String): String = text(key).ifEmpty { throw Unreadable("empty $key") }

  /** An optional text field: null when missing or null, the text when it's text, unreadable when it's anything else. */
  private fun JsonObject.maybe(key: String): String? = when (val v = this[key]) {
    null, is JsonNull -> null
    is JsonPrimitive -> if (v.isString) v.content else throw Unreadable("$key isn't text")
    else -> throw Unreadable("$key isn't text")
  }

  private fun JsonObject.list(key: String): JsonArray = this[key] as? JsonArray ?: throw Unreadable("no $key")

  private fun JsonObject.texts(key: String): List<String> =
    list(key).map { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content ?: throw Unreadable("$key holds a non-text") }

  /** A block's sites as drawn (design §3): the first six in the server's order, then "and {count} more", which opens them in place. */
  const val SHOWN_SITES = 6

  fun cut(sites: List<String>, open: Boolean): Pair<List<String>, Int> =
    if (open || sites.size <= SHOWN_SITES) sites to 0 else sites.take(SHOWN_SITES) to sites.size - SHOWN_SITES

  /** Every block's and row's id, in the server's order. */
  fun ids(groups: List<Group>): List<String> = groups.flatMap { g ->
    when (g) {
      is Group.Browser -> g.blocks.map { it.id }
      is Group.Apps -> g.rows.map { it.id }
    }
  }

  /** Remove access, step by step (design §6): the sheet never assumes the outcome. The server's answer decides. */
  sealed interface Removal {
    /** The confirm sheet, with the server's `remove_words`. */
    data object Confirm : Removal
    /** After the fingerprint: buttons off, "Removing access…". */
    data object Removing : Removal
    /** The server said removed. [leftovers] is its words for what stayed (a tool KIFF kept, a vendor's revoke that failed). */
    data class Removed(val leftovers: String?) : Removal
    /** Refused or failed: the server's words and Try again. Nothing leaves the list. */
    data class Refused(val words: String) : Removal
    /** No answer by the deadline: "Checking whether access was removed…", and one plain read of the grant. */
    data object Checking : Removal
    /**
     * After that read the grant still reads connected: the removal may still be in flight, so "Not confirmed yet" and Try again,
     * never "wasn't removed". Its words are the app's own (`connect.v2.not_confirmed`), as on the Mac.
     */
    data object NotConfirmed : Removal
  }

  /** The deadline on the remove call (design §6): it starts once the approval is given and the call is sent. */
  const val REMOVE_DEADLINE_MS = 20_000L

  /** The server's answer to the remove call, as the design names it. */
  sealed interface RemoveAnswer {
    data class Removed(val leftovers: String?) : RemoveAnswer
    data class Refused(val words: String) : RemoveAnswer
    data object Unknown : RemoveAnswer
  }

  /** The next state from the remove call's answer, or from no answer by the deadline (null). */
  fun next(answer: RemoveAnswer?): Removal = when (answer) {
    is RemoveAnswer.Removed -> Removal.Removed(answer.leftovers)
    is RemoveAnswer.Refused -> Removal.Refused(answer.words)
    RemoveAnswer.Unknown, null -> Removal.Checking
  }

  /** After "checking", the one plain read of the grant: disconnected means removed; still connected is "not confirmed yet". */
  fun afterCheck(stillConnected: Boolean): Removal = if (stillConnected) Removal.NotConfirmed else Removal.Removed(null)
}
