package bot.tafs.app

import bot.tafs.app.kiff.CardStepCheck
import bot.tafs.app.kiff.CoachStart
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Words
import java.io.File
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The Card step before Coach's first fingerprint (docs/coach.md, "Coach's tools step"): drawn only when every line came, and
 * its plain list shown = signed, failing closed ([CardStepCheck]), read from tafs cloud's own answer (contracts/setup-start.json).
 * The iPhone holds the same rule (`CardStepTests`).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class CardStepTest {
  private val start: CoachStart =
    CoachStart.read(KiffClient.json.parseToJsonElement(File("../../contracts/setup-start.json").readText()).jsonObject["answer"]!!.jsonObject["start"])!!

  private val draft: JsonObject get() = start.draft!!.body

  /** The draft with its Cards changed by [f], as JSON. */
  private fun cards(f: (MutableList<JsonObject>) -> Unit): JsonObject {
    val list = draft["cards"]!!.jsonArray.map { it.jsonObject }.toMutableList()
    f(list)
    return JsonObject(draft + ("cards" to JsonArray(list)))
  }

  private fun JsonObject.with(key: String, value: JsonElement?): JsonObject =
    JsonObject(if (value == null) this - key else this + (key to value))

  private fun first(f: (JsonObject) -> JsonObject): JsonObject = cards { it[0] = f(it[0]) }

  private fun aggregate(card: JsonObject, f: (JsonObject) -> JsonObject): JsonObject =
    card.with("aggregates", JsonArray(listOf(f(card["aggregates"]!!.jsonArray[0].jsonObject))))

  private fun matches(body: JsonObject, step: bot.tafs.app.kiff.CoachToolsStep = start.step!!) = CardStepCheck.matches(step, body, start.agentId)

  @Test fun tafsCloudsStartIsTheCardStepAndItsListIsWhatTheDraftSigns() {
    assertTrue("the fingerprint's sentence came", start.cardStep(Words.Approval.Biometry.fingerprint))
    assertTrue("the face's sentence came", start.cardStep(Words.Approval.Biometry.face))
    assertFalse("a phone that only has its screen lock gets Start's screen as before", start.cardStep(Words.Approval.Biometry.screenLock))
    assertTrue(start.cardStepSigns)
    assertEquals(start.words!!.buttons.fingerprint, start.words!!.give(Words.Approval.Biometry.fingerprint))
    assertTrue("the locked box's line came", start.words!!.locked.isNotBlank())
    // Without `locked`, still the Card step: the box stays locked under the app's own line, never drawn open.
    assertTrue("no locked line, still the step", start.words!!.copy(locked = "").cardStep(Words.Approval.Biometry.fingerprint))
    // A line that shows nothing once drawn (only U+200B) is none: not the Card step, so nothing is signed under it.
    assertFalse("a title of only U+200B", start.words!!.copy(title = "\u200B").cardStep(Words.Approval.Biometry.fingerprint))
  }

  @Test fun anyChangeToASignedCardFailsClosed() {
    val changes: Map<String, JsonObject> = mapOf(
      "a higher limit" to first { c -> aggregate(c) { it.with("limit", JsonPrimitive(99_999)) } },
      "another window" to first { c -> aggregate(c) { it.with("window", JsonPrimitive("week")) } },
      "a sum" to first { c -> aggregate(c) { it.with("quantity", JsonPrimitive("sum")) } },
      "extra room on the aggregate" to first { c -> aggregate(c) { it.with("extra_room", JsonPrimitive(5)) } },
      "a limit as a string" to first { c -> aggregate(c) { it.with("limit", JsonPrimitive("500")) } },
      "a fractional limit" to first { c -> aggregate(c) { it.with("limit", JsonPrimitive(500.5)) } },
      "a boolean limit" to first { c -> aggregate(c) { it.with("limit", JsonPrimitive(true)) } },
      "a second aggregate" to first { c -> c.with("aggregates", JsonArray(c["aggregates"]!!.jsonArray + c["aggregates"]!!.jsonArray)) },
      "no aggregate" to first { c -> c.with("aggregates", JsonArray(emptyList())) },
      "a per-call cap" to first { c -> c.with("per_action_max", JsonPrimitive(1)) },
      "an extra action" to first { c -> c.with("grants", JsonArray(c["grants"]!!.jsonArray + JsonObject(mapOf("action" to JsonPrimitive("web_read"))))) },
      "a grant with more than its action" to first { c -> c.with("grants", JsonArray(listOf(JsonObject(c["grants"]!!.jsonArray[0].jsonObject + ("resource" to JsonPrimitive("*")))))) },
      "another subject" to first { it.with("subject", JsonPrimitive("someone-else")) },
      "no domain" to first { it.with("domain", null) },
      "another domain" to first { it.with("domain", JsonPrimitive("api")) },
      "on_exceed flipped" to first { it.with("on_exceed", JsonPrimitive("owner")) },
      "an unknown on_exceed" to first { it.with("on_exceed", JsonPrimitive("allow")) },
      "a hold's expiry on a refusing Card" to first { it.with("hold_expiry", JsonPrimitive("1h")) },
      "an environment" to first { it.with("environment", JsonPrimitive("live")) },
      "a renamed Card" to first { it.with("id", JsonPrimitive("coach-other")) },
      "a missing Card" to cards { it.removeAt(it.lastIndex) },
      "an extra Card" to cards { it += it[0].with("id", JsonPrimitive("coach-extra")).with("grants", JsonArray(listOf(JsonObject(mapOf("action" to JsonPrimitive("extra_tool")))))) },
      "another agent's draft" to JsonObject(draft + ("agent_id" to JsonPrimitive("not-coach"))),
      "no Cards" to JsonObject(draft + ("cards" to JsonArray(emptyList()))),
    )
    assertTrue("the draft as sent matches", matches(draft))
    for ((what, body) in changes) assertFalse("$what must fail closed", matches(body))
  }

  @Test fun aListThatDoesntSayAllOfItFailsClosed() {
    val step = start.step!!
    fun tools(f: (bot.tafs.app.kiff.CoachToolsStep.Tool) -> bot.tafs.app.kiff.CoachToolsStep.Tool) =
      step.copy(groups = step.groups.mapIndexed { i, g -> if (i == 0) g.copy(tools = g.tools.mapIndexed { j, t -> if (j == 0) f(t) else t }) else g })
    assertFalse("no limit", matches(draft, tools { it.copy(limit = null) }))
    assertFalse("another limit", matches(draft, tools { it.copy(limit = (it.limit ?: 0) + 1) }))
    assertFalse("asks flipped", matches(draft, tools { it.copy(asks = !(it.asks ?: false)) }))
    assertFalse("no tool", matches(draft, tools { it.copy(tool = null) }))
    assertFalse("a tool twice", matches(draft, step.copy(groups = step.groups + step.groups.first())))
    assertFalse("nothing shown", matches(draft, step.copy(groups = emptyList())))
  }

  /**
   * The tools batch the same approval signs, held to the step: each connection one of its tools, as Coach's own control server
   * at this app's tafs cloud, with only the keys tafs cloud writes. The iPhone's `CardStepTests` has the same cases.
   */
  @Test fun theToolsBatchConnectsOnlyTheStepsToolsAtThisAppsTafsCloud() {
    val mcp = "https://tafs.test/v1/mcp"
    val step = start.step!!
    val sent = start.connect!!.body
    fun batch(f: (MutableList<JsonObject>) -> Unit = {}): JsonObject {
      val list = sent["connections"]!!.jsonArray.map { it.jsonObject }.toMutableList()
      f(list)
      return JsonObject(mapOf("connections" to JsonArray(list)))
    }
    fun second(f: (JsonObject) -> JsonObject): JsonObject = batch { it[1] = f(it[1]) }
    assertTrue("tafs cloud's batch, as sent", CardStepCheck.batchMatches(step, sent, mcp))
    assertTrue(start.batchSigns(mcp))
    val changes: Map<String, JsonObject> = mapOf(
      "a tool the step doesn't show" to second { it.with("tool", JsonPrimitive("taf_delete")).with("name", JsonPrimitive("taf_delete")) },
      "a name that isn't its tool" to second { it.with("name", JsonPrimitive("something_else")) },
      "another server" to second { it.with("url", JsonPrimitive("https://elsewhere.example/v1/mcp")) },
      "another audience" to second { it.with("audience", JsonPrimitive("https://elsewhere.example/v1/mcp")) },
      "not the control server" to second { it.with("control", JsonPrimitive(false)) },
      "control as a number" to second { it.with("control", JsonPrimitive(1)) },
      "control as a string" to second { it.with("control", JsonPrimitive("true")) },
      "another mode" to second { it.with("mode", JsonPrimitive("trust")) },
      "no idempotency argument" to second { it.with("idempotency_argument", null) },
      "read_only as false" to batch { it[0] = it[0].with("read_only", JsonPrimitive(false)) },
      "a key tafs cloud doesn't write" to second { it.with("headers", JsonObject(mapOf("Authorization" to JsonPrimitive("x")))) },
      "a tool twice" to batch { it += it[0] },
      "nothing to connect" to batch { it.clear() },
      "a key beside the connections" to JsonObject(sent + ("replace_all" to JsonPrimitive(true))),
    )
    for ((what, body) in changes) assertFalse("$what must fail closed", CardStepCheck.batchMatches(step, body, mcp))
    assertFalse("the batch names another tafs cloud than this app's", CardStepCheck.batchMatches(step, sent, "https://tafs.other/v1/mcp"))
    assertFalse("no step, nothing signed", start.copy(step = null).batchSigns(mcp))
    assertTrue("replacing an earlier connection, as tafs cloud marks it", CardStepCheck.batchMatches(step, second { it.with("replace", JsonPrimitive(true)) }, mcp))
  }

  /**
   * The account's four item tools ride in the same batch, as tafs cloud connects them: each under its own name, at tafs cloud's
   * items server beside Coach's (`…/v1/items/mcp`), `read_only` on the two reads only. Nowhere else: an item tool at Coach's
   * server (its name in any letter case), a Coach tool at the items server, a fifth item name or a read mark on a write fails closed. The iPhone's
   * `CardStepTests` has the same cases. Fails when the items server is taken from the body (plant: `at` read from `url`).
   */
  @Test fun theItemToolsConnectOnlyAtThisAppsItemsServerAsTafsCloudNamesThem() {
    val mcp = "https://tafs.test/v1/mcp"
    val items = "https://tafs.test/v1/items/mcp"
    val itemTools = listOf("tafs_create_item" to "create_item", "tafs_update_item" to "update_item", "tafs_list_items" to "list_items", "tafs_read_item" to "read_item")
    val reads = setOf("tafs_list_items", "tafs_read_item")
    val step = start.step!!.let { s ->
      s.copy(groups = s.groups + bot.tafs.app.kiff.CoachToolsStep.Group(
        name = "Keep your tafs' items",
        tools = itemTools.map { (name, _) ->
          bot.tafs.app.kiff.CoachToolsStep.Tool(name = name, tool = name, card = if (name in reads) "items-read" else "items-write", limit = if (name in reads) 2000 else 500, asks = false, inDraft = false)
        },
      ))
    }
    fun item(name: String, tool: String, at: String = items) = JsonObject(buildMap {
      put("name", JsonPrimitive(name)); put("url", JsonPrimitive(at)); put("tool", JsonPrimitive(tool)); put("mode", JsonPrimitive("verify"))
      put("audience", JsonPrimitive(at)); put("control", JsonPrimitive(true)); put("idempotency_argument", JsonPrimitive("tafs_op"))
      if (name in reads) put("read_only", JsonPrimitive(true))
    })
    val coach = start.connect!!.body["connections"]!!.jsonArray.map { it.jsonObject }
    fun batch(list: List<JsonObject>) = JsonObject(mapOf("connections" to JsonArray(list)))
    val sent = batch(coach + itemTools.map { (n, t) -> item(n, t) })
    assertTrue("Coach's tools and the four item tools, as tafs cloud sends them", CardStepCheck.batchMatches(step, sent, mcp))
    assertTrue("the four item tools alone", CardStepCheck.batchMatches(step, batch(itemTools.map { (n, t) -> item(n, t) }), mcp))
    fun withItem(i: Int, f: (JsonObject) -> JsonObject) = batch(coach + itemTools.mapIndexed { j, (n, t) -> if (j == i) f(item(n, t)) else item(n, t) })
    val changes: Map<String, JsonObject> = mapOf(
      "an item tool at Coach's server" to withItem(0) { it.with("url", JsonPrimitive(mcp)).with("audience", JsonPrimitive(mcp)) },
      "a Coach tool at the items server" to batch(coach.mapIndexed { j, c -> if (j == 0) c.with("url", JsonPrimitive(items)).with("audience", JsonPrimitive(items)) else c } + itemTools.map { (n, t) -> item(n, t) }),
      "an item tool at another tafs cloud's items server" to withItem(1) { it.with("url", JsonPrimitive("https://tafs.other/v1/items/mcp")).with("audience", JsonPrimitive("https://tafs.other/v1/items/mcp")) },
      "an item tool whose audience isn't its url" to withItem(1) { it.with("audience", JsonPrimitive(mcp)) },
      "an item name with another tool" to withItem(0) { it.with("tool", JsonPrimitive("update_item")) },
      "an item tool named as its upstream tool" to withItem(0) { it.with("name", JsonPrimitive("create_item")) },
      "a fifth item name" to batch(coach + itemTools.map { (n, t) -> item(n, t) } + item("tafs_delete_item", "delete_item")),
      "a read without its read mark" to withItem(2) { it.with("read_only", null) },
      "a write marked as a read" to withItem(0) { it.with("read_only", JsonPrimitive(true)) },
      "an item tool not in the control" to withItem(3) { it.with("control", JsonPrimitive(false)) },
      "an item tool in another mode" to withItem(3) { it.with("mode", JsonPrimitive("trust")) },
      "an item tool twice" to batch(coach + itemTools.map { (n, t) -> item(n, t) } + item("tafs_read_item", "read_item")),
      // Named and tooled as an item tool in another letter case, at Coach's server: never a Coach tool.
      "an item tool's name in capitals at Coach's server" to batch(coach + itemTools.drop(1).map { (n, t) -> item(n, t) } + item("TAFS_CREATE_ITEM", "TAFS_CREATE_ITEM", at = mcp)),
      "an item tool's name in mixed case at Coach's server" to batch(coach + itemTools.dropLast(1).map { (n, t) -> item(n, t) } + item("Tafs_Read_Item", "Tafs_Read_Item", at = mcp)),
    )
    for ((what, body) in changes) assertFalse("$what must fail closed", CardStepCheck.batchMatches(step, body, mcp))
    assertFalse("item tools the step doesn't show", CardStepCheck.batchMatches(start.step!!, batch(itemTools.map { (n, t) -> item(n, t) }), mcp))
    assertFalse("a Coach server that isn't …/v1/mcp has no items server", CardStepCheck.batchMatches(step, batch(itemTools.map { (n, t) -> item(n, t) }), "https://tafs.test/mcp"))
  }

  /**
   * tafs cloud's own first start with items on (contracts/setup-start-items.json, written by its tests for an app that sends
   * `X-Tafs-Item-Tools: 1`): its batch signs as it comes, Coach's tools and the four item tools together, and the step lists the
   * item tools as their own group. Moving one item tool to Coach's server fails closed. Fails when this build and tafs cloud
   * disagree on the batch's shape (plant: `read_only` required on every item tool).
   */
  @Test fun tafsCloudsFirstStartWithItemsSignsAsItComes() {
    val mcp = "https://tafs.test/v1/mcp"
    val items = CoachStart.read(KiffClient.json.parseToJsonElement(File("../../contracts/setup-start-items.json").readText()).jsonObject["answer"])!!
    val step = items.step!!
    val body = items.connect!!.body
    val itemNames = setOf("tafs_create_item", "tafs_update_item", "tafs_list_items", "tafs_read_item")
    val sent = body["connections"]!!.jsonArray.map { it.jsonObject }
    assertEquals("the four item tools ride in the batch", itemNames, sent.map { (it["name"] as JsonPrimitive).content }.filter { it in itemNames }.toSet())
    assertTrue("the step lists them", step.groups.flatMap { it.tools }.map { it.tool }.containsAll(itemNames))
    assertTrue("tafs cloud's batch signs as it comes", CardStepCheck.batchMatches(step, body, mcp))
    val moved = JsonObject(mapOf("connections" to JsonArray(sent.map {
      if ((it["name"] as JsonPrimitive).content == "tafs_list_items") it.with("url", JsonPrimitive(mcp)).with("audience", JsonPrimitive(mcp)) else it
    })))
    assertFalse("an item tool moved to Coach's server fails closed", CardStepCheck.batchMatches(step, moved, mcp))
  }

  /** A later Give holds its batch to the step once tafs cloud marks it (`in_draft`); before that, as it did. */
  @Test fun aLaterGivesBatchIsHeldToAMarkedStep() {
    val mcp = "https://tafs.test/v1/mcp"
    val step = start.step!!
    val marked = step.copy(groups = step.groups.map { g -> g.copy(tools = g.tools.map { it.copy(inDraft = true) }) })
    val unmarked = step.copy(groups = step.groups.map { g -> g.copy(tools = g.tools.map { it.copy(inDraft = null) }) })
    val elsewhere = JsonObject(mapOf("connections" to JsonArray(start.connect!!.body["connections"]!!.jsonArray.map {
      it.jsonObject.with("url", JsonPrimitive("https://elsewhere.example/v1/mcp"))
    })))
    fun tools(body: JsonObject, s: bot.tafs.app.kiff.CoachToolsStep) =
      bot.tafs.app.kiff.CoachTools(state = "to_give", connect = bot.tafs.app.kiff.CoachConnect(body), step = s)
    assertTrue(tools(start.connect!!.body, marked).batchSigns(mcp))
    assertFalse("marked, another server signs nothing", tools(elsewhere, marked).batchSigns(mcp))
    assertTrue("unmarked, as before", tools(elsewhere, unmarked).batchSigns(mcp))
    assertTrue("no batch", bot.tafs.app.kiff.CoachTools(state = "to_give", step = marked).batchSigns(mcp))
  }

  @Test fun aLaterApprovalComparesOnlyTheToolsInTheDraft() {
    val step = start.step!!
    // The first Card stays out of the draft: its tools are marked not in it, the rest in it.
    val out = draft["cards"]!!.jsonArray[0].jsonObject["grants"]!!.jsonArray.map { (it.jsonObject["action"] as JsonPrimitive).content }.toSet()
    val marked = step.copy(groups = step.groups.map { g -> g.copy(tools = g.tools.map { t -> t.copy(inDraft = t.tool !in out) }) })
    val partial = cards { it.removeAt(0) }
    assertTrue("the drafted Cards, as marked", CardStepCheck.matches(marked, partial, ""))
    assertTrue(marked.marksDraft)
    assertFalse("unmarked, every tool must be in the draft", CardStepCheck.matches(step, partial, ""))
  }
}
