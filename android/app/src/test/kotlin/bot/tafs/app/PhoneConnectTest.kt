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
 * A taf's proposed phone line (`phone_connect`, docs/doors.md, "A line proposed, signed and claimed"): drawn one step at a time in
 * tafs cloud's and KIFF's words, read again before anything is signed or sent, the relay tools and the phone Card held to the
 * step's line (PhoneConnectCheck), and the notice and the claim sent to tafs cloud's own routes.
 */
class PhoneConnectTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val t0 = Instant.parse("2026-12-16T12:00:00Z")
  private val id = "taf-de5c0000000000000000"
  private val doors = "GET /v1/tafs/$id/doors"
  private val notice = "POST /v1/tafs/$id/phone/notice"
  private val claim = "POST /v1/tafs/$id/phone/claim"
  private val url = TafsCloud.DEFAULT_URL + "/v1/doors/phone/mcp"
  private val me = """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay"}"""
  private val home =
    """{"tafs":[{"id":"$id","name":"Support desk","kiff_agent":"desk-ab12","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],
        "others":[],"removing":[],"doors_offered":["email"]}"""
  private val words = """{"title":"A phone line for Support desk","intro":"2,000 credits a month."}"""
  private val line = """{"number":"+5716011234","country":"CO","type":"local","credits":2000,"until":"2026-12-16T12:30:00Z"}"""

  private fun step(body: String) = """{"words":$words,"line":$line,$body}"""
  private val noticeStep = step(""""notice":"Callers are told an AI answers, and how a call is kept."""")
  private val claimStep = step(""""claim":true""")

  private fun connection(tool: String, at: String = url) =
    """{"name":"$tool","url":"$at","tool":"$tool","mode":"verify","audience":"$at","control":true,"idempotency_argument":"op","resource_argument":"number"""" +
      (if (tool == "phone_number_claim") ""","amount_argument":"credits","amount_unit":"credits"}""" else "}")

  private fun connectStep(at: String = url) =
    step(""""connect":{"body":{"connections":[${connection("phone_number_claim", at)},${connection("phone_number_release", at)}]},"lines":["Claim","Release"]}""")

  private fun phoneCard(number: String = "+5716011234", max: Int = 2000) =
    """{"id":"phone-line-de5c0000000000000000","subject":"desk-ab12","domain":"gateway","on_exceed":"owner","hold_expiry":"10m",
        "grants":[{"action":"phone_number_claim","opens":[{"class":"money"}],"resources":{"parameter":"number","values":["$number"]},"per_action_max":[{"quantity":"sum(credits)","max":$max}]},
                  {"action":"phone_number_release","opens":[{"class":"money"}],"resources":{"parameter":"number","values":["$number"]}}],
        "aggregates":[{"quantity":"count","limit":0,"window":"calendar_day"}]}"""

  private fun cardStep(card: String = phoneCard()) =
    step(""""card":{"body":{"agent_id":"desk-ab12","label":"Support desk","cards":[$card]},"card_title":"Support desk's phone Card",
        "cards":[{"title":"Phone line","lines":["Claims +57 601 1234 only, up to 2,000 credits","Each claim and release asks you"]}]}""")

  private fun read(step: String?) = """{"doors":[],"apps":[],"knocks":[]""" + (step?.let { ""","phone_connect":$it""" } ?: "") + "}"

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

  /** A step is drawn only with its title, its line and exactly one of notice, connect, card or claim. */
  @Test fun aStepIsReadOnlyWithItsTitleItsLineAndExactlyOneStep() {
    fun parse(json: String?) = KiffClient.json.decodeFromString<bot.tafs.app.kiff.DoorsRead>(read(json)).phoneConnect
    assertNotNull(parse(noticeStep))
    assertNotNull(parse(connectStep()))
    assertNotNull(parse(cardStep()))
    assertNotNull(parse(claimStep))
    assertEquals("+5716011234", parse(claimStep)?.line?.number)
    assertNull("no title", parse(noticeStep.replace("A phone line for Support desk", "")))
    assertNull("no number", parse(claimStep.replace("+5716011234", "")))
    assertNull("no credits", parse(claimStep.replace("\"credits\":2000", "\"credits\":0")))
    assertNull("two steps", parse(step(""""notice":"Callers are told.","claim":true""")))
    assertNull("no step", parse(step(""""claim":false""")))
    assertNull("not an object", parse("\"yes\""))
    assertNull(parse(null))
  }

  /** The notice is the person's confirm: tafs cloud's route, then the doors read again draws the next step. */
  @Test fun theNoticeIsConfirmedOnTafsCloudsRoute() = runTest {
    reads()
    transport.answer(doors, 200, read(noticeStep))
    transport.answer(doors, 200, read(noticeStep))
    transport.answer(notice, 200, "{}")
    transport.answer(doors, 200, read(connectStep()))
    val m = model()
    m.loadDoors("desk-ab12")
    assertTrue(m.givePhoneStep("desk-ab12"))
    assertEquals(1, transport.requestsTo(notice).size)
    assertTrue(transport.requestsTo("POST /v1/connections/batch").isEmpty())
    assertNotNull("the next step", m.state.value.doors["desk-ab12"]?.phoneConnect?.connect)
  }

  @Test fun theRelayToolsAreCheckedAndSentAsTafsCloudReadsThem() = runTest {
    reads()
    transport.answer(doors, 200, read(connectStep()))
    transport.answer(doors, 200, read(connectStep()))
    transport.answer("POST /v1/connections/batch", 200)
    transport.answer(doors, 200, read(cardStep()))
    val m = model()
    m.loadDoors("desk-ab12")
    assertTrue(m.givePhoneStep("desk-ab12"))
    assertEquals(
      KiffClient.json.parseToJsonElement("""{"connections":[${connection("phone_number_claim")},${connection("phone_number_release")}]}"""),
      bodyOf("POST /v1/connections/batch"),
    )
    assertNotNull(m.state.value.doors["desk-ab12"]?.phoneConnect?.card)
    assertNull(m.state.value.doors["desk-ab12"]?.phoneError)
  }

  @Test fun thePhoneCardIsSubmittedAsTafsCloudDraftedIt() = runTest {
    reads()
    transport.answer(doors, 200, read(cardStep()))
    transport.answer(doors, 200, read(cardStep()))
    // KIFF's own preview of the draft's exact bytes, asked by the phone when the step is read and again before it signs.
    repeat(2) {
      transport.answer("POST /v1/me/agent-drafts/preview", 200,
        """{"agent_id":"desk-ab12","cards":[{"id":"phone-line-de5c0000000000000000","lines":["Claims +57 601 1234 only, up to 2,000 credits"]}]}""")
    }
    transport.answer("POST /v1/me/agent-drafts", 200, """{"id":"drf_1","agent_id":"desk-ab12","status":"confirmed","version":"v1"}""")
    transport.answer(doors, 200, read(claimStep))
    val m = model()
    m.loadDoors("desk-ab12")
    assertTrue(m.givePhoneStep("desk-ab12"))
    assertEquals("desk-ab12", (bodyOf("POST /v1/me/agent-drafts")["agent_id"] as JsonPrimitive).content)
    assertTrue(m.state.value.doors["desk-ab12"]?.phoneConnect?.claim == true)
  }

  /** The claim starts the taf's claim on tafs cloud's route; KIFF asks the person for it, in Needs you. */
  @Test fun theClaimIsStartedOnTafsCloudsRoute() = runTest {
    reads()
    transport.answer(doors, 200, read(claimStep))
    transport.answer(doors, 200, read(claimStep))
    transport.answer(claim, 200, "{}")
    transport.answer(doors, 200, read(null))
    val m = model()
    m.loadDoors("desk-ab12")
    assertTrue(m.givePhoneStep("desk-ab12"))
    assertEquals(1, transport.requestsTo(claim).size)
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
    assertNull(m.state.value.doors["desk-ab12"]?.phoneConnect)
  }

  /**
   * Anything looser than the line is refused, with nothing sent: the relay tools at another host, a Card on another number, or a
   * Card whose claim may cost more than the line's month.
   * Plant: dropping PhoneConnectCheck from givePhoneStep fails it.
   */
  @Test fun aStepLooserThanItsLineIsNeverSigned() = runTest {
    for (step in listOf(connectStep(at = "https://elsewhere.example/v1/doors/phone/mcp"), cardStep(phoneCard(number = "+5716019999")), cardStep(phoneCard(max = 4000)))) {
      transport.reset()
      reads()
      transport.answer(doors, 200, read(step))
      transport.answer(doors, 200, read(step))
      val m = model()
      m.loadDoors("desk-ab12")
      assertFalse(m.givePhoneStep("desk-ab12"))
      assertTrue(transport.requestsTo("POST /v1/connections/batch").isEmpty())
      assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
      assertEquals(bot.tafs.app.model.CoachWords.ASK_NOT_THIS_CARDS, m.state.value.doors["desk-ab12"]?.phoneError)
    }
  }

  /** A step that changed since it was drawn is drawn again, and nothing is signed or sent: the yes was to what was read. */
  @Test fun aStepThatChangedSinceItWasShownSendsNothing() = runTest {
    reads()
    transport.answer(doors, 200, read(noticeStep))
    transport.answer(doors, 200, read(claimStep))
    val m = model()
    m.loadDoors("desk-ab12")
    assertFalse(m.givePhoneStep("desk-ab12"))
    assertTrue(transport.requestsTo(notice).isEmpty())
    assertTrue(transport.requestsTo(claim).isEmpty())
    assertEquals(bot.tafs.app.model.VersionWords.OUT_OF_DATE_CARD, m.state.value.doors["desk-ab12"]?.phoneError)
    assertTrue("drawn again", m.state.value.doors["desk-ab12"]?.phoneConnect?.claim == true)
  }
}
