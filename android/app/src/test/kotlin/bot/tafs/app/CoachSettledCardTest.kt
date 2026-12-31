package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.assertIsDisplayed
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.CardAnswer
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupChoice
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.SetupQuestion
import bot.tafs.app.model.CoachWords
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.QuestionsCard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * A question card that's settled without a tap, as tafs cloud serves it: answered in the person's own words (`wrote`), or taken
 * back by Coach (`taken_back`, which tafs cloud serves as `no_answer`). Each folds to one line with no choice left to tap, and a
 * card Coach took back never reads as answered: Coach takes a card back for any reason.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class CoachSettledCardTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  /** The answer as tafs cloud's handler serves it, read as the app reads it (`TafsCloud`'s decoding). */
  private fun served(json: String): CardAnswer =
    KiffClient.json.decodeFromString(CardAnswer.serializer(), json)

  private val card = SetupComponent(type = "questions", id = "limits", questions = listOf(
    SetupQuestion("each", "How much may it spend each time?", listOf(SetupChoice("5", "€5"), SetupChoice("50", "€50"))),
  ))

  @Test fun answeredInWordsReadsSo() {
    // contracts/coach-conversation.json's own `wrote` answer.
    val a = served("""{"state":"wrote","words":"Up to €5 each, €50 a day","at":"2026-10-16T12:00:20.000Z"}""")
    assertEquals(false, a.takenBack)
    assertEquals(Words.Coach.Answer.wrote, CoachWords.answered(a))
  }

  @Test fun takenBackDrawsTafsCloudsWordsNeverAnswered() {
    val a = served("""{"state":"no_answer","words":"Taken back by Coach","at":"2026-12-31T10:00:00.000Z","taken_back":true}""")
    assertEquals(true, a.takenBack)
    assertEquals("Taken back by Coach", CoachWords.answered(a))
  }

  @Test fun takenBackWithNoWordsYetSaysCoachChangedIt() {
    // tafs cloud before it sends words for it (handler.ts): a question card Coach took back comes with none of its own. It reads
    // as Coach having changed it, never as answered in words, and never as a card nobody answered.
    val a = served("""{"state":"no_answer","words":"","at":"2026-12-31T10:00:00.000Z","taken_back":true}""")
    assertEquals(Words.Coach.setupChangedRequestSeeBelow, CoachWords.answered(a))
    assertNotEquals(Words.Coach.Answer.wrote, CoachWords.answered(a))
    assertNotEquals(Words.Coach.Answer.noAnswer, CoachWords.answered(a))
  }

  @Test fun noAnswerWithoutTheFlagIsUnchanged() {
    assertEquals(Words.Coach.Answer.noAnswer, CoachWords.answered(served("""{"state":"no_answer","words":""}""")))
    assertEquals("€50", CoachWords.answered(served("""{"state":"answered","words":"€50"}""")))
  }

  @Test fun aSettledQuestionCardShowsItsLineAndNoChoice() {
    val line = CoachWords.answered(served("""{"state":"no_answer","words":"Taken back by Coach","taken_back":true}"""))
    compose.setContent { TafsTheme { QuestionsCard(card, line, null) { _, _, _ -> } } }
    compose.onNodeWithText("Taken back by Coach").assertIsDisplayed()
    assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasText("€50")).fetchSemanticsNodes().size)
    assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasText("How much may it spend each time?")).fetchSemanticsNodes().size)
  }
}
