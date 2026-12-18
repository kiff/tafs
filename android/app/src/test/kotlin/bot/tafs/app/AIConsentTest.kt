package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import java.time.Instant
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Your data and the AI (docs/accounts.md): tafs cloud's consent screen, drawn in its words. It shows after sign-in until the person
 * answers, and again when tafs cloud refuses a model turn for it; the app sends the answer and decides nothing.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class AIConsentTest {
  private val t0 = Instant.parse("2026-11-13T09:00:00Z")
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val consentRoute = "GET /v1/me/ai-consent"

  private fun consent(given: Boolean, version: String = "1", title: String = "Your data and the AI") =
    """{"given":$given,${if (given) "\"at\":\"2026-11-13T09:00:00.000Z\"," else ""}"version":"$version","words":{"title":"$title",""" +
      """"lines":["tafs uses Anthropic's Claude AI for Coach and your tafs.","Nothing is sent until you allow it. You can withdraw in Account."],""" +
      """"allow":"Allow","not_now":"Not now","withdraw":"Withdraw","given":"AI use: allowed"}}"""

  private fun reads(given: Boolean, consentBody: String = """{"consent":${consent(given)}}""") {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["cards.manage"]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer(consentRoute, 200, consentBody)
  }

  private suspend fun TestScope.model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { t0.plusMillis(currentTime) }, start = false, scope = backgroundScope)
      .also { it.restore() }
  }

  @Test fun theScreenShowsAtLaunchUntilAllowedAndTheYesNamesTheVersionRead() = runTest {
    reads(given = false)
    val m = model()
    assertTrue(m.state.value.aiConsentAsked)
    assertEquals("Your data and the AI", m.state.value.aiConsent!!.words.title)
    assertEquals("Not now", m.state.value.aiConsent!!.words.notNow)
    transport.answer("POST /v1/me/ai-consent", 200, """{"consent":${consent(true)}}""")
    m.allowAI()
    assertEquals("""{"version":"1"}""", String(transport.requestsTo("POST /v1/me/ai-consent").single().body!!))
    assertTrue(m.state.value.aiConsent!!.given)
    assertFalse(m.state.value.aiConsentAsked)
    assertFalse(m.state.value.aiConsentBusy)
  }

  @Test fun alreadyAllowedShowsNothing() = runTest {
    reads(given = true)
    val m = model()
    assertFalse(m.state.value.aiConsentAsked)
    assertEquals("AI use: allowed", m.state.value.aiConsent!!.words.given)
  }

  /** A yes at "4" that tafs cloud still counts, under v5, with its `upgrade`: what's new and v5's lines. */
  private fun upgraded(whatsNew: String = "Said more clearly: what your connected apps return to Coach is sent to the AI too.") =
    """{"consent":{"given":true,"at":"2026-11-13T09:00:00.000Z","version":"5","given_version":"4","words":{"title":"Your data and the AI",""" +
      """"lines":["v4 line one.","v4 line two."],"allow":"Allow","not_now":"Not now","withdraw":"Withdraw","given":"AI use: allowed"},""" +
      """"upgrade":{"whats_new":"$whatsNew","lines":["v5 line one.","v5 line two."]}}}"""

  /**
   * A yes at an earlier version tafs cloud still counts shows what's new once, at launch, over the current version's lines, and Allow
   * records the current version. Fails when the screen is shown only for a yes not given (plant: `due = !read.given`).
   */
  @Test fun aYesAtAnEarlierVersionIsShownWhatsNewOnceAndAllowRecordsTheCurrentOne() = runTest {
    reads(given = true, consentBody = upgraded())
    val m = model()
    assertTrue("what's new shows at launch", m.state.value.aiConsentAsked)
    val shown = m.state.value.aiConsent!!
    assertTrue(shown.given)
    assertTrue(shown.upgradeDrawable)
    assertEquals("4", shown.givenVersion)
    assertEquals(listOf("v5 line one.", "v5 line two."), shown.upgrade!!.lines)
    transport.answer("POST /v1/me/ai-consent", 200, """{"consent":${consent(true, version = "5")}}""")
    m.allowAI()
    assertEquals("""{"version":"5"}""", String(transport.requestsTo("POST /v1/me/ai-consent").single().body!!))
    assertFalse(m.state.value.aiConsentAsked)
    assertNull("no upgrade once v5 is given", m.state.value.aiConsent!!.upgrade)
  }

  /**
   * Not now on what's new keeps the yes as it is, sends no yes, and asks tafs cloud to keep it for that version, so the next read
   * serves no `upgrade` and nothing shows. Fails when Not now doesn't send it (plant: the `aiConsentUpgradeSeen` call removed).
   */
  @Test fun notNowOnWhatsNewKeepsTheYesAndTafsCloudKeepsItForThatVersion() = runTest {
    reads(given = true, consentBody = upgraded())
    val m = model()
    assertTrue(m.state.value.aiConsentAsked)
    transport.answer("POST /v1/me/ai-consent/upgrade-seen", 200, "{}")
    m.notNowAI()
    runCurrent()
    assertFalse(m.state.value.aiConsentAsked)
    assertEquals("""{"version":"5"}""", String(transport.requestsTo("POST /v1/me/ai-consent/upgrade-seen").single().body!!))
    assertTrue("no yes sent", transport.requestsTo("POST /v1/me/ai-consent").isEmpty())
    assertTrue("the yes stays", m.state.value.aiConsent!!.given)
    // tafs cloud kept it: the next launch reads the yes with no upgrade, and nothing shows.
    reads(given = true, consentBody = """{"consent":${consent(true, version = "5")}}""")
    assertFalse(model().state.value.aiConsentAsked)
  }

  /** An `upgrade` missing its words (no what's new) is never drawn as a part: the yes shows as given, as before. */
  @Test fun anUpgradeWithoutItsWordsShowsNothing() = runTest {
    reads(given = true, consentBody = upgraded(whatsNew = " "))
    val m = model()
    assertFalse(m.state.value.aiConsentAsked)
    assertFalse(m.state.value.aiConsent!!.upgradeDrawable)
  }

  @Test fun notNowSendsNothingAndARefusedMessageShowsTheScreenAgainInTafsCloudsWords() = runTest {
    reads(given = false)
    val m = model()
    m.notNowAI()
    assertFalse(m.state.value.aiConsentAsked)
    assertTrue(transport.requestsTo("POST /v1/me/ai-consent").isEmpty())
    transport.answer(
      "POST /v1/tafs/taf_1/messages", 403,
      """{"error":"Allow AI use first: Coach and your tafs need it to answer.","code":"ai_consent_required","consent":${consent(false, title = "Vos données et l'IA")}}""",
    )
    assertFalse(m.deliverChat("Refund order 42", "refunds-1"))
    assertTrue(m.state.value.aiConsentAsked)
    assertEquals("Vos données et l'IA", m.state.value.aiConsent!!.words.title)
  }

  @Test fun notNowHoldsForTheSessionAccountReadingItAgainDoesNotBringTheScreenBack() = runTest {
    reads(given = false)
    val m = model()
    m.notNowAI()
    m.loadAIConsent()
    assertFalse(m.state.value.aiConsentAsked)
    assertFalse(m.state.value.aiConsent!!.given)
  }

  @Test fun aRefusedMessageGoesBackInTheBoxWithNoNotSentRow() = runTest {
    reads(given = false)
    val m = model()
    m.notNowAI()
    transport.answer(
      "POST /v1/tafs/taf_1/messages", 403,
      """{"error":"Allow AI use first: Coach and your tafs need it to answer.","code":"ai_consent_required","consent":${consent(false)}}""",
    )
    var back: String? = null
    m.sendChat("Refund order 42", "refunds-1") { back = it }
    testScheduler.runCurrent()
    assertEquals("Refund order 42", back)
    assertTrue(m.state.value.chatUnsent["refunds-1"].orEmpty().isEmpty())
    // The screen says why: no line under the box as well (as on iPhone).
    assertNull(m.state.value.chatErrors["refunds-1"])
    assertTrue(m.state.value.aiConsentAsked)
  }

  @Test fun withNoWordsToDrawNothingShows() = runTest {
    reads(given = false, consentBody = """{"consent":{"given":false,"version":"1","words":{"title":"","lines":[],"allow":"","not_now":"","withdraw":"","given":""}}}""")
    val m = model()
    assertFalse(m.state.value.aiConsentAsked)
    assertNull(m.state.value.aiConsent)
    transport.answer("POST /v1/tafs/taf_1/messages", 403, """{"error":"no","code":"ai_consent_required","consent":{"given":false,"version":"1","words":{}}}""")
    assertFalse(m.deliverChat("Refund order 42", "refunds-1"))
    assertFalse(m.state.value.aiConsentAsked)
  }

  @Test fun wordsChangedSinceTheyReadThemComeBackToReadAgain() = runTest {
    reads(given = false)
    val m = model()
    transport.answer("POST /v1/me/ai-consent", 409, """{"error":"the consent's words changed: read them again","consent":${consent(false, version = "2")}}""")
    transport.answer(consentRoute, 200, """{"consent":${consent(false, version = "2")}}""")
    m.allowAI()
    assertEquals("2", m.state.value.aiConsent!!.version)
    assertFalse(m.state.value.aiConsent!!.given)
    assertTrue(m.state.value.aiConsentAsked)
    assertEquals("the consent's words changed: read them again", m.state.value.aiConsentError)
  }

  @Test fun withdrawingInAccountIsTafsCloudsToKeep() = runTest {
    reads(given = true)
    val m = model()
    transport.answer("DELETE /v1/me/ai-consent", 200, """{"consent":${consent(false)}}""")
    m.withdrawAI()
    assertEquals(1, transport.requestsTo("DELETE /v1/me/ai-consent").size)
    assertFalse(m.state.value.aiConsent!!.given)
    assertFalse(m.state.value.aiConsentAsked)
    assertNull(m.state.value.aiConsentError)
  }
}
