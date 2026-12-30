package bot.tafs.app

import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppModel
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Access
import bot.tafs.app.kiff.Account
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.model.Words
import bot.tafs.app.views.ASK_TAF_GONE
import bot.tafs.app.views.ASK_TAF_OPEN
import bot.tafs.app.views.AskTafCard
import java.time.Instant
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * Coach's card naming the taf that does a job (`ask_taf {taf_id, text}`): its chat opens with the person's words in the box, and
 * nothing is sent; the person sends it there. A taf they may not use has no button, and one that isn't theirs says it's gone.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class AskTafTest {
  @get:Rule val compose = createComposeRule()

  private val t0 = Instant.parse("2026-12-30T09:00:00Z")
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val words = "Order two boxes of blue pens for the office"

  @Before fun wordsOn() {
    RuntimeEnvironment.setQualifiers("en-w411dp-h2400dp-xhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  /** Home as tafs cloud sends it: who may ask each taf is its `may_ask` ([buyerAsk], [payrollAsk]: absent when null). */
  // Each value is written into Home as JSON, as given: a Boolean as true or false, a String as it stands ("\"true\"", "{}").
  private fun reads(buyerAsk: Any? = true, payrollAsk: Any? = false) {
    fun ask(v: Any?) = v?.let { ""","may_ask":$it""" }.orEmpty()
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme"}""")
    transport.answer(
      "GET /v1/home", 200,
      """{"tafs":[{"id":"taf_1","name":"Office buyer","kiff_agent":"buyer-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}${ask(buyerAsk)}},""" +
        """{"id":"taf_2","name":"Payroll","kiff_agent":"payroll-1","color":2,"state":"idle","card":{"ids":["c2"],"active":true}${ask(payrollAsk)}}],"others":[],"removing":[]}""",
    )
    transport.answer("GET /v1/me/access", 200, """{"agents":{"buyer-1":{"use":true,"oversee":true,"manage":true},"payroll-1":{"use":false,"oversee":true,"manage":false}}}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
  }

  private suspend fun TestScope.model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { t0.plusMillis(currentTime) }, start = false, scope = backgroundScope)
      .also { it.restore() }
  }

  private fun TestScope.settle() = repeat(30) {
    testScheduler.advanceTimeBy(100)
    testScheduler.runCurrent()
  }

  private fun AppModel.draft(id: String) = state.value.drafts[state.value.chatKey(id)]

  /** The words go in the taf's own box, and nothing is sent anywhere. Fails when the draft isn't set (plant: no setDraft). */
  @Test fun itsChatOpensWithTheWordsReadyAndNothingIsSent() = runTest {
    reads()
    val m = model()
    settle()
    assertEquals("buyer-1", m.openTafChatWith("taf_1", words))
    assertEquals(words, m.draft("buyer-1"))
    assertTrue("nothing sent", transport.requests.none { it.method == "POST" && it.url.contains("/messages") })
  }

  /** What they had typed there stays, after the words; a second tap doesn't add them twice. */
  @Test fun whatTheyTypedStaysAndASecondTapAddsNothing() = runTest {
    reads()
    val m = model()
    settle()
    m.setDraft("buyer-1", "and a stapler")
    m.openTafChatWith("taf_1", words)
    assertEquals("$words\n\nand a stapler", m.draft("buyer-1"))
    m.openTafChatWith("taf_1", words)
    assertEquals("$words\n\nand a stapler", m.draft("buyer-1"))
  }

  /** A taf tafs cloud doesn't say they may ask, or one not in their list, opens nothing and changes no box (plant: the check removed). */
  @Test fun aTafTheyMayNotUseOrDontHaveOpensNothing() = runTest {
    reads()
    val m = model()
    settle()
    assertNull(m.openTafChatWith("taf_2", words))
    assertNull(m.draft("payroll-1"))
    assertNull(m.openTafChatWith("taf_9", words))
  }

  /**
   * Who may ask a taf is tafs cloud's word alone, never the app's own reading of the rights: KIFF's `use` here says the opposite of
   * `may_ask` for both, and `may_ask` decides; a Home with none offers nothing.
   */
  @Test fun whoMayAskIsTafsCloudsWord() = runTest {
    reads(buyerAsk = false, payrollAsk = true)
    val m = model()
    settle()
    assertNull(m.openTafChatWith("taf_1", words))
    assertEquals("payroll-1", m.openTafChatWith("taf_2", words))
    reads(buyerAsk = null, payrollAsk = null)
    val older = model()
    settle()
    assertNull(older.openTafChatWith("taf_1", words))
  }

  // Only a JSON true says yes, as the iPhone, iPad and Windows read it: a quoted "true" is no button, and a shape that's
  // neither is no button too, with the rest of Home read.
  @Test fun onlyAJsonTrueSaysThePersonMayAsk() = runTest {
    reads(buyerAsk = "\"true\"", payrollAsk = "{}")
    val m = model()
    settle()
    assertEquals(listOf("Office buyer", "Payroll"), m.state.value.tafs.map { it.name })
    assertNull(m.openTafChatWith("taf_1", words))
    assertNull(m.openTafChatWith("taf_2", words))
  }

  private val buyer = Taf(id = "buyer-1", name = "Office buyer", job = "Buy", tools = emptyList(), colorIndex = 1, card = Card(emptyList(), "You"), cloudId = "taf_1")

  // KIFF's `use` says the opposite of `may_ask`, so a button drawn by the app's own reading of the rights fails these tests.
  private fun state(use: Boolean, listed: Boolean = true) = AppState(
    mode = Mode.kiff, ready = true, listLoaded = true, tafs = if (listed) listOf(buyer.copy(mayAsk = use)) else emptyList(),
    kiffAccount = Account("t_01", "acme", capabilities = listOf("cards.manage")),
    access = mapOf("buyer-1" to Access(use = !use, oversee = true, manage = !use)),
  )

  private val card = SetupComponent(type = "ask_taf", id = "ask-1", text = words, tafId = "taf_1")

  @Test fun theCardNamesTheTafAndItsButtonOpensIt() {
    val opened = mutableListOf<Pair<String, String>>()
    val s = mutableStateOf(state(use = true))
    compose.setContent { TafsTheme { AskTafCard(card, s.value) { id, w -> opened += id to w } } }
    compose.onNodeWithText("Office buyer", ignoreCase = true).assertExists()
    compose.onNodeWithText(words).assertExists()
    compose.onNodeWithTag(ASK_TAF_OPEN).performClick()
    assertEquals(listOf("taf_1" to words), opened)
  }

  @Test fun aTafTheyMayNotUseHasNoButton() {
    compose.setContent { TafsTheme { AskTafCard(card, state(use = false)) { _, _ -> } } }
    compose.onNodeWithTag(ASK_TAF_OPEN).assertDoesNotExist()
  }

  @Test fun aTafNotInTheirListSaysItsGone() {
    compose.setContent { TafsTheme { AskTafCard(card, state(use = true, listed = false)) { _, _ -> } } }
    compose.onNodeWithTag(ASK_TAF_OPEN).assertDoesNotExist()
    compose.onNodeWithTag(ASK_TAF_GONE).assertExists()
    compose.onNodeWithText(Words.Taf.gone).assertExists()
  }
}
