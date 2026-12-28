package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.AskingChat
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.YourStep
import bot.tafs.app.model.Answer
import bot.tafs.app.push.AlertPayload
import java.io.File
import java.time.Instant
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Back to the chat that asked (design/approve-back-to-chat-mockup, the owner's "yes back after every approval"): an approval made
 * on Needs you opens the chat tafs cloud names, at the request: only the held call's own taf's chat or Coach's. A refusal, an answer
 * on the chat's own card, a chat of another taf or of another shape stays on Needs you. As the iPhone's and the Mac's.
 * A fake KIFF and tafs cloud stand in.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class BackToChatTest {
  private val t0 = Instant.parse("2026-12-13T15:00:00Z")
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val goOn = "POST /v1/tafs/taf_1/holds/ce_1/continue"

  private val held =
    """{"id":"ce_1","subject":"refunds-1","action":"create_refund","title":"Refund a payment","entity_id":"tc-1","proposal_id":"prop_1","accounting_version":1,
       "reason_text":"Over the Card's limit for one action","breaches":[{"outcome":"per_action_exceeded","reason":"over","quantity":"sum(amount)","limit":10000,"unit":"EUR","scale":2}],
       "parameters":{"amount":15000},"parameter_units":{"amount":{"unit":"EUR","scale":2}},"arguments":{"payment_intent":"pi_1"},
       "created_at":"2026-12-13T15:00:00Z","expires_at":"2099-01-01T00:00:00Z"}"""

  private fun reads(steps: String = "") {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["holds.answer","cards.manage"]}""")
    transport.answer(
      "GET /v1/home", 200,
      """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"waiting","card":{"ids":["c1"],"active":true}},""" +
        """{"id":"taf_2","name":"Payouts","kiff_agent":"payouts-1","color":2,"state":"idle","card":{"ids":["c2"],"active":true}}],"others":[],"removing":[],"your_steps":[$steps]}""",
    )
    transport.answer("GET /v1/me/access", 200, """{"agents":{"refunds-1":{"use":true,"oversee":true,"manage":true},"payouts-1":{"use":true,"oversee":true,"manage":true}}}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[$held]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/tafs/taf_1/conversation", 200, """{"messages":[]}""")
    transport.answer("POST /v1/me/card-exceptions/ce_1/approve-once", 200, "{}")
    transport.answer("POST /v1/me/card-exceptions/ce_1/reject", 200, "{}")
  }

  private suspend fun TestScope.model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0.plusMillis(currentTime) }, start = false, scope = backgroundScope)
      .also { it.restore() }
  }

  private suspend fun TestScope.answered(continued: String, answer: Answer = Answer.ApproveOnce, back: Boolean = true): AppModel {
    reads()
    transport.answer(goOn, 200, continued)
    val m = model()
    m.answer(m.state.value.held.single(), answer, back = back)
    runCurrent()
    return m
  }

  @Test fun approvedOnNeedsYouOpensItsTafsChatAtTheRequest() = runTest {
    val m = answered("""{"run":"r1","status":"PAUSED","chat":{"taf":"taf_1","session":"s1"}}""")
    assertEquals(1, transport.requestsTo(goOn).size)
    assertEquals(AlertPayload.chat("taf_1"), m.state.value.requestedOpen)
  }

  @Test fun aRefusalStaysOnNeedsYou() = runTest {
    val m = answered("""{"run":"r1","status":"PAUSED","chat":{"taf":"taf_1","session":"s1"}}""", Answer.Refuse)
    assertEquals("a refusal still goes on", 1, transport.requestsTo(goOn).size)
    assertNull(m.state.value.requestedOpen)
  }

  @Test fun approvedOnTheChatsOwnCardStaysThere() = runTest {
    val m = answered("""{"run":"r1","status":"PAUSED","chat":{"taf":"taf_1","session":"s1"}}""", back = false)
    assertNull(m.state.value.requestedOpen)
  }

  @Test fun anotherTafsChatOrNoChatOpensNothing() = runTest {
    for (continued in listOf(
      """{"run":"r1","status":"PAUSED","chat":{"taf":"taf_2","session":"s1"}}""",
      """{"run":"r1","status":"PAUSED"}""",
      """{"run":"r1","status":"PAUSED","chat":"taf_1"}""",
      """{"run":"r1","status":"PAUSED","chat":{"taf":"taf_1"}}""",
      """{"run":"r1","status":"PAUSED","chat":{"taf":"taf_1","session":7}}""",
    )) {
      val m = answered(continued)
      assertNull(continued, m.state.value.requestedOpen)
    }
  }

  @Test fun doneOnAStepGoesBackToTheChatItWasAskedInAndSkipStays() = runTest {
    for ((done, expected) in listOf(true to AlertPayload.chat("taf_2"), false to null)) {
      reads(
        """{"handoff":"ho_1","run":"run_1","taf":{"id":"taf_2","name":"Payouts"},"what":"Approve the payout","session":"s9",""" +
          """"words":{"title":"Your step","done":"Done","skip":"Skip it"}}""",
      )
      transport.answer("GET /v1/me/handoffs/ho_1", 200, """{"id":"ho_1","agent":"payouts-1","version":1,"status":"waiting"}""")
      transport.answer("POST /v1/me/handoffs/ho_1/answer", 200, "{}")
      val m = model()
      m.refresh()
      m.answerYourStep(m.state.value.yourSteps.single(), done = done)
      runCurrent()
      assertEquals("done=$done", expected, m.state.value.requestedOpen)
    }
  }

  @Test fun theChatThatAskedIsReadLeniently() {
    fun of(json: String) = AskingChat.of(KiffClient.json.parseToJsonElement(json))
    assertEquals(AskingChat("taf_1", "s1"), of("""{"taf":"taf_1","session":"s1"}"""))
    assertNull(of("""{"taf":"","session":"s1"}"""))
    assertNull(of("""{"taf":"taf_1","session":null}"""))
    assertNull(of("""["taf_1","s1"]"""))
    assertNull(of("\"taf_1\""))
  }

  @Test fun onlyTheHeldCallsOwnTafOrCoachIsGoneBackTo() {
    assertEquals(AskingChat("taf_1", "s1"), AppModel.backTo(AskingChat("taf_1", "s1"), heldBy = "taf_1"))
    assertEquals(AskingChat("setup", "s1"), AppModel.backTo(AskingChat("setup", "s1"), heldBy = "taf_1"))
    assertNull(AppModel.backTo(AskingChat("taf_2", "s1"), heldBy = "taf_1"))
    assertNull(AppModel.backTo(null, heldBy = "taf_1"))
  }

  @Test fun theChatDestinationOpensItsTafOnItsChat() {
    val open = AlertPayload.chat("taf_1")
    assertEquals("taf_1", AlertPayload.tafOf(open))
    assertTrue(AlertPayload.opensChat(open))
    assertTrue(!AlertPayload.opensDoor(open))
    assertTrue(!AlertPayload.opensChat(AlertPayload.taf("taf_1")))
  }

  @Test fun aStepsSessionIsReadLeniently() {
    fun step(session: String) = KiffClient.json.decodeFromString<YourStep>("""{"handoff":"ho_1","taf":{"id":"taf_1","name":"Payouts"}$session}""")
    assertEquals("s9", step(""","session":"s9"""").session)
    assertEquals("", step("").session)
    assertEquals("a number isn't a session", "", step(""","session":9""").session)
    assertEquals("", step(""","session":{"id":"s9"}""").session)
  }

  @Test fun needsYouAnswersGoBackAndThePillShowsOverTheChat() {
    val main = File("src/main/kotlin/bot/tafs/app/MainActivity.kt").readText()
    assertTrue(main.contains("NeedsYouView(state, onAnswer = { call, answer -> model.answer(call, answer, back = true) }"))
    assertTrue(main.contains("BriefTab(state, briefActions, onAnswerHold = { call, answer -> model.answer(call, answer, back = true) }, first = first)"))
    assertTrue(main.contains("if (AlertPayload.opensChat(open)) { openOnActivity = null; openOnChat = taf?.id }"))
    assertTrue(main.contains("bot.tafs.app.views.MoreNeedYouPill("))
    // The chat's own card stays where it is.
    assertTrue(main.contains("answer = { call, answer -> model.answer(call, answer) },"))
  }

  @Test fun theLookIsTheMockupsAsOnIPhoneAndMac() {
    // design/approve-back-to-chat-mockup: the pill solid amber (#B35500) with its text on it; "Asked in" in blue (#2A64F5).
    val pill = File("src/main/kotlin/bot/tafs/app/views/MoreNeedYouPill.kt").readText()
    assertTrue(pill.contains(".background(Theme.amberText, RoundedCornerShape(50))"))
    assertTrue(pill.contains("FontWeight.Bold, Theme.amberInk)"))
    val step = File("src/main/kotlin/bot/tafs/app/views/YourStepViews.kt").readText()
    assertTrue(step.contains("Words.NeedsYou.askedInChat(it), style = scaled(12, color = Theme.blue)"))
    val theme = File("src/main/kotlin/bot/tafs/app/design/Theme.kt").readText()
    assertTrue(theme.contains("val amberText: Color get() = pick(0xFFB35500,"))
    assertTrue(theme.contains("val blue: Color get() = pick(0xFF2A64F5,"))
  }
}
