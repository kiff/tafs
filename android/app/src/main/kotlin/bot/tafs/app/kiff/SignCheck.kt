package bot.tafs.app.kiff

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * Shown = signed, the one check before the phone signs a body KIFF takes: an agent draft (`POST /v1/me/agent-drafts`), or a batch
 * with its draft (`POST /v1/connections/batch`). The person reads KIFF's own words for these very bytes, from a preview this phone
 * asked KIFF for with its own session (`POST /v1/me/agent-drafts/preview`, `POST /v1/connections/batch/preview`), never words tafs
 * cloud relayed. So no Card's figures are held here: KIFF's rules (its validation, what widens, its classes) stay KIFF's, and the phone
 * holds the bytes to what was shown:
 * 1. the body is its own canonical JSON (RFC 8785, [Jcs]), so no other bytes hash to what was read;
 * 2. it holds only the keys of its kind, and every Card in it came back worded by the preview, with lines;
 * 3. its KIFF digests (`openings_digest`, `contract_digest`) are exactly the ones the phone's own preview answered, never ones tafs cloud
 *    put in, and absent where the preview answered none;
 * 4. its agent, and for a batch each connection's tool and server, are the step's own ([Expected]);
 * 5. a batch's `notice` is `{v, digest}` of the notice shown, recomputed here.
 * Anything else, a preview that failed, or bytes that aren't their own JCS: nothing is drawn and nothing is signed.
 */
object SignCheck {
  enum class Kind { DRAFT, BATCH }

  /** What the step itself says the body is for: the agent, the tools a batch may connect, and the one server they connect to. */
  data class Expected(val agent: String, val tools: Set<String> = emptySet(), val server: String? = null)

  sealed interface Out {
    /** Sign these bytes; draw [lines], KIFF's words for each Card in the body's order. */
    data class Sign(val lines: List<List<String>>) : Out
    /** Nothing is drawn or signed; [why] names the condition that failed. */
    data class Refuse(val why: String) : Out
  }

  private val BATCH_KEYS = setOf("connections", "draft", "notice")
  private val DRAFT_KEYS = setOf("agent_id", "label", "cards", "contract_digest", "openings_digest", "no_tools", "lines")
  private val DIGESTS = listOf("openings_digest", "contract_digest")

  /** Checks [body] against [preview], KIFF's answer to this phone's own preview of exactly [body]; null when that preview failed. */
  fun check(body: String, kind: Kind, preview: JsonObject?, expected: Expected, shownNotice: JsonObject?): Out {
    val parsed = runCatching { KiffClient.json.parseToJsonElement(body) }.getOrNull() as? JsonObject ?: return Out.Refuse("canonical")
    if (runCatching { Jcs.canonical(parsed) }.getOrNull() != body) return Out.Refuse("canonical")
    if (preview == null) return Out.Refuse("preview")
    val draft: JsonObject
    when (kind) {
      Kind.DRAFT -> draft = parsed
      Kind.BATCH -> {
        if (!BATCH_KEYS.containsAll(parsed.keys) || "draft" !in parsed.keys || "connections" !in parsed.keys) return Out.Refuse("keys")
        draft = parsed["draft"] as? JsonObject ?: return Out.Refuse("keys")
        if (!connectionsOk(parsed["connections"], expected)) return Out.Refuse("connection")
        if (!noticeOk(parsed["notice"], shownNotice)) return Out.Refuse("notice")
      }
    }
    if (!DRAFT_KEYS.containsAll(draft.keys)) return Out.Refuse("keys")
    if (text(draft["agent_id"]) != expected.agent || expected.agent.isBlank()) return Out.Refuse("agent")
    for (d in DIGESTS) if (text(draft[d]).orEmpty() != text(preview[d]).orEmpty()) return Out.Refuse("digest")
    val cards = draft["cards"] as? JsonArray ?: return Out.Refuse("unworded")
    val worded = (preview["cards"] as? JsonArray).orEmpty().mapNotNull { it as? JsonObject }.associateBy { text(it["id"]) }
    val lines = mutableListOf<List<String>>()
    for (c in cards) {
      val card = c as? JsonObject ?: return Out.Refuse("unworded")
      if (text(card["subject"])?.let { it != expected.agent } == true) return Out.Refuse("agent")
      val said = worded[text(card["id"]) ?: return Out.Refuse("unworded")] ?: return Out.Refuse("unworded")
      val words = (said["lines"] as? JsonArray).orEmpty().mapNotNull { text(it) }.filter { it.isNotBlank() }
      if (words.isEmpty()) return Out.Refuse("unworded")
      lines += words
    }
    if (cards.isEmpty()) return Out.Refuse("unworded")
    return Out.Sign(lines)
  }

  /** Each connection is one of the step's tools, named as itself, at the step's one server, which is also its audience. */
  private fun connectionsOk(e: JsonElement?, expected: Expected): Boolean {
    val list = e as? JsonArray ?: return false
    val server = expected.server ?: return list.isEmpty()
    return list.all { c ->
      val o = c as? JsonObject ?: return false
      val tool = text(o["tool"])
      tool != null && tool in expected.tools && text(o["name"]) == tool && text(o["url"]) == server && text(o["audience"]) == server
    }
  }

  /** The notice signed: exactly `{v, digest}` of the notice shown, its digest recomputed; with no notice shown, none in the body. */
  private fun noticeOk(e: JsonElement?, shown: JsonObject?): Boolean {
    if (shown == null) return e == null
    val signed = e as? JsonObject ?: return false
    val digest = noticeDigest(shown) ?: return false
    return signed == JsonObject(mapOf("v" to (shown["v"] ?: return false), "digest" to JsonPrimitive(digest)))
  }

  /** The SHA-256 of the canonical `{lang, text, v}` of a notice as shown, or null when it isn't one: text, text, and a whole number. */
  fun noticeDigest(notice: JsonObject): String? {
    if (notice.keys != setOf("lang", "text", "v")) return null
    if (listOf("lang", "text").any { (notice[it] as? JsonPrimitive)?.isString != true }) return null
    if ((notice["v"] as? JsonPrimitive)?.takeUnless { it.isString }?.content?.toLongOrNull() == null) return null
    return PlanqueClient.sha256Hex(Jcs.canonical(notice).toByteArray(Charsets.UTF_8))
  }

  private fun text(e: JsonElement?): String? = (e as? JsonPrimitive)?.takeIf { it.isString }?.content
}
