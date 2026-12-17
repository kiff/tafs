package bot.tafs.app.kiff

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.longOrNull

/**
 * The check before a phone signs a taf's phone relay tools or its phone Card (`phone_connect`, docs/doors.md, "A line proposed,
 * signed and claimed"; vectors/phone-connect.json, which the other apps read too). tafs cloud decides what to offer; the phone
 * signs only what is no looser than the step's line says, and refuses anything else, with nothing signed. [base] is this app's
 * own tafs cloud address, never one read from the body.
 */
object PhoneConnectCheck {
  private val COMMON_KEYS = setOf("name", "url", "tool", "mode", "audience", "control", "idempotency_argument", "resource_argument")
  private val CLAIM_KEYS = COMMON_KEYS + setOf("amount_argument", "amount_unit")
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

  private fun text(e: JsonElement?): String? = (e as? JsonPrimitive)?.takeIf { it.isString && e !is JsonNull }?.content
}
