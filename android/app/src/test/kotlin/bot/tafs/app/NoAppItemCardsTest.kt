package bot.tafs.app

import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupComponent
import java.io.File
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * A taf with no app may carry tafs cloud's two item Cards and nothing else, and its approval signs them with the fingerprint.
 * The phone checks them itself on KIFF's draft as KIFF sent it, against the terms the app holds: never on tafs cloud's word.
 * Fed KIFF's real view (runtime/test/fixtures/kiff-item-draft-view.json); every change below is one field of it.
 */
class NoAppItemCardsTest {
  private val view = KiffClient.json.parseToJsonElement(File("../../runtime/test/fixtures/kiff-item-draft-view.json").readText()).jsonObject
  private val agent = (view["agent_id"] as JsonPrimitive).content
  private val draftId = (view["id"] as JsonPrimitive).content
  private val version = (view["version"] as JsonPrimitive).content

  /** tafs cloud's no-app card for that draft, marked as signing its Cards, with its checked words at the draft's version. */
  private val card = KiffClient.json.decodeFromString<SetupComponent>("""{"type":"approval","id":"a1","title":"Set up Kettle cleaning reminder"}""").copy(
    grant = null, draft = draftId,
    signsRead = KiffClient.json.parseToJsonElement("""{"card":true,"takes":"fingerprint"}"""),
    text = "No app is connected. It keeps its items in your Activity. Approve to set it up.",
    draftVersion = version,
  )

  /** KIFF's draft, read as the phone reads it ([KiffClient.draft]): the typed draft, and its Cards as sent. */
  private fun read(body: JsonObject): AgentDraft {
    val transport = FakeTransport()
    transport.answer("GET /v1/me/agent-drafts/$draftId", 200, body.toString())
    return runBlocking { KiffClient(transport, token = "tok").also { it.tenant = "t_01" }.draft(draftId) }
  }

  /** What the card offers for that draft: a draft KIFF's answer doesn't read as (a field of the wrong kind) is never read, so nothing. */
  private fun offered(body: JsonObject) = bot.tafs.app.views.noAppOffered(card, runCatching { read(body) }.getOrNull())

  private fun JsonObject.with(key: String, value: JsonElement?) =
    JsonObject(if (value == null) this - key else this + (key to value))

  /** The view with Card [i] changed by [change]. */
  private fun card(i: Int, change: (JsonObject) -> JsonObject): JsonObject {
    val cards = view["cards"]!!.jsonArray
    return view.with("cards", JsonArray(cards.mapIndexed { n, c -> if (n == i) change(c.jsonObject) else c }))
  }

  private fun JsonObject.grants(change: (List<JsonObject>) -> List<JsonElement>) = with("grants", JsonArray(change(this["grants"]!!.jsonArray.map { it.jsonObject })))
  private fun JsonObject.count(change: (JsonObject) -> JsonObject) = with("aggregates", JsonArray(listOf(change(this["aggregates"]!!.jsonArray[0].jsonObject))))

  @Test fun kiffsRealDraftWithTheTwoItemCardsIsApprovable() {
    val words = offered(view)
    assertNotNull("KIFF's own view of the two item Cards", words)
    assertEquals(version, words!!.draftVersion)
    // One of them alone is too, and so is each under the draft's own agent's name (a second item taf's Cards).
    assertNotNull(offered(view.with("cards", JsonArray(listOf(view["cards"]!!.jsonArray[0])))))
    assertNotNull(offered(card(0) { it.with("id", JsonPrimitive("$agent-items-write")) }))
    // KIFF's words for a revision of the agent's own Card, which grant nothing.
    assertNotNull(offered(card(1) { it.with("revises", JsonPrimitive("items-read")).with("unchanged", JsonPrimitive(true)).with("current", it) }))
    // No subject, or the gateway's domain: KIFF fills them.
    assertNotNull(offered(card(0) { it.with("subject", null).with("domain", JsonPrimitive("gateway")) }))
  }

  @Test fun everyCardTermThatWidensItIsRefused() {
    val refused = mapOf(
      "the limit raised by 1" to card(0) { c -> c.count { it.with("limit", JsonPrimitive(501)) } },
      "the read Card's limit raised by 1" to card(1) { c -> c.count { it.with("limit", JsonPrimitive(2001)) } },
      "a limit written as text" to card(0) { c -> c.count { it.with("limit", JsonPrimitive("500")) } },
      "the window changed" to card(0) { c -> c.count { it.with("window", JsonPrimitive("calendar_month")) } },
      "a sum instead of a count" to card(0) { c -> c.count { it.with("quantity", JsonPrimitive("amount")) } },
      "a key on the count" to card(0) { c -> c.count { it.with("per", JsonPrimitive("taf")) } },
      "on_exceed hold" to card(0) { it.with("on_exceed", JsonPrimitive("owner")) },
      "on_exceed missing" to card(0) { it.with("on_exceed", null) },
      "a hold_expiry" to card(0) { it.with("hold_expiry", JsonPrimitive("24h")) },
      "a second aggregate" to card(0) { it.with("aggregates", JsonArray(it["aggregates"]!!.jsonArray + it["aggregates"]!!.jsonArray[0])) },
      "no aggregate" to card(0) { it.with("aggregates", JsonArray(emptyList())) },
      "the write actions on items-read" to card(1) { c ->
        c.grants { listOf(buildJsonObject { put("action", JsonPrimitive("tafs_create_item")) }, buildJsonObject { put("action", JsonPrimitive("tafs_update_item")) }) }
      },
      "one action dropped" to card(0) { c -> c.grants { it.take(1) } },
      "a third action added" to card(0) { c -> c.grants { it + buildJsonObject { put("action", JsonPrimitive("tafs_read_item")) } } },
      "an action twice" to card(0) { c -> c.grants { listOf(it[0], it[0]) } },
      "an opens on a grant" to card(0) { c -> c.grants { listOf(it[0].with("opens", buildJsonArray { add(buildJsonObject { put("class", JsonPrimitive("delete")) }) }), it[1]) } },
      "a limit on a grant" to card(0) { c -> c.grants { listOf(it[0].with("per_action_max", JsonArray(emptyList())), it[1]) } },
      "an unknown Card key" to card(0) { it.with("valid_until", JsonPrimitive("2027-01-01T00:00:00Z")) },
      "revises naming another Card" to card(1) { it.with("revises", JsonPrimitive("items-write")) },
      "unchanged not a boolean" to card(1) { it.with("unchanged", JsonPrimitive("yes")) },
      "another agent as subject" to card(0) { it.with("subject", JsonPrimitive("other-agent")) },
      "another agent's prefix on the id" to card(0) { it.with("id", JsonPrimitive("other-agent-items-write")) },
      "another domain" to card(0) { it.with("domain", JsonPrimitive("elsewhere")) },
      "a null subject" to card(0) { it.with("subject", JsonNull) },
      "a null domain" to card(0) { it.with("domain", JsonNull) },
      "a null revises" to card(1) { it.with("revises", JsonNull) },
      "a null unchanged" to card(1) { it.with("unchanged", JsonNull) },
      "an unknown id" to card(0) { it.with("id", JsonPrimitive("items-all")) },
      "the same id twice" to card(1) { view["cards"]!!.jsonArray[0].jsonObject },
      "the same Card under both its names" to card(1) { view["cards"]!!.jsonArray[0].jsonObject.with("id", JsonPrimitive("$agent-items-write")) },
      "one item Card plus another Card" to view.with("cards", JsonArray(view["cards"]!!.jsonArray + buildJsonObject {
        put("id", JsonPrimitive("send-mail")); put("on_exceed", JsonPrimitive("refuse")); put("subject", JsonPrimitive(agent))
        put("grants", buildJsonArray { add(buildJsonObject { put("action", JsonPrimitive("send_email")) }) })
        put("aggregates", buildJsonArray { add(buildJsonObject { put("quantity", JsonPrimitive("count")); put("limit", JsonPrimitive(5)); put("window", JsonPrimitive("calendar_day")) }) })
      })),
    )
    for ((why, body) in refused) {
      assertNull(why, offered(body))
      // The diagnostics line names a check for each, on the same draft.
      runCatching { read(body) }.getOrNull()?.let { assertNotNull(why, bot.tafs.app.app.AppModel.noAppRefused(card, it)) }
    }
    // Named as the iPhone names them (ios/Tafs/KIFF/ItemCards.swift), so one search of the logs covers both phones.
    val named = mapOf(
      "the limit raised by 1" to "count",
      "a hold_expiry" to "card_key",
      "the write actions on items-read" to "actions",
      "the same id twice" to "item_card_twice",
      "an unknown id" to "not_an_item_card",
      "a second aggregate" to "aggregates",
      "no aggregate" to "aggregates",
      "a key on the count" to "count_key",
      "revises naming another Card" to "revises_other",
      "unchanged not a boolean" to "unchanged_not_bool",
      "a null unchanged" to "unchanged_not_bool",
      "another agent as subject" to "subject",
      "another domain" to "domain",
      "on_exceed missing" to "on_exceed",
      "an opens on a grant" to "grant_key",
    )
    // Asked of the check on the Cards as sent: some of these bodies don't even read as a typed draft, which refuses them first.
    for ((why, name) in named) {
      assertEquals(why, name, bot.tafs.app.kiff.ItemCards.refusal(refused.getValue(why)["cards"]!!.jsonArray, agent))
    }
    assertEquals("item Cards: count", bot.tafs.app.app.AppModel.noAppRefused(card, read(refused.getValue("the limit raised by 1"))))
    assertEquals("item Cards: item_card_twice", bot.tafs.app.app.AppModel.noAppRefused(card, read(refused.getValue("the same id twice"))))
    // A Card that isn't an object, and a grant that isn't one.
    assertEquals("card_not_object", bot.tafs.app.kiff.ItemCards.refusal(JsonArray(listOf(JsonPrimitive("items-write"))), agent))
    val grantNotObject = card(0) { c -> c.grants { listOf(JsonPrimitive("tafs_create_item"), it[1]) } }
    assertEquals("grant_key", bot.tafs.app.kiff.ItemCards.refusal(grantNotObject["cards"]!!.jsonArray, agent))
    assertNull(offered(grantNotObject))
  }

  /** What the check reads is KIFF's Cards as sent: a draft with item Cards but none of them kept (not read that way) is never approvable. */
  @Test fun itemCardsNotReadAsSentAreNeverApprovable() {
    val typed = KiffClient.json.decodeFromString<AgentDraft>(view.toString())
    assertNull(bot.tafs.app.views.noAppOffered(card, typed))
    // Read as sent, but a different number of Cards than the typed read holds: refused, never matched up.
    val both = read(view)
    assertNotNull(bot.tafs.app.views.noAppOffered(card, both))
    assertNull(bot.tafs.app.views.noAppOffered(card, both.copy(rawCards = JsonArray(both.rawCards!!.take(1)))))
    assertNull(bot.tafs.app.app.AppModel.noAppRefused(card, both))
    assertEquals("cards_read_differently", bot.tafs.app.app.AppModel.noAppRefused(card, both.copy(rawCards = JsonArray(both.rawCards!!.take(1)))))
    assertEquals("cards_read_differently", bot.tafs.app.app.AppModel.noAppRefused(card, typed))
    assertNull(bot.tafs.app.views.noAppOffered(card, both.copy(cards = both.cards!!.take(1))))
    // KiffClient.draft keeps both Cards as KIFF sent them.
    assertEquals(2, both.rawCards!!.size)
    // An empty draft still needs no Cards read: no Card, nothing for the check to read.
    assertNotNull(bot.tafs.app.views.noAppOffered(card, read(view.with("cards", JsonArray(emptyList())))))
    // KIFF's lines and current are words only: changing them never makes a refused Card approvable.
    assertNull(offered(card(0) { c -> c.count { it.with("limit", JsonPrimitive(501)) }.with("lines", buildJsonArray { add(JsonPrimitive("500 calls a day")) }) }))
  }
}
