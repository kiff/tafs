package bot.tafs.app.kiff

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull

/**
 * tafs cloud's item Cards (runtime/src/cloud/items-mcp.ts, ITEM_CARDS): what lets a taf keep its items in Activity. A taf with
 * no app may carry these and only these, and its approval signs them with the fingerprint. So before it offers Approve, the
 * phone reads KIFF's draft itself, as KIFF sent it, and checks every Card is one of them, exactly: never on tafs cloud's word
 * alone (its `signs.card` is the other of the two checks). It is tafs cloud's `itemCardsRefusal`, read on this phone.
 */
object ItemCards {
  private class ItemCard(val id: String, val actions: Set<String>, val limit: Long)

  private val CARDS = listOf(
    ItemCard("items-write", setOf("tafs_create_item", "tafs_update_item"), 500),
    ItemCard("items-read", setOf("tafs_list_items", "tafs_read_item"), 2000),
  )

  /** The keys an item Card may have as KIFF shows it: its terms, the draft's agent and domain, KIFF's lines and a revision's. */
  private val CARD_KEYS = setOf("id", "on_exceed", "grants", "aggregates", "subject", "domain", "lines", "revises", "current", "unchanged")

  /** A grant names its action, and KIFF adds its tool's title: words, never authority. Nothing else. */
  private val GRANT_KEYS = setOf("action", "title")

  /** The one daily count, and KIFF's words about it. */
  private val COUNT_KEYS = setOf("quantity", "limit", "window", "quantity_of", "unit", "scale", "pending_text")

  /**
   * Whether every one of a no-app draft's Cards ([cards], KIFF's draft view as it came, for [agent]) is one of tafs cloud's item
   * Cards exactly, each at most once. Anything else, or anything not read, is false: the card then offers no Approve.
   */
  fun only(cards: JsonArray?, agent: String): Boolean = refusal(cards, agent) == null

  /**
   * Which check refused them, for the diagnostics line, or none when [only] holds. The names and their order are the iPhone's
   * (ios/Tafs/KIFF/ItemCards.swift), so one search of the logs finds a refusal on either phone.
   */
  fun refusal(cards: JsonArray?, agent: String): String? {
    if (cards == null || cards.isEmpty()) return "no_cards"
    if (agent.isBlank()) return "no_agent"
    val seen = mutableSetOf<String>()
    for (raw in cards) {
      val card = raw as? JsonObject ?: return "card_not_object"
      val want = CARDS.firstOrNull { it.id == card.text("id") || "$agent-${it.id}" == card.text("id") } ?: return "not_an_item_card"
      if (!seen.add(want.id)) return "item_card_twice"
      exact(card, want, agent)?.let { return it }
    }
    return null
  }

  private fun exact(card: JsonObject, want: ItemCard, agent: String): String? {
    if (!card.keys.all { it in CARD_KEYS }) return "card_key"
    // A revision shows the Card it revises under its own id, with the Card in force (`current`) and KIFF's `unchanged`.
    if ("revises" in card && card.text("revises") != card.text("id")) return "revises_other"
    if ("unchanged" in card && (card["unchanged"] as? JsonPrimitive)?.booleanOrNull == null) return "unchanged_not_bool"
    // The draft's own agent or none, and the gateway's domain or none (KIFF fills them).
    if ("subject" in card && card.text("subject") != agent) return "subject"
    if ("domain" in card && card.text("domain") != "gateway") return "domain"
    if (card.text("on_exceed") != "refuse") return "on_exceed"
    val grants = card["grants"] as? JsonArray ?: return "grants"
    val actions = mutableListOf<String>()
    for (g in grants) {
      val grant = g as? JsonObject ?: return "grant_key"
      if (!grant.keys.all { it in GRANT_KEYS }) return "grant_key"
      actions += grant.text("action") ?: return "grant_key"
    }
    if (actions.size != want.actions.size || actions.toSet() != want.actions) return "actions"
    val counts = card["aggregates"] as? JsonArray ?: return "aggregates"
    if (counts.size != 1) return "aggregates"
    val count = counts[0] as? JsonObject ?: return "aggregates"
    if (!count.keys.all { it in COUNT_KEYS }) return "count_key"
    val right = count.text("quantity") == "count" && (count["limit"] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull == want.limit &&
      count.text("window") == "calendar_day"
    return if (right) null else "count"
  }

  private fun JsonObject.text(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull

}
