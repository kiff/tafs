package bot.tafs.app

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.CaseAction
import bot.tafs.app.kiff.CaseList
import bot.tafs.app.kiff.CaseRow
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.views.CASE_PILL
import bot.tafs.app.views.CASE_SOURCE
import bot.tafs.app.views.CASE_WHY
import bot.tafs.app.views.CaseRowCard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

/**
 * A case's card in Activity, drawn as an item's card is (frame 2 of the typed-items mockup, docs/doors.md#cases): its subject and
 * tafs cloud's pill, the writer's words as a quote, the facts marked for the card, the actions the card offers, and who wrote by
 * which app last. Plants: Send drawn on the card, or Do it sent on its first tap without the owner's words, each fail here.
 */
class CaseCardViewTest {
  @get:Rule(order = 0) val awake = AwakeDevice()

  @get:Rule(order = 1) val rule = createStableComposeRule()

  @Composable private fun Scrolling(content: @Composable () -> Unit) = Column(Modifier.verticalScroll(rememberScrollState())) { content() }

  private fun row(extra: String) = KiffClient.json.decodeFromString(CaseList.serializer(), """
    {"cases":[{"id":"c-1","door":"d-1","app":"email","label":"Email","from":"lea@example.com","name":"Léa Martin","subject":"Refund for a torn jacket",
     "status":"waiting_on_you","at":"2020-01-06T09:12:00Z","messages":1,
     "actions":[{"id":"send","label":"Send"},{"id":"reply_myself","label":"Reply myself","signed":true,"prompt":"Reply to Léa"},
                {"id":"do_it","label":"Do it"},{"id":"close","label":"Close"}]$extra}]}
  """.trimIndent()).cases.single()

  private val acted = mutableListOf<Pair<String, String?>>()
  private var opened = 0

  private fun show(r: CaseRow) = rule.setContent {
    TafsTheme { Scrolling { CaseRowCard(r, busy = false, open = { opened++ }) { a: CaseAction, say: String? -> acted += a.id to say; true } } }
  }

  @Test fun theCardLeadsWithWhatItHoldsAndEndsWithWhoWrote() {
    show(row(""","state":{"code":"waiting_on_you","label":"Needs you","tone":"waiting_on_you"},
      "preview":{"type":"text","text":"The jacket arrived torn. Can I get a refund?","by":"them"},
      "facts":[{"label":{"text":"Order","by":"tafs"},"display":"#4821","card":true},{"label":{"text":"Sent from","by":"tafs"},"display":"a phone"}]"""))
    rule.onNodeWithText("Refund for a torn jacket", useUnmergedTree = true).assertIsDisplayed()
    rule.onNodeWithTag(CASE_PILL, useUnmergedTree = true).assertIsDisplayed()
    rule.onNodeWithText("Needs you", useUnmergedTree = true).assertIsDisplayed()
    rule.onNodeWithText("The jacket arrived torn. Can I get a refund?", substring = true, useUnmergedTree = true).assertIsDisplayed()
    rule.onNodeWithText("#4821", useUnmergedTree = true).assertIsDisplayed()
    // A fact not marked for the card is the thread's.
    assertTrue(rule.onAllNodesWithText("a phone", useUnmergedTree = true).fetchSemanticsNodes().isEmpty())
    val source = rule.onNodeWithTag(CASE_SOURCE, useUnmergedTree = true).performScrollTo()
    source.assertIsDisplayed()
    rule.onNodeWithText("Léa Martin · Email · 6 Jan 2020", substring = true, useUnmergedTree = true).assertIsDisplayed()
    val title = rule.onNodeWithText("Refund for a torn jacket", useUnmergedTree = true).getUnclippedBoundsInRoot()
    assertTrue("who wrote comes last", source.getUnclippedBoundsInRoot().top > title.bottom)
  }

  @Test fun onlyTheActionsThatNeedNoDraftAndNoFingerprintAreOnTheCard() {
    show(row(""))
    rule.onNodeWithTag("case-card-action-do_it", useUnmergedTree = true).performScrollTo().assertIsDisplayed()
    rule.onNodeWithTag("case-card-action-close", useUnmergedTree = true).performScrollTo().assertIsDisplayed()
    // Send needs the draft and Reply myself the fingerprint: both stay on the thread.
    assertTrue(rule.onAllNodesWithTag("case-card-action-send", useUnmergedTree = true).fetchSemanticsNodes().isEmpty())
    assertTrue(rule.onAllNodesWithTag("case-card-action-reply_myself", useUnmergedTree = true).fetchSemanticsNodes().isEmpty())
  }

  @Test fun doItOpensTheOwnersWordsFirstThenSendsThem() {
    show(row(""))
    rule.onNodeWithTag("case-card-action-do_it", useUnmergedTree = true).performScrollTo().performClick()
    assertTrue("a first tap only opens the words", acted.isEmpty())
    rule.onNodeWithTag("case-card-say", useUnmergedTree = true).performScrollTo().performTextReplacement("Refund her in full")
    rule.onNodeWithTag("case-card-action-do_it", useUnmergedTree = true).performScrollTo().performClick()
    rule.waitForIdle()
    assertEquals(listOf("do_it" to "Refund her in full"), acted)
    rule.onNodeWithTag("case-card-action-close", useUnmergedTree = true).performScrollTo().performClick()
    rule.waitForIdle()
    assertEquals("close" to null, acted.last())
  }

  @Test fun aGivenUpReplysLineIsUnderTheTitle() {
    show(row(""","unsent":true,"unsent_line":"Your reply to Léa wasn't sent. You can send it again from Refunds.""""))
    val why = rule.onNodeWithTag(CASE_WHY, useUnmergedTree = true).assertIsDisplayed().getUnclippedBoundsInRoot()
    rule.onNodeWithText("Your reply to Léa wasn't sent. You can send it again from Refunds.", useUnmergedTree = true).assertIsDisplayed()
    val title = rule.onNodeWithText("Refund for a torn jacket", useUnmergedTree = true).getUnclippedBoundsInRoot()
    assertTrue("said under the title", why.top >= title.bottom)
  }

  @Test fun withNothingServedTheCardIsItsSubjectActionsAndWhoWrote() {
    show(row(""))
    rule.onNodeWithText("Refund for a torn jacket", useUnmergedTree = true).assertIsDisplayed()
    assertTrue(rule.onAllNodesWithTag(CASE_PILL, useUnmergedTree = true).fetchSemanticsNodes().isEmpty())
    rule.onNodeWithTag(CASE_SOURCE, useUnmergedTree = true).performScrollTo().assertIsDisplayed()
    rule.onNodeWithText("Refund for a torn jacket", useUnmergedTree = true).performClick()
    assertEquals(1, opened)
  }
}
