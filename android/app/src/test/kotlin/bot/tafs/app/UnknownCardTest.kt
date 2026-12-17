package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.UNKNOWN_CARD
import bot.tafs.app.views.UNKNOWN_CARD_BY
import bot.tafs.app.views.UnknownCard
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A card of a kind this app can't draw is never left out of the chat silently: it may wait on the person (an install to approve,
 * a line to claim). The chat says it's there, to open on another device or after an update, with when it stops waiting.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class UnknownCardTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  @Test fun aCardOfAKindThisAppDoesntKnowIsKeptInTheThread() = runTest {
    val transport = FakeTransport()
    transport.answer(
      "GET /v1/tafs/setup_1/conversation", 200,
      """{"messages":[],"components":[
           {"at":"2026-12-17T00:24:51Z","session":"s1","run":"r1","component":{"type":"knob","id":"knob-v3","taf_id":"taf_1","version":3}},
           {"at":"2026-12-17T00:24:52Z","session":"s1","run":"r1","component":{"type":"install_later","id":"x1","expires":"2026-12-17T00:34:52Z"}}]}""",
    )
    val thread = TafsCloud(transport, token = "at_1").conversation("setup_1")
    assertEquals(listOf("knob-v3", "x1"), thread.components.map { it.component.id })
    assertEquals("2026-12-17T00:34:52Z", thread.components.last().component.expires)
    assertTrue("knob" in SetupComponent.KINDS)
  }

  @Test fun itSaysToOpenItOnAnotherDeviceAndWhenItStopsWaiting() {
    val c = KiffClient.json.decodeFromString(SetupComponent.serializer(), """{"type":"install_later","id":"x1","expires":"2026-12-17T00:34:52Z"}""")
    compose.setContent { TafsTheme { UnknownCard(c) } }
    compose.onNodeWithTag(UNKNOWN_CARD).assertIsDisplayed()
    // The card's own words for its time, whatever today is where the test runs: the day rule itself is AnswerByDayTest's.
    compose.onNodeWithTag(UNKNOWN_CARD_BY).assertTextEquals(Words.NeedsYou.answerBy(bot.tafs.app.model.answerByWords(java.time.Instant.parse("2026-12-17T00:34:52Z"))))
  }

  @Test fun withNoTimeItSaysOnlyWhereToOpenIt() = saysOnlyWhere(null)

  @Test fun withATimeThatDoesntReadItSaysOnlyWhereToOpenIt() = saysOnlyWhere("soon")

  private fun saysOnlyWhere(expires: String?) {
    val c = SetupComponent(type = "install_later", id = "x1", expires = expires)
    compose.setContent { TafsTheme { UnknownCard(c) } }
    compose.onNodeWithTag(UNKNOWN_CARD).assertIsDisplayed()
    assertEquals(0, compose.onAllNodes(hasTestTag(UNKNOWN_CARD_BY)).fetchSemanticsNodes().size)
  }
}
