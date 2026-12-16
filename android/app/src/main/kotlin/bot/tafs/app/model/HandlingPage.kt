package bot.tafs.app.model

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull

/**
 * The running list's full page (docs/chat.md, "What I'm handling"): tafs cloud's
 * groups in its order (Needs you, Today, This week, Earlier), each with its title as served, each row with what it opens, and
 * the cursor of the next page (`GET /v1/tafs/{id}/handling`). The app works out no group and no date: it draws what's served.
 */
data class HandlingPage(val groups: List<Group>, val next: String?) {
  data class Group(val group: String, val title: String, val items: List<Item>)

  /**
   * A row as the chat's list reads it, what a tap on it opens (null opens nothing: a target this build doesn't know), and its
   * handle when tafs cloud serves one ("Case 12", the support frames' row title); none, and the row's own words stand in.
   */
  data class Item(val row: Handling.Row, val open: Open?, val handle: String? = null)

  /**
   * What a row opens: a case on the taf's Activity, the taf's Activity at a run, or Needs you for a run waiting on the person
   * (where its answer is; [hold] is KIFF's id for the held call it waits on, when tafs cloud names one).
   */
  sealed interface Open {
    data class Case(val taf: String, val case: String) : Open
    data class Activity(val taf: String, val run: String) : Open
    data class NeedsYou(val taf: String, val run: String, val hold: String?) : Open
  }

  /**
   * The chat's one line (`handling_count`): how many items are open and how many need the person, and tafs cloud's words for
   * it when it sends them ([line]). Nothing open is no line.
   */
  data class Count(val open: Int, val needYou: Int, val line: String?) {
    companion object {
      fun read(e: JsonElement?): Count? {
        val o = e as? JsonObject ?: return null
        val open = number(o["open"]) ?: return null
        if (open <= 0) return null
        val needYou = number(o["need_you"]) ?: 0
        // More needing the person than are open doesn't add up: no line, as on the iPhone and the Mac.
        if (needYou > open) return null
        return Count(open, needYou, Handling.text(o, "line"))
      }
    }
  }

  companion object {
    /** A page, read leniently: a group with no id or title, or no row left, isn't drawn; a row is read as the chat's are. */
    fun read(e: JsonElement?): HandlingPage? {
      val o = e as? JsonObject ?: return null
      val groups = o["groups"] as? JsonArray ?: return null
      return HandlingPage(groups.mapNotNull { (it as? JsonObject)?.let(::group) }, Handling.text(o, "next"))
    }

    private fun group(o: JsonObject): Group? {
      val id = Handling.text(o, "group") ?: return null
      val title = Handling.text(o, "title") ?: return null
      val items = (o["items"] as? JsonArray).orEmpty().mapNotNull { r -> (r as? JsonObject)?.let { Handling.row(it)?.let { row -> Item(row, open(it["open"]), Handling.text(it, "handle")) } } }
      return Group(id, title, items).takeIf { items.isNotEmpty() }
    }

    private fun open(e: JsonElement?): Open? {
      val o = e as? JsonObject ?: return null
      val taf = Handling.text(o, "taf") ?: return null
      return when (Handling.text(o, "screen")) {
        "case" -> Handling.text(o, "case")?.let { Open.Case(taf, it) }
        "activity" -> Handling.text(o, "run")?.let { Open.Activity(taf, it) }
        "needs_you" -> Handling.text(o, "run")?.let { Open.NeedsYou(taf, it, Handling.text(o, "hold")) }
        else -> null
      }
    }

    private fun number(e: JsonElement?): Int? = (e as? JsonPrimitive)?.takeIf { !it.isString }?.intOrNull?.coerceAtLeast(0)

    /**
     * Pages read so far, as one: groups in the order first seen, each item once, where it's newest (an item that moved since the
     * last read can come on two pages), and a group left empty isn't drawn. The cursor is the last page's.
     */
    fun join(pages: List<HandlingPage>): HandlingPage {
      val newest = HashMap<String, Pair<Int, String>>()
      pages.forEachIndexed { p, page ->
        page.groups.forEach { g ->
          g.items.forEach { i ->
            val since = i.row.since.orEmpty()
            val seen = newest[i.row.item]
            if (seen == null || since > seen.second || (since == seen.second && p >= seen.first)) newest[i.row.item] = p to since
          }
        }
      }
      val order = LinkedHashMap<String, Pair<String, MutableList<Item>>>()
      pages.forEachIndexed { p, page ->
        page.groups.forEach { g ->
          val slot = order.getOrPut(g.group) { g.title to mutableListOf() }
          g.items.forEach { i -> if (newest[i.row.item]?.first == p && slot.second.none { it.row.item == i.row.item }) slot.second += i }
        }
      }
      return HandlingPage(order.map { (id, v) -> Group(id, v.first, v.second) }.filter { it.items.isNotEmpty() }, pages.lastOrNull()?.next)
    }
  }
}
