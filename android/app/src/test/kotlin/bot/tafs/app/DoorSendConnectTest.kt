package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafsCloud
import java.time.Instant
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A taf's door tools and their Cards (`send_connect`, docs/doors.md, "Connecting them"): drawn in tafs cloud's and KIFF's words,
 * read again before anything is signed, held to the step's words (DoorSendCheck), and given as tafs cloud reads them: the batch
 * to KIFF's gateway, the Cards' draft to KIFF, nothing built by the phone.
 */
class DoorSendConnectTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val t0 = Instant.parse("2026-11-30T18:00:00Z")
  private val id = "taf-de5c0000000000000000"
  private val doors = "GET /v1/tafs/$id/doors"
  private val url = TafsCloud.DEFAULT_URL + "/v1/doors/mcp"
  private val me = """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay","email":"you@company.example"}"""
  private val home =
    """{"tafs":[{"id":"$id","name":"Permission desk","kiff_agent":"desk-ab12","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],
        "others":[],"removing":[],"doors_offered":["email"]}"""
  private val door =
    """{"id":"door_1","app":"email","kind":"email","label":"Email","open":true,"address":"desk@tafs.example","proof":"proven",
        "keys":[{"id":"ops@vendor.example","name":"Ops"},{"id":"legal@vendor.example","name":"Legal"}]}"""
  private val words =
    """{"title":"Let Permission desk write from its email door","intro":"It needs two tools.","other":"A message to any other address waits for you."}"""

  private fun connection(tool: String, at: String = url) =
    """{"name":"${tool}_de5c0000000000000000","url":"$at","tool":"$tool","mode":"verify","audience":"$at","control":true,"idempotency_argument":"op","resource_argument":"to"}"""

  private fun connect(at: String = url) =
    """{"words":$words,"connect":{"body":{"connections":[${connection("door_answer", at)},${connection("door_send", at)}]},"lines":["Answer","Send"]}}"""

  private fun answerCard(values: String = """["ops@vendor.example","legal@vendor.example"]""") =
    """{"id":"door-answer-de5c0000000000000000","subject":"desk-ab12","domain":"gateway","on_exceed":"owner","hold_expiry":"10m",
        "grants":[{"action":"door_answer_de5c0000000000000000","opens":[{"class":"irreversible"}],"resources":{"parameter":"to","values":$values}}],
        "aggregates":[{"quantity":"count","limit":10,"window":"calendar_day"}]}"""

  private val sendCard =
    """{"id":"door-send-de5c0000000000000000","subject":"desk-ab12","domain":"gateway","on_exceed":"owner","hold_expiry":"10m",
        "grants":[{"action":"door_send_de5c0000000000000000","opens":[{"class":"irreversible"}]}],
        "aggregates":[{"quantity":"count","limit":0,"window":"calendar_day"}]}"""

  private fun card(answer: String = answerCard()) =
    """{"words":$words,"card":{"body":{"agent_id":"desk-ab12","label":"Permission desk","cards":[$answer,$sendCard]},
        "card_title":"Permission desk's Cards","cards":[{"title":"Answer","lines":["Answers only ops@ and legal@","10 a day"]},{"title":"Send","lines":["Each message asks you first"]}]}}"""

  private fun read(step: String?) = """{"doors":[$door],"apps":[],"knocks":[]""" + (step?.let { ""","send_connect":$it""" } ?: "") + "}"

  private fun reads() {
    transport.answer("GET /v1/me", 200, me)
    transport.answer("GET /v1/home", 200, home)
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"desk-ab12":{"use":true,"oversee":true,"manage":true}}}""")
  }

  private suspend fun model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { t0 }, start = false).also { it.restore() }
  }

  private fun bodyOf(key: String) = KiffClient.json.parseToJsonElement(String(transport.requestsTo(key).single().body!!)) as JsonObject

  @Test fun aStepIsReadOnlyWithItsTitleAndEitherTheBatchOrTheCardsNeverBoth() {
    fun step(json: String) = KiffClient.json.decodeFromString<bot.tafs.app.kiff.DoorsRead>(read(json)).sendConnect
    assertNotNull(step(connect()))
    assertNotNull(step(card()))
    assertNull("no title", step(connect().replace("Let Permission desk write from its email door", "")))
    assertNull("both", step("""{"words":$words,"connect":{"body":{"connections":[]}},"card":{"body":{}}}"""))
    assertNull("neither", step("""{"words":$words}"""))
    assertNull("not an object", step("\"yes\""))
    assertNull(KiffClient.json.decodeFromString<bot.tafs.app.kiff.DoorsRead>(read(null)).sendConnect)
  }

  @Test fun theRuleSaysTheCountOfTheDoorAnswerCardItSignsElseTafsCloudsOtherLine() {
    fun step(json: String) = KiffClient.json.decodeFromString<bot.tafs.app.kiff.DoorsRead>(read(json)).sendConnect!!
    val rule = "Answers to these addresses, up to {count} a day, go without asking; any other send asks you."
    fun withRule(step: String, r: String = rule) = step.replaceFirst(""""words":{""", """"words":{"rule":${JsonPrimitive(r)},""")
    // The count is the one on the door_answer Card this step signs (10 in the fixture), never a number of the app's.
    assertEquals("Answers to these addresses, up to 10 a day, go without asking; any other send asks you.", step(withRule(card())).anyOtherLine)
    val other = step(card()).words.other
    // No rule (an older tafs cloud): its other line, as before.
    assertEquals(other, step(card()).anyOtherLine)
    // The batch step has no Card to read a count from: the other line, never the slot drawn as it is.
    assertEquals(other, step(withRule(connect())).anyOtherLine)
    // A rule with no slot, or a door_answer count that doesn't read: the other line.
    assertEquals(other, step(withRule(card(), "Answers go without asking.")).anyOtherLine)
    assertEquals(other, step(withRule(card(answerCard().replace("\"limit\":10", "\"limit\":\"10\"")))).anyOtherLine)
    assertEquals(other, step(withRule(card(answerCard().replace("\"limit\":10", "\"limit\":-1")))).anyOtherLine)
  }

  @Test fun theBatchIsReadAgainCheckedAndSentAsTafsCloudReadsIt() = runTest {
    reads()
    transport.answer(doors, 200, read(connect()))
    transport.answer(doors, 200, read(connect()))
    transport.answer("POST /v1/connections/batch", 200)
    transport.answer(doors, 200, read(card()))
    val m = model()
    m.loadDoors("desk-ab12")
    assertNotNull(m.state.value.doors["desk-ab12"]?.sendConnect?.connect)
    assertFalse("the Cards are still to give", m.giveDoorTools("desk-ab12"))
    assertEquals(
      KiffClient.json.parseToJsonElement("""{"connections":[${connection("door_answer")},${connection("door_send")}]}"""),
      bodyOf("POST /v1/connections/batch"),
    )
    assertNotNull(m.state.value.doors["desk-ab12"]?.sendConnect?.card)
    assertNull(m.state.value.doors["desk-ab12"]?.sendError)
  }

  @Test fun theCardsAreSubmittedAsTafsCloudDraftedThem() = runTest {
    reads()
    transport.answer(doors, 200, read(card()))
    transport.answer(doors, 200, read(card()))
    // KIFF's own preview of the draft's exact bytes, asked by the phone when the step is read and again before it signs.
    repeat(2) { transport.answer("POST /v1/me/agent-drafts/preview", 200, doorPreview) }
    transport.answer("POST /v1/me/agent-drafts", 200, """{"id":"drf_1","agent_id":"desk-ab12","status":"confirmed","version":"v1"}""")
    transport.answer(doors, 200, read(null))
    val m = model()
    m.loadDoors("desk-ab12")
    assertTrue(m.giveDoorTools("desk-ab12"))
    assertEquals("desk-ab12", (bodyOf("POST /v1/me/agent-drafts")["agent_id"] as JsonPrimitive).content)
    assertNull(m.state.value.doors["desk-ab12"]?.sendConnect)
  }

  private val doorPreview = """{"agent_id":"desk-ab12","cards":[{"id":"door-answer-de5c0000000000000000","lines":["May answer ops@vendor.example and legal@vendor.example, up to 10 a day"]},{"id":"door-send-de5c0000000000000000","lines":["Every other send asks you"]}]}"""

  /**
   * Nothing is signed that this phone didn't check: a batch on another host, or a Card with no preview of its own from KIFF
   * (what a Card may do is KIFF's lines for its exact bytes, never tafs cloud's words, and with none, nothing is offered).
   */
  @Test fun aStepLooserThanItsWordsIsNeverSigned() = runTest {
    for (step in listOf(connect(at = "https://elsewhere.example/v1/doors/mcp"), card(answerCard("""["ops@vendor.example","else@other.example"]""")))) {
      transport.reset()
      reads()
      transport.answer(doors, 200, read(step))
      val m = model()
      m.loadDoors("desk-ab12")
      assertFalse(m.giveDoorTools("desk-ab12"))
      assertTrue(transport.requestsTo("POST /v1/connections/batch").isEmpty())
      assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
      assertEquals(bot.tafs.app.model.CoachWords.ASK_NOT_THIS_CARDS, m.state.value.doors["desk-ab12"]?.sendError)
    }
  }

  /** A step that changed since it was drawn is drawn again, and nothing is signed: the yes was to what was read. */
  @Test fun aStepThatChangedSinceItWasShownSignsNothing() = runTest {
    reads()
    transport.answer(doors, 200, read(connect()))
    transport.answer(doors, 200, read(card()))
    val m = model()
    m.loadDoors("desk-ab12")
    assertFalse(m.giveDoorTools("desk-ab12"))
    assertTrue(transport.requestsTo("POST /v1/connections/batch").isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
    assertEquals(bot.tafs.app.model.VersionWords.OUT_OF_DATE_CARD, m.state.value.doors["desk-ab12"]?.sendError)
    assertNotNull("drawn again", m.state.value.doors["desk-ab12"]?.sendConnect?.card)
  }
}
