package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.APPROVE_PAGE
import bot.tafs.app.app.AppModel
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.WelcomeAnswer
import bot.tafs.app.model.FlowWords
import bot.tafs.app.model.Res
import bot.tafs.app.model.WelcomeFlow
import bot.tafs.app.model.Words
import bot.tafs.app.views.FIRST_CARD_GO
import bot.tafs.app.views.FIRST_CARD_LEAVE
import bot.tafs.app.views.FIRST_CARD_OTHER
import bot.tafs.app.views.FirstCardContent
import java.io.File
import java.time.Instant
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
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
 * The first Card's page (contracts/flows/welcome.json, `first_card`; docs/onboarding.md): at the first approval of a taf's Card,
 * that Card on a page of its own, only while tafs cloud's `first_card.show` is exactly true. Not now and Change something approve
 * nothing; Looks right goes on. The app never counts approved tafs itself.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class FirstCardTest {
  @get:Rule val compose = createComposeRule()

  private val t0 = Instant.parse("2026-12-30T09:00:00Z")
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val draft = """{"id":"dr_1","agent_id":"buyer-1","status":"draft","version":"v3","cards":[{"grants":[{"action":"create_order","title":"Place an order"}],"lines":["Place an order"]}]}"""
  private val card = SetupComponent(type = "approval", id = "approve-1", draft = "dr_1")
  private val flow = WelcomeFlow.parse(File("../../contracts/flows/welcome.json").readText())!!

  /** tafs cloud's answer for [name] in `contracts/welcome.json`, as its own test wrote it. */
  private fun case(name: String): String {
    val cases = KiffClient.json.parseToJsonElement(File("../../contracts/welcome.json").readText()).jsonObject.getValue("cases").jsonArray
    return cases.map { it.jsonObject }.single { it.getValue("name").jsonPrimitive.content == name }.getValue("body").toString()
  }

  /** None approved yet, and after KIFF told tafs cloud of their first Card yes. */
  private val noneYet get() = case("a person who hasn't seen it")
  private val approvedOne get() = case("after KIFF told tafs cloud of their first Card yes")

  @Before fun words() {
    RuntimeEnvironment.setQualifiers("en-w411dp-h2400dp-xhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  private suspend fun TestScope.model(welcome: String): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["cards.manage"]}""")
    transport.answer("GET /v1/me/welcome", 200, welcome)
    transport.answer("GET /v1/me/agent-drafts/dr_1", 200, draft)
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { t0.plusMillis(currentTime) }, start = false, scope = backgroundScope)
      .also { it.restore(); it.loadWelcome(); it.loadDraft("dr_1"); runCurrent() }
  }

  private fun confirms() = transport.requests.count { it.method == "POST" && it.url.contains("/confirm") }

  /** No approved Card yet, by tafs cloud's word: Approve shows the page first, and asks KIFF nothing (plant: no firstCardFirst). */
  @Test fun theFirstApprovalShowsItsCardFirstAndAsksNothing() = runTest {
    val m = model(noneYet)
    m.startApproval(card, null, "v3")
    runCurrent()
    assertNotNull(m.firstCard.value)
    assertEquals(0, confirms())
  }

  /** Not now and Change something leave it with nothing approved; it shows again at the next Approve. */
  @Test fun notNowAndChangeSomethingApproveNothing() = runTest {
    val m = model(noneYet)
    for (to in listOf("back", "coach")) {
      m.startApproval(card, null, "v3")
      runCurrent()
      assertNotNull(to, m.firstCard.value)
      m.answerFirstCard(to)
      runCurrent()
      assertNull(m.firstCard.value)
      assertEquals(0, confirms())
    }
  }

  /** Looks right goes on, and the page isn't shown again in this session. */
  @Test fun looksRightGoesOnAndIsntAskedAgain() = runTest {
    val m = model(noneYet)
    m.startApproval(card, null, "v3")
    runCurrent()
    m.answerFirstCard(APPROVE_PAGE)
    runCurrent()
    assertNull(m.firstCard.value)
    m.startApproval(card, null, "v3")
    runCurrent()
    assertNull("shown once", m.firstCard.value)
  }

  /**
   * A first taf whose draft KIFF reads with no Card to issue (`no_tools`, the flow's `no_card`): no page, since it would show a
   * Card with nothing in it under an approval that says there's none (plant: no `noTools` in firstCardFirst).
   */
  @Test fun aFirstTafWithNoCardShowsNoPage() = runTest {
    val m = model(noneYet)
    transport.answer("GET /v1/me/agent-drafts/dr_2", 200, """{"id":"dr_2","agent_id":"brief-1","status":"draft","version":"v1","cards":[],"no_tools":true}""")
    m.loadDraft("dr_2")
    runCurrent()
    m.startApproval(SetupComponent(type = "approval", id = "approve-2", draft = "dr_2"), null, "v1")
    runCurrent()
    assertNull(m.firstCard.value)
    // The page still shows for a taf that has a Card: this person hasn't approved one yet.
    m.startApproval(card, null, "v3")
    runCurrent()
    assertNotNull(m.firstCard.value)
  }

  /** tafs cloud says one was approved, or says nothing (an older one): no page. */
  @Test fun noPageUnlessTafsCloudSaysNoneWasApproved() = runTest {
    // An older tafs cloud says nothing of it.
    for (welcome in listOf(approvedOne, """{"welcome":{"show":false}}""")) {
      transport.reset()
      val m = model(welcome)
      m.startApproval(card, null, "v3")
      runCurrent()
      assertNull(welcome, m.firstCard.value)
    }
  }

  /** Only `show` exactly true counts, as the flow's other reads do. */
  @Test fun onlyAShowThatIsTrueCounts() {
    fun shows(body: String) = KiffClient.json.decodeFromString(WelcomeAnswer.serializer(), body).firstCardShows
    assertTrue(shows("""{"first_card":{"show":true}}"""))
    assertFalse(shows("""{"first_card":{"show":"true"}}"""))
    assertFalse(shows("""{"first_card":{"show":false}}"""))
    assertFalse(shows("""{"first_card":true}"""))
    assertFalse(shows("""{}"""))
  }

  /** The page is the flow's, with words this app can say, and its buttons go where the flow says. */
  @Test fun thePageDrawsItsCardAndItsButtonsGoWhereTheFlowSays() {
    val page = flow.firstCard!!
    assertTrue(FlowWords.canSay(page))
    val parsed = KiffClient.json.decodeFromString(bot.tafs.app.kiff.AgentDraft.serializer(), draft)
    val went = mutableListOf<String>()
    compose.setContent { TafsTheme { FirstCardContent(page, parsed) { went += it } } }
    compose.onNodeWithText(Words.Welcome.cardTitle).assertExists()
    compose.onAllNodesWithText("Place an order").onFirst().assertExists()
    compose.onNodeWithTag(FIRST_CARD_GO).performClick()
    compose.onNodeWithTag(FIRST_CARD_OTHER).performClick()
    compose.onNodeWithTag(FIRST_CARD_LEAVE).performClick()
    assertEquals(listOf(APPROVE_PAGE, "coach", "back"), went)
  }
}
