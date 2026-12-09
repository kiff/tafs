package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import bot.tafs.app.app.ASK_OWNER
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.ReplyWaiting
import bot.tafs.app.kiff.ReplyWaitingWords
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.SetupOption
import bot.tafs.app.kiff.YourTurnTaf
import bot.tafs.app.model.Words
import bot.tafs.app.views.ASK_OWNER_CARD
import bot.tafs.app.views.AskOwnerCard
import bot.tafs.app.views.NeedsYouView
import bot.tafs.app.views.REPLY_WAITING
import bot.tafs.app.views.askOwnerOptionTag
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A taf's question as the person sees it (docs/android-app.md › A taf's question): in the taf's chat, the taf's own words and choices,
 * a choice answering it as an `ask_owner` answer; and in Needs you, tafs cloud's row, which opens the taf. The screen never says
 * nothing waits while a question does.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class TafQuestionCardTest {
  @get:Rule val compose = createComposeRule()

  private val card = SetupComponent(type = ASK_OWNER, id = "q1", text = "Which shop should I search?",
    options = listOf(SetupOption(label = "Decathlon", value = "decathlon"), SetupOption(label = "Fnac", value = "fnac")))

  @Test fun aChoiceAnswersTheQuestionAsTheTafsOwnCard() {
    val answers = mutableListOf<Triple<String, String, String>>()
    compose.setContent { TafsTheme { AskOwnerCard(card, answered = null, error = null) { t, id, a -> answers += Triple(t, id, a) } } }
    compose.onNodeWithText("Which shop should I search?").assertExists()
    compose.onNodeWithTag(askOwnerOptionTag("fnac")).performClick()
    assertEquals(listOf(Triple(ASK_OWNER, "q1", "fnac")), answers)
  }

  @Test fun anAnsweredQuestionShowsItsAnswerAndNoChoices() {
    compose.setContent { TafsTheme { AskOwnerCard(card, answered = "You chose Fnac", error = null) { _, _, _ -> } } }
    compose.onNodeWithText("You chose Fnac").assertExists()
    compose.onAllNodesWithTag(askOwnerOptionTag("decathlon")).assertCountEquals(0)
    compose.onAllNodesWithTag(askOwnerOptionTag("fnac")).assertCountEquals(0)
  }

  @Test fun aQuestionWithNoChoicesIsJustItsWordsAnsweredInTheChat() {
    val words = card.copy(options = null)
    compose.setContent { TafsTheme { AskOwnerCard(words, answered = null, error = null) { _, _, _ -> } } }
    compose.onNodeWithTag(ASK_OWNER_CARD + "q1").assertExists()
    compose.onNodeWithText("Which shop should I search?").assertExists()
    compose.onAllNodesWithText("Decathlon").assertCountEquals(0)
  }

  private val waiting = ReplyWaiting(taf = YourTurnTaf("taf-aaaa0000000000000000", "Refunds"), run = "run_1", session = "sess_1", card = "q1",
    question = "Which shop should I search?", words = ReplyWaitingWords(line = "Refunds asks: \"Which shop should I search?\"", open = "Open"))

  @Test fun needsYouListsTheQuestionInTafsCloudsWordsAndOpenOpensTheTaf() {
    val opened = mutableListOf<String>()
    compose.setContent {
      TafsTheme { NeedsYouView(AppState(mode = Mode.kiff), onAnswer = { _, _ -> }, repliesWaiting = listOf(waiting), onReplyWaiting = { opened += it.run }) }
    }
    compose.onNodeWithText("Refunds asks: \"Which shop should I search?\"").assertExists()
    compose.onNodeWithTag(REPLY_WAITING + "run_1").assertExists()
    compose.onNodeWithText("Open").performClick()
    assertEquals(listOf("run_1"), opened)
    // A question alone still waits on the person: the screen never says nothing does.
    compose.onAllNodesWithText(Words.NeedsYou.nothingWaiting).assertCountEquals(0)
  }

  @Test fun withNoWayToOpenItTheRowIsntDrawn() {
    compose.setContent { TafsTheme { NeedsYouView(AppState(mode = Mode.kiff), onAnswer = { _, _ -> }, repliesWaiting = listOf(waiting), onReplyWaiting = null) } }
    compose.onAllNodesWithTag(REPLY_WAITING + "run_1").assertCountEquals(0)

  }
}
