package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.foundation.layout.Box
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.runtime.CompositionLocalProvider
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Access
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.model.Words
import bot.tafs.app.views.COACH_IMPROVE_LIST
import bot.tafs.app.views.COACH_INTRO
import bot.tafs.app.views.CoachStarts
import bot.tafs.app.views.LocalCoachStartTools
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Coach's opening as the design book's page 5 proposes it on Android ("Start with the job"): what Coach can help with leads, in
 * Coach's own wash; Coach's tools stay in view under it; "Improve a taf" is said once, then each taf by its name, each still read
 * whole and still starting that taf's own conversation.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h1200dp-port")
class CoachOpeningTest {
  @get:Rule val compose = createComposeRule()

  private fun taf(id: String, name: String, cloud: String) =
    Taf(id = id, name = name, job = name, tools = emptyList(), colorIndex = 1, card = Card(emptyList(), "You"), cloudId = cloud)

  private val state = AppState(
    mode = Mode.kiff, ready = true,
    tafs = listOf(taf("refunds-1", "Refunds", "taf_1"), taf("chargebacks-1", "Chargebacks", "taf_2")),
    access = mapOf("refunds-1" to Access(use = true, manage = true), "chargebacks-1" to Access(use = true, manage = true)),
  )

  private fun draw(state: AppState, improved: MutableList<String> = mutableListOf(), tools: Boolean = true) {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      TafsTheme {
        CompositionLocalProvider(LocalCoachStartTools provides if (tools) ({ Box(Modifier.testTag("tools-card")) { androidx.compose.material3.Text("Coach's tools") } }) else null) {
          CoachStarts(state, improve = { improved += it }) {}
        }
      }
    }
  }

  @Test fun theJobLeadsThenTheToolsThenImproveATafOnce() {
    draw(state)
    val intro = compose.onNodeWithTag(COACH_INTRO).getBoundsInRoot()
    val tools = compose.onNodeWithTag("tools-card").getBoundsInRoot()
    val list = compose.onNodeWithTag(COACH_IMPROVE_LIST).getBoundsInRoot()
    assertTrue("what Coach can help with leads", intro.bottom <= tools.top)
    assertTrue("the tools stay in view, under it", tools.bottom <= list.top)
    compose.onAllNodesWithText(Words.Coach.improveATaf).assertCountEquals(1)
    compose.onNodeWithText("Refunds", useUnmergedTree = true).assertExists()
    compose.onNodeWithText("Chargebacks", useUnmergedTree = true).assertExists()
    // "Improve Refunds" is no longer repeated as text on each row...
    compose.onAllNodesWithText(Words.Coach.improveTaf("Refunds")).assertCountEquals(0)
  }

  @Test fun eachTafIsStillReadWholeAndStartsItsOwnConversation() {
    val improved = mutableListOf<String>()
    draw(state, improved)
    // ...but each row's action is still read whole, and a tap still improves that taf.
    compose.onNodeWithContentDescription(Words.Coach.improveTaf("Chargebacks")).performClick()
    compose.waitForIdle()
    assertEquals(listOf("chargebacks-1"), improved)
  }

  /**
   * Coach's conversation opened before its messages are read: never its empty start page, which would stand over the messages on
   * their way and take what's typed into that conversation, but "Loading…"; read and empty, or a new one, the start page.
   */
  @Test fun aConversationNotReadYetIsNeverDrawnAsAnEmptyOne() {
    val opened = state.copy(coachChat = "sess_1", coachFresh = false)
    assertTrue("opened, not read", bot.tafs.app.views.coachChatUnread(opened))
    assertFalse("read, and empty", bot.tafs.app.views.coachChatUnread(opened.copy(chats = mapOf(bot.tafs.app.app.COACH_CHAT to emptyList()))))
    assertFalse("a new one, started here", bot.tafs.app.views.coachChatUnread(opened.copy(coachFresh = true)))
    assertFalse("none at all", bot.tafs.app.views.coachChatUnread(state))
    val src = File("src/main/kotlin/bot/tafs/app/views/TafChatView.kt").readText()
    assertTrue("the thread asks it before the start page", "if (items.isEmpty() && tafId == COACH_CHAT && !thinking && coachChatUnread(state))" in src)
  }

  @Test fun withNothingToImproveThereIsNoHeading() {
    draw(state.copy(access = emptyMap()))
    compose.onAllNodesWithText(Words.Coach.improveATaf).assertCountEquals(0)
    compose.onNodeWithTag(COACH_INTRO).assertExists()
  }

  @Test fun theToolsCardMovesUnderTheStartsOnlyWhileTheConversationIsEmpty() {
    val src = File("src/main/kotlin/bot/tafs/app/views/CoachViews.kt").readText()
    // On top only once the conversation has begun; handed to Coach's starts while it's empty.
    assertTrue("if (toolsCard && !startsShown) CoachToolsCard(state)" in src)
    assertTrue("LocalCoachStartTools provides if (state.coachCloudId != null && !folded && !keyboard && toolsCard && startsShown)" in src)
    assertTrue("val startsShown = state.chatItems(COACH_CHAT).isEmpty() && !state.thinking(COACH_CHAT) && !coachChatUnread(state)" in src)
    // The wash is Coach's alone.
    val coach = Regex("Theme\\.coachWash\\b")
    val uses = File("src/main/kotlin").walkTopDown().filter { it.isFile && it.extension == "kt" && it.name != "Theme.kt" }.filter { coach.containsMatchIn(it.readText()) }.map { it.name }.toList()
    assertEquals(listOf("CoachChats.kt"), uses)
    assertFalse("no text repeats the action on each row", "Words.Coach.improveTaf(taf.name),\n          style" in File("src/main/kotlin/bot/tafs/app/views/CoachChats.kt").readText())
  }
}
