package bot.tafs.app

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.CaseView
import bot.tafs.app.kiff.DoorCases
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.views.CaseThread
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

/**
 * One mail thread as tafs cloud serves it (docs/doors.md#cases): its message, the taf's reason under its label, the draft, and only
 * the buttons tafs cloud offers that this build can take. A signed action comes only with its prompt words; Edit opens the draft.
 */
class CaseThreadTest {
  @get:Rule(order = 0) val awake = AwakeDevice()

  @get:Rule(order = 1) val rule = createStableComposeRule()

  /** The thread sits in a scrolling page in the app, as here, so a button below the fold can be scrolled to. */
  @Composable private fun Scrolling(content: @Composable () -> Unit) = Column(Modifier.verticalScroll(rememberScrollState())) { content() }

  private fun view(actions: String) = KiffClient.json.decodeFromString(CaseView.serializer(), """
    {"id":"c-1","door":"d-1","app":"email","label":"Email","from":"ana@example.com","name":"Ana","subject":"Refund",
     "status":"waiting_on_you","at":"2026-12-06T00:10:00Z",
     "messages":[{"dir":"in","from":"ana@example.com","name":"Ana","to":"door@example.com","text":"Can I get a refund?","attachments":1,
                  "attachment_names":["receipt.pdf"],"proof":"pass","at":"2026-12-06T00:09:00Z"}],
     "proposal":{"kind":"draft","reason":{"by":"taf","label":"Note from Refunds","text":"The order is within 30 days."},
                 "draft":{"to":"ana@example.com","subject":"Re: Refund","text":"Hello Ana, yes.","text_sha256":"${DoorCases.textSha256("Hello Ana, yes.")}"}},
     "actions":$actions}
  """.trimIndent())

  /** A held draft's concerns, in tafs cloud's words, sit above Send (contracts/door-case-concerns.json); Send never comes without them. */
  @Test fun aHeldDraftsConcernsAreDrawnAboveSend() {
    val held = KiffClient.json.decodeFromString(CaseView.serializer(), """
      {"id":"c-1","door":"d-1","app":"email","label":"Email","from":"ben@partner.example","name":"Ben","subject":"Order 4471",
       "status":"waiting_on_you","at":"2026-12-06T00:10:00Z","messages":[],
       "proposal":{"kind":"draft","concerns":["it names google drive"],
                   "draft":{"to":"ben@partner.example","subject":"Re: Order 4471","text":"I filed your receipt in Google Drive.","text_sha256":"${DoorCases.textSha256("I filed your receipt in Google Drive.")}"}},
       "actions":[{"id":"send","label":"Send","signed":true,"prompt":"Send this reply to Ben (ben@partner.example)"}]}
    """.trimIndent())
    rule.setContent { TafsTheme { Scrolling { CaseThread(held, busy = false, error = null) { _, _ -> false } } } }
    val concern = rule.onNodeWithTag("case-concern").performScrollTo().assertIsDisplayed().fetchSemanticsNode().positionInRoot.y
    rule.onNodeWithText("it names google drive").assertIsDisplayed()
    val send = rule.onNodeWithText("Send").performScrollTo().fetchSemanticsNode().positionInRoot.y
    assertTrue(concern < send)
  }

  @Test fun theThreadDrawsTheMessageTheTafsReasonAndTheDraft() {
    rule.setContent { TafsTheme { Scrolling { CaseThread(view("[]"), busy = false, error = null) { _, _ -> false } } } }
    rule.onNodeWithText("Can I get a refund?").assertIsDisplayed()
    rule.onNodeWithText("receipt.pdf").assertIsDisplayed()
    rule.onNodeWithText("Note from Refunds").assertIsDisplayed()
    rule.onNodeWithText("The order is within 30 days.").assertIsDisplayed()
    rule.onNodeWithTag("case-draft-text").performScrollTo().assertIsDisplayed()
  }

  @Test fun onlyTheOfferedActionsThisBuildCanTakeAreDrawn() {
    val actions = """[{"id":"send","label":"Send","signed":true,"prompt":"Send this reply to Ana"},{"id":"edit","label":"Edit"},
      {"id":"close","label":"Close without reply"},{"id":"teleport","label":"Teleport"}]"""
    rule.setContent { TafsTheme { Scrolling { CaseThread(view(actions), busy = false, error = null) { _, _ -> false } } } }
    rule.onNodeWithTag("case-action-send").performScrollTo().assertIsDisplayed()
    rule.onNodeWithTag("case-action-edit").performScrollTo().assertIsDisplayed()
    rule.onNodeWithTag("case-action-close").performScrollTo().assertIsDisplayed()
    rule.onAllNodesWithTag("case-action-teleport").assertCountEquals(0)
  }

  @Test fun aSignedActionWithoutTafsCloudsPromptIsNotDrawnNorIsEditBesideIt() {
    val actions = """[{"id":"send","label":"Send","signed":true},{"id":"edit","label":"Edit"},{"id":"close","label":"Close without reply"}]"""
    rule.setContent { TafsTheme { Scrolling { CaseThread(view(actions), busy = false, error = null) { _, _ -> false } } } }
    rule.onAllNodesWithTag("case-action-send").assertCountEquals(0)
    rule.onAllNodesWithTag("case-action-edit").assertCountEquals(0)
    rule.onNodeWithTag("case-action-close").performScrollTo().assertIsDisplayed()
  }

  @Test fun closeGoesToTafsCloudWithNoText() {
    val taken = mutableListOf<Pair<String, String?>>()
    rule.setContent { TafsTheme { Scrolling { CaseThread(view("""[{"id":"close","label":"Close without reply"}]"""), busy = false, error = null) { a, t -> taken += a.id to t; true } } } }
    rule.onNodeWithTag("case-action-close").performScrollTo().performClick()
    rule.waitForIdle()
    assertEquals(listOf("close" to null), taken)
  }

  @Test fun editOpensTheDraftInAFieldInPlaceOfTheText() {
    val taken = mutableListOf<Pair<String, String?>>()
    val actions = """[{"id":"send","label":"Send","signed":true,"prompt":"Send this reply to Ana"},{"id":"edit","label":"Edit"}]"""
    rule.setContent { TafsTheme { Scrolling { CaseThread(view(actions), busy = false, error = null) { a, t -> taken += a.id to t; true } } } }
    rule.onNodeWithTag("case-action-edit").performScrollTo().performClick()
    rule.onNodeWithTag("case-draft-edit").performScrollTo().assertIsDisplayed()
    rule.onAllNodesWithTag("case-draft-text").assertCountEquals(0)
  }

  @Test fun doItOpensTheOwnersWordsFirstThenSendsThem() {
    val taken = mutableListOf<Pair<String, String?>>()
    rule.setContent { TafsTheme { Scrolling { CaseThread(view("""[{"id":"do_it","label":"Do it"}]"""), busy = false, error = null) { a, t -> taken += a.id to t; true } } } }
    rule.onAllNodesWithTag("case-say").assertCountEquals(0)
    rule.onNodeWithTag("case-action-do_it").performScrollTo().performClick()
    rule.onNodeWithTag("case-say").performScrollTo().assertIsDisplayed()
    assertEquals(emptyList<Pair<String, String?>>(), taken)
    rule.onNodeWithTag("case-action-do_it").performScrollTo().performClick()
    rule.waitForIdle()
    assertEquals(listOf("do_it"), taken.map { it.first })
    assertTrue(!taken[0].second.isNullOrBlank())
  }

  @Test fun whileNoNamesAreKeptTheAttachmentsAreCounted() {
    val v = view("[]").let { it.copy(messages = it.messages.map { m -> m.copy(attachmentNames = emptyList(), attachments = 2) }) }
    rule.setContent { TafsTheme { Scrolling { CaseThread(v, busy = false, error = null) { _, _ -> false } } } }
    rule.onNodeWithTag("case-attachments").performScrollTo().assertIsDisplayed()
    rule.onAllNodesWithText("receipt.pdf").assertCountEquals(0)
  }
}
