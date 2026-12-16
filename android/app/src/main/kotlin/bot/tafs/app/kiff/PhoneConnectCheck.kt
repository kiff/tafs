package bot.tafs.app.kiff

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.longOrNull

/** The line a taf's phone steps are for, as `phone_connect.line` names it: what the phone checks the batch and the Card against. */
data class PhoneLine(val number: String, val country: String, val type: String, val credits: Long)

/**
 * The check before a phone signs a taf's phone relay tools or its phone Card (`phone_connect`, docs/doors.md, "A line proposed,
 * signed and claimed"; vectors/phone-connect.json, which the other apps read too). tafs cloud decides what to offer; the phone
 * signs only what is no looser than the step's line says, and refuses anything else, with nothing signed. [base] is this app's
 * own tafs cloud address, never one read from the body.
 */
object PhoneConnectCheck {
  private val COMMON_KEYS = setOf("name", "url", "tool", "mode", "audience", "control", "idempotency_argument", "resource_argument")
  private val CLAIM_KEYS = COMMON_KEYS + setOf("amount_argument", "amount_unit")
  private val CARD_KEYS = setOf("id", "subject", "domain", "on_exceed", "hold_expiry", "grants", "aggregates")
  private const val CLAIM = "phone_number_claim"
  private const val RELEASE = "phone_number_release"

  /**
   * Whether `connect.body` holds only the account's phone relay tools, each once, in verify mode at [base]'s
   * `/v1/doors/phone/mcp` as its control server: the claim declaring its credits, the release declaring no amount.
   */
  fun connectOk(body: JsonElement?, base: String): Boolean {
    val url = base.trimEnd('/') + "/v1/doors/phone/mcp"
    val o = body as? JsonObject ?: return false
    if (o.keys != setOf("connections")) return false
    val list = o["connections"] as? JsonArray ?: return false
    if (list.isEmpty()) return false
    val seen = mutableSetOf<String>()
    for (e in list) {
      val c = e as? JsonObject ?: return false
      val tool = text(c["tool"]) ?: return false
      if ((tool != CLAIM && tool != RELEASE) || !seen.add(tool)) return false
      if (c.keys != (if (tool == CLAIM) CLAIM_KEYS else COMMON_KEYS)) return false
      if (text(c["name"]) != tool) return false
      if (text(c["url"]) != url || text(c["audience"]) != url) return false
      if (text(c["mode"]) != "verify" || text(c["idempotency_argument"]) != "op" || text(c["resource_argument"]) != "number") return false
      if (tool == CLAIM && (text(c["amount_argument"]) != "credits" || text(c["amount_unit"]) != "credits")) return false
      // KIFF connects a batch only as the account's own control server, which alone gets the gateway's control transport.
      if ((c["control"] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull != true) return false
    }
    return true
  }

  /**
   * Whether `card.body` is the taf's one phone Card and nothing looser: `phone-line-<taf>` for the taf's KIFF [agent], held for
   * the owner with a count of 0 a calendar day; the claim and the release, each opening money alone on exactly the [line]'s
   * number; the claim capped at the line's month in credits a call.
   */
  fun cardOk(body: JsonElement?, tafId: String, agent: String, line: PhoneLine): Boolean {
    val sfx = DoorSendCheck.suffix(tafId) ?: return false
    if (agent.isBlank() || line.number.isBlank() || line.credits <= 0) return false
    val o = body as? JsonObject ?: return false
    if (text(o["agent_id"]) != agent) return false
    if (!setOf("agent_id", "label", "cards").containsAll(o.keys)) return false
    o["label"]?.let { if (text(it) == null) return false }
    val card = (o["cards"] as? JsonArray)?.singleOrNull() as? JsonObject ?: return false
    if (!CARD_KEYS.containsAll(card.keys)) return false
    if (text(card["id"]) != "phone-line-$sfx") return false
    if (text(card["subject"]) != agent || text(card["domain"]) != "gateway" || text(card["on_exceed"]) != "owner") return false
    card["hold_expiry"]?.let { if (text(it) == null) return false }
    val agg = (card["aggregates"] as? JsonArray)?.singleOrNull() as? JsonObject ?: return false
    if (agg.keys != setOf("quantity", "limit", "window") || text(agg["quantity"]) != "count" || text(agg["window"]) != "calendar_day") return false
    if ((agg["limit"] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull != 0L) return false
    val grants = card["grants"] as? JsonArray ?: return false
    if (grants.size != 2) return false
    val seen = mutableSetOf<String>()
    for (e in grants) {
      val g = e as? JsonObject ?: return false
      val action = text(g["action"]) ?: return false
      if ((action != CLAIM && action != RELEASE) || !seen.add(action)) return false
      if (g.keys != (if (action == CLAIM) setOf("action", "opens", "resources", "per_action_max") else setOf("action", "opens", "resources"))) return false
      val opens = g["opens"] as? JsonArray ?: return false
      if (opens.size != 1 || (opens[0] as? JsonObject)?.let { it.keys == setOf("class") && text(it["class"]) == "money" } != true) return false
      val r = g["resources"] as? JsonObject ?: return false
      if (r.keys != setOf("parameter", "values") || text(r["parameter"]) != "number") return false
      val values = r["values"] as? JsonArray ?: return false
      if (values.size != 1 || text(values[0]) != line.number) return false
      if (action == CLAIM) {
        val cap = (g["per_action_max"] as? JsonArray)?.singleOrNull() as? JsonObject ?: return false
        if (cap.keys != setOf("quantity", "max") || text(cap["quantity"]) != "sum(credits)") return false
        if ((cap["max"] as? JsonPrimitive)?.takeIf { !it.isString }?.longOrNull != line.credits) return false
      }
    }
    return true
  }

  private fun text(e: JsonElement?): String? = (e as? JsonPrimitive)?.takeIf { it.isString && e !is JsonNull }?.content
}
