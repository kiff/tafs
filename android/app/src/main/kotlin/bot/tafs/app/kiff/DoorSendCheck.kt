package bot.tafs.app.kiff

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.longOrNull

/**
 * The check before a phone signs a taf's door tools or their Cards (`send_connect`, docs/doors.md, "Connecting them";
 * vectors/door-send-connect.json, which the other apps read too). tafs cloud decides what to offer; the phone signs only what
 * is no looser than the step's words say, and refuses anything else, with nothing signed. [base] is this app's own tafs cloud
 * address, never one read from the body.
 */
object DoorSendCheck {
  val CONNECTION_KEYS = setOf("name", "url", "tool", "mode", "audience", "control", "idempotency_argument", "resource_argument")
  private val TOOLS = setOf("door_answer", "door_send")
  private const val SCOPE_MAX = 100

  /** The taf's id as its door tools are named: without `taf-`, lowercase, letters and digits, at most 40. Null when it can't be. */
  fun suffix(tafId: String): String? =
    tafId.removePrefix("taf-").lowercase().takeIf { it.isNotEmpty() && it.length <= 40 && it.all { c -> c in 'a'..'z' || c in '0'..'9' } }

  /** Whether `connect.body` holds only the taf's door tools, each in verify mode at [base]'s `/v1/doors/mcp` as its control server, each once. */
  fun connectOk(body: JsonElement?, base: String, tafId: String): Boolean {
    val sfx = suffix(tafId) ?: return false
    val url = base.trimEnd('/') + "/v1/doors/mcp"
    val o = body as? JsonObject ?: return false
    if (o.keys != setOf("connections")) return false
    val list = o["connections"] as? JsonArray ?: return false
    if (list.isEmpty()) return false
    val seen = mutableSetOf<String>()
    for (e in list) {
      val c = e as? JsonObject ?: return false
      if (c.keys != CONNECTION_KEYS) return false
      val tool = text(c["tool"]) ?: return false
      if (tool !in TOOLS || !seen.add(tool)) return false
      if (text(c["name"]) != "${tool}_$sfx") return false
      if (text(c["url"]) != url || text(c["audience"]) != url) return false
      if (text(c["mode"]) != "verify" || text(c["idempotency_argument"]) != "op" || text(c["resource_argument"]) != "to") return false
      // KIFF connects a batch only as the account's own control server, which alone gets the gateway's control transport.
      if ((c["control"] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull != true) return false
    }
    return true
  }

  /**
   * The daily count of the draft's door_answer Card (its one aggregate's `limit`), for the step's rule; null when the draft has no
   * door_answer Card, or its count doesn't read as a whole number of 0 or more. Read for the words only: what's signed is held by
   * [SignCheck.draft].
   */
  fun answerLimit(body: JsonElement?): Long? {
    val cards = (body as? JsonObject)?.get("cards") as? JsonArray ?: return null
    val answers = cards.mapNotNull { e ->
      val card = e as? JsonObject ?: return@mapNotNull null
      val action = ((card["grants"] as? JsonArray)?.singleOrNull() as? JsonObject)?.let { text(it["action"]) } ?: return@mapNotNull null
      if (!action.startsWith("door_answer_")) return@mapNotNull null
      val agg = (card["aggregates"] as? JsonArray)?.singleOrNull() as? JsonObject ?: return null
      (agg["limit"] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull?.takeIf { it >= 0 } ?: return null
    }
    return answers.singleOrNull()
  }

  private fun text(e: JsonElement?): String? = (e as? JsonPrimitive)?.takeIf { it.isString && e !is JsonNull }?.content
}
