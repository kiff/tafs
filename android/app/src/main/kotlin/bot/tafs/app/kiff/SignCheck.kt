package bot.tafs.app.kiff

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

/**
 * Shown = signed: the one check before the phone signs a body KIFF takes, as it is sent. An agent draft (`POST /v1/me/agent-drafts`)
 * and a batch of connections (`POST /v1/connections/batch`, connections only) are separate requests. Only KIFF's preview takes them
 * together (`POST /v1/connections/batch/preview`, or `POST /v1/me/agent-drafts/preview` for a draft alone), so the words the person
 * reads are KIFF's for that draft over those connections, from a preview this phone asked for with its own session.
 *
 * No Card's figures are held here: KIFF's rules stay KIFF's, and the phone holds the bytes to what was shown.
 * - **A draft:** its bytes are their own canonical JSON (RFC 8785, [Jcs]); it holds only a draft's keys; every Card in it came back
 *   worded by the preview, with lines; its KIFF digests are exactly the preview's (absent where the preview answered none); and its
 *   agent is the step's own.
 * - **Connections:** canonical bytes holding `connections` alone, each a name the step offers (once), at the step's own server as both
 *   `url` and `audience`, as the account's control server.
 * Anything else, a preview that failed, or bytes that aren't their own JCS: nothing is drawn and nothing is signed.
 */
object SignCheck {
  /** What the step itself says the bodies are for: the agent, the connection names it offers, and the one server they connect to. */
  data class Expected(val agent: String, val names: Set<String> = emptySet(), val server: String? = null)

  sealed interface Out {
    /** Sign these bytes; draw [lines], KIFF's words for each Card in the draft's order (none for connections alone). */
    data class Sign(val lines: List<List<String>>) : Out
    /** Nothing is drawn or signed; [why] names the condition that failed. */
    data class Refuse(val why: String) : Out
  }

  private val DRAFT_KEYS = setOf("agent_id", "label", "cards", "contract_digest", "openings_digest", "no_tools", "lines")
  private val CONNECTION_KEYS = setOf(
    "name", "tool", "url", "audience", "mode", "control", "idempotency_argument", "resource_argument", "replace", "title",
  )
  private val DIGESTS = listOf("openings_digest", "contract_digest")

  /** Checks [draft], the exact bytes to send, against [preview], KIFF's answer to this phone's own preview of them (null: it failed). */
  fun draft(draft: String, preview: JsonObject?, expected: Expected): Out {
    val d = canonical(draft) ?: return Out.Refuse("canonical")
    if (preview == null) return Out.Refuse("preview")
    if (!DRAFT_KEYS.containsAll(d.keys)) return Out.Refuse("keys")
    if (expected.agent.isBlank() || text(d["agent_id"]) != expected.agent) return Out.Refuse("agent")
    for (k in DIGESTS) if (text(d[k]).orEmpty() != text(preview[k]).orEmpty()) return Out.Refuse("digest")
    val cards = d["cards"] as? JsonArray ?: return Out.Refuse("unworded")
    if (cards.isEmpty()) return Out.Refuse("unworded")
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
    return Out.Sign(lines)
  }

  /** Checks [connections], the exact bytes of a batch to send: the step's own names, once each, at its one server. */
  fun connections(connections: String, expected: Expected): Out {
    val o = canonical(connections) ?: return Out.Refuse("canonical")
    if (o.keys != setOf("connections")) return Out.Refuse("keys")
    val list = o["connections"] as? JsonArray ?: return Out.Refuse("keys")
    val server = expected.server ?: return Out.Refuse("connection")
    if (list.isEmpty()) return Out.Refuse("connection")
    val seen = mutableSetOf<String>()
    for (e in list) {
      val c = e as? JsonObject ?: return Out.Refuse("connection")
      if (!CONNECTION_KEYS.containsAll(c.keys)) return Out.Refuse("keys")
      val name = text(c["name"]) ?: return Out.Refuse("connection")
      if (name !in expected.names || !seen.add(name)) return Out.Refuse("connection")
      if (text(c["url"]) != server || text(c["audience"]) != server) return Out.Refuse("connection")
      if ((c["control"] as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull != true) return Out.Refuse("connection")
    }
    return Out.Sign(emptyList())
  }

  /** [body] parsed, only when it is exactly its own canonical JSON object. */
  private fun canonical(body: String): JsonObject? {
    val parsed = runCatching { KiffClient.json.parseToJsonElement(body) }.getOrNull() as? JsonObject ?: return null
    return parsed.takeIf { runCatching { Jcs.canonical(it) }.getOrNull() == body }
  }

  private fun text(e: JsonElement?): String? = (e as? JsonPrimitive)?.takeIf { it.isString }?.content
}
