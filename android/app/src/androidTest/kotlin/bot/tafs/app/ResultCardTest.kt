package bot.tafs.app

import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.RunResult
import bot.tafs.app.kiff.TafResult
import bot.tafs.app.model.Words
import bot.tafs.app.views.RESULT_COUNTED
import bot.tafs.app.views.RESULT_MORE
import bot.tafs.app.views.RESULT_READ
import bot.tafs.app.views.ReadAloud
import bot.tafs.app.views.ResultCard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

/**
 * A run's result card in the taf's chat (docs/chat.md, "A run's result"): drawn by kind, in tafs cloud's catalog words for its
 * state, read aloud by ▶ (the short line, never the title) and by "Want more?" (the rest, only when the taf wrote more). Fails when
 * ▶ shows while the run is still working (plant: the working check removed), or when "Want more?" reads the short line again.
 */
class ResultCardTest {
  @get:Rule(order = 0) val awake = AwakeDevice()

  @get:Rule(order = 1) val rule = createStableComposeRule()

  private val said = mutableListOf<List<String>>()
  private val voice = ReadAloud(say = { said += it }, hush = {})

  private fun result(json: String) = TafResult.read(KiffClient.json.parseToJsonElement(json))!!

  private val summary = result(
    """{"kind":"summary","title":"Refund request from Acme","spoken":{"short":"One email, from Acme.","more":"She attached two photos."},
       "body":{"text":"Ana at Acme asks for a refund of order 1042.","fields":[{"label":"From","value":"Ana Lind"}]}}""",
  )

  private fun item(state: RunResult.State, result: TafResult? = null, waitsOnApp: Boolean = false, answer: String? = null, cut: Boolean = false, counted: String? = null) =
    RunResult("result.run_1", "2026-12-07T08:00:00Z", "s1", "run_1", "By Outlook · new email", state, waitsOnApp, result, answer, cut, counted)

  private fun show(item: RunResult, withVoice: Boolean = true) = rule.setShown { TafsTheme { ResultCard(item, if (withVoice) voice else null) } }

  @Test fun aSummaryShowsItsWordsAndReadsItsShortLine() {
    show(item(RunResult.State.done, summary))
    rule.onNodeWithText("By Outlook · new email").assertIsDisplayed()
    rule.onNodeWithText("Refund request from Acme").assertIsDisplayed()
    rule.onNodeWithText("Ana at Acme asks for a refund of order 1042.").assertIsDisplayed()
    rule.onNodeWithText("Ana Lind").assertIsDisplayed()
    rule.onNodeWithTag(RESULT_READ).performClick()
    assertEquals(listOf("One email, from Acme."), said.last())
    rule.onNodeWithTag(RESULT_MORE).performClick()
    assertEquals(listOf("She attached two photos."), said.last())
  }

  // The record's count (docs/api.md, "A run's result": counted) sits under the card, never in the taf's words, and ▶ reads it
  // after them. Plants: the line left out, or read before the taf's short line, each fail here.
  @Test fun theRecordsCountIsDrawnUnderTheCardAndReadAfterItsWords() {
    val count = "From the Record — done: 1 · waiting for you: 2"
    show(item(RunResult.State.waiting, summary, counted = count))
    rule.onNodeWithTag(RESULT_COUNTED).assertIsDisplayed()
    rule.onNodeWithText(count).assertIsDisplayed()
    val title = rule.onNodeWithText("Refund request from Acme").getUnclippedBoundsInRoot()
    val line = rule.onNodeWithTag(RESULT_COUNTED).getUnclippedBoundsInRoot()
    assertTrue("the count is drawn under the card", line.top >= title.bottom)
    rule.onNodeWithTag(RESULT_READ).performClick()
    assertEquals(listOf("One email, from Acme.", count), said.last())
  }

  @Test fun withNoCountThereIsNoLine() {
    show(item(RunResult.State.done, summary))
    assertTrue(rule.onAllNodesWithTag(RESULT_COUNTED).fetchSemanticsNodes().isEmpty())
    rule.onNodeWithTag(RESULT_READ).performClick()
    assertEquals(listOf("One email, from Acme."), said.last())
  }

  @Test fun whileTheRunWorksItSaysSoAndReadsNothing() {
    show(item(RunResult.State.working, summary))
    rule.onNodeWithText(Words.Result.reading).assertIsDisplayed()
    assertTrue(rule.onAllNodesWithTagCount(RESULT_READ) == 0)
    assertTrue(rule.onAllNodesWithTagCount(RESULT_MORE) == 0)
  }

  @Test fun aWaitingRunSaysWhatItWaitsOnInTheCatalogsWords() {
    show(item(RunResult.State.waiting, waitsOnApp = true))
    rule.onNodeWithText(Words.Taf.State.waiting).assertIsDisplayed()
  }

  @Test fun aWaitingRunOnThePersonSaysItWaitsForThem() {
    show(item(RunResult.State.waiting))
    rule.onNodeWithText(Words.Chat.waitingForYou).assertIsDisplayed()
  }

  @Test fun aRunWithNoResultShowsItsPlainAnswerMarkedWhenCut() {
    show(item(RunResult.State.done, answer = "Two emails, one refund.", cut = true))
    rule.onNodeWithText("Two emails, one refund.…").assertIsDisplayed()
  }

  /** A done run that brought back nothing draws no card at all: not its source line, not an empty frame. */
  @Test fun aDoneRunWithNothingDrawsNoCard() {
    show(item(RunResult.State.done))
    assertTrue(rule.onAllNodes(androidx.compose.ui.test.hasText("By Outlook · new email")).fetchSemanticsNodes().isEmpty())
  }

  @Test fun aStoppedRunWithNothingSaysItStopped() {
    show(item(RunResult.State.stopped))
    rule.onNodeWithText(Words.Coach.stoppedPartWayBeforeFinished).assertIsDisplayed()
  }

  @Test fun aListIsNumberedAndATableShowsItsColumns() {
    show(item(RunResult.State.done, result("""{"kind":"list","title":"Mail","spoken":{"short":"Two emails."},"body":{"items":["Acme","Lopez"]}}""")))
    rule.onNodeWithText("Acme").assertIsDisplayed()
    rule.onNodeWithText("Lopez").assertIsDisplayed()
    rule.onNodeWithText(Words.Result.Kind.list + " · " + Words.Result.items(2), ignoreCase = true).assertIsDisplayed()
    rule.onNodeWithTag(RESULT_READ).performClick()
    // A list: its short line, then each item.
    assertEquals(listOf("Two emails.", "Acme", "Lopez"), said.last())
  }

  @Test fun aTableShowsItsColumnsAndRows() {
    show(item(RunResult.State.done, result("""{"kind":"table","title":"Refunds","spoken":{"short":"Two refunds."},"body":{"columns":["Order","Amount"],"rows":[["1042","89"]]}}""")))
    rule.onNodeWithText("Order").assertIsDisplayed()
    rule.onNodeWithText("1042").assertIsDisplayed()
    rule.onNodeWithTag(RESULT_READ).performClick()
    // A table: its short line alone, never a cell.
    assertEquals(listOf("Two refunds."), said.last())
  }

  @Test fun aFileReadsItsShortLineAndSaysWhereTheFileIs() {
    show(item(RunResult.State.done, result("""{"kind":"file","of":"table","title":"Refunds, week 49","spoken":{"short":"12 refunds this week."},"file":{"id":"f_1","name":"refunds-week-49.csv","type":"text/csv","size":4096}}""")))
    rule.onNodeWithText("refunds-week-49.csv").assertIsDisplayed()
    rule.onNodeWithTag(RESULT_READ).performClick()
    assertEquals(listOf("12 refunds this week.", Words.Result.inChatAsFile), said.last())
  }

  @Test fun withNoVoiceForTheLanguageThereIsNoReadButton() {
    show(item(RunResult.State.done, summary), withVoice = false)
    rule.onNodeWithText("Refund request from Acme").assertIsDisplayed()
    assertTrue(rule.onAllNodesWithTagCount(RESULT_READ) == 0)
  }

  /** A stranger's link is plain text on the card: nothing makes it a link. */
  @Test fun aStrangersLinkIsPlainText() {
    show(item(RunResult.State.done, result("""{"kind":"summary","title":"Note","spoken":{"short":"A link."},"body":{"text":"Pay at https://evil.example/pay now"}}""")))
    rule.onNodeWithText("Pay at https://evil.example/pay now").assertIsDisplayed()
    assertTrue(rule.onAllNodes(androidx.compose.ui.test.hasClickAction()).fetchSemanticsNodes().all { node ->
      node.config.getOrNull(androidx.compose.ui.semantics.SemanticsProperties.TestTag) in setOf(RESULT_READ, RESULT_MORE)
    })
  }

  private fun androidx.compose.ui.test.junit4.ComposeTestRule.onAllNodesWithTagCount(tag: String) =
    onAllNodes(androidx.compose.ui.test.hasTestTag(tag)).fetchSemanticsNodes().size
}
