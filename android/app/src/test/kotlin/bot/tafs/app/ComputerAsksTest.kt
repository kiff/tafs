package bot.tafs.app

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onChildren
import androidx.compose.ui.test.filterToOne
import androidx.compose.ui.test.hasTestTag
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Ask
import bot.tafs.app.kiff.AskFrame
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.ASKS_UNREAD
import bot.tafs.app.views.ASK_FRAME
import bot.tafs.app.views.COMPUTER_ASKS
import bot.tafs.app.views.ComputerAsks
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A computer's open ask stands first on the Needs you tab whatever the tab shows: tafs cloud's brief or Needs you's list. On
 * customer0's phone the brief was up, the ask was read and ran out twice, and nothing on the tab drew it.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h1600dp-port")
class ComputerAsksTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private val ask = Ask(id = "ask_1", status = "open", computer = "dev_win", computerName = "Work PC", method = "POST", url = "https://api.kiff.dev/v1/me/mandates")

  /** The screen the tab shows, here a brief, with the asks handed to it as the first thing in its own scroll. */
  private fun tab(asks: List<Ask>, unread: Boolean = false, above: MutableList<Boolean> = mutableListOf()) = compose.setContent {
    TafsTheme {
      ComputerAsks(
        AppState(mode = Mode.kiff), asks, askAct = { bot.tafs.app.kiff.AskAct.NewCard }, askFrame = { AskFrame.Lines(listOf("Reads your Outlook")) },
        onAsk = { _, _, _ -> }, asksUnread = unread,
      ) { first ->
        above += first != null
        Column(Modifier.testTag("the-scroll").verticalScroll(rememberScrollState())) {
          first?.invoke()
          Text("Your brief", Modifier.testTag("the-brief"))
        }
      }
    }
  }

  @Test fun anOpenAskIsTheFirstThingOnTheTabAboveTheBrief() {
    tab(listOf(ask))
    compose.onNodeWithTag(ASK_FRAME + "ask_1").assertIsDisplayed()
    compose.onNodeWithTag("the-brief").assertIsDisplayed()
    val askTop = compose.onNodeWithTag(COMPUTER_ASKS).getUnclippedBoundsInRoot().top
    val briefTop = compose.onNodeWithTag("the-brief").getUnclippedBoundsInRoot().top
    assertTrue("the ask stands above the brief: $askTop < $briefTop", askTop < briefTop)
    compose.onNodeWithText(Words.Approval.askedFromDevice(device = "Work PC")).assertIsDisplayed()
  }

  @Test fun withNoAskTheTabIsTheBriefAloneAndToldNothingStandsAbove() {
    val above = mutableListOf<Boolean>()
    tab(emptyList(), above = above)
    compose.onNodeWithTag(COMPUTER_ASKS).assertDoesNotExist()
    compose.onNodeWithTag("the-brief").assertIsDisplayed()
    assertFalse(above.last())
  }

  @Test fun asksThatCouldntBeReadAreSaidAboveTheBriefNeverAsNothingAsked() {
    val above = mutableListOf<Boolean>()
    tab(emptyList(), unread = true, above = above)
    compose.onNodeWithTag(ASKS_UNREAD).assertIsDisplayed()
    compose.onNodeWithText(Words.NeedsYou.asksUnread).assertIsDisplayed()
    assertTrue(above.last())
  }

  /**
   * The tab's own wiring: the asks are made once, and handed to the brief and to Needs you's list as the first thing in each
   * one's own scroll (so Approve scrolls into reach with it); neither draws an ask of its own.
   */
  @Test fun theTabHandsTheAsksToTheBriefAndToNeedsYouAsTheirFirstThing() {
    val main = File("src/main/kotlin/bot/tafs/app/MainActivity.kt").readText()
    val wrap = main.indexOf("Tab.NeedsYou -> bot.tafs.app.views.ComputerAsks(")
    assertTrue("the tab makes the asks first", wrap > 0)
    assertTrue("the brief gets them", main.indexOf("BriefTab(state, briefActions, onAnswerHold = { call, answer -> model.answer(call, answer, back = true) }, first = first,", wrap) > wrap)
    assertTrue("Needs you's list gets them", main.indexOf("first = first,", wrap) > wrap)
    val brief = File("src/main/kotlin/bot/tafs/app/views/BriefView.kt").readText().replace("\r\n", "\n")
    val screen = brief.substringAfter("private fun BriefScreen(")
    assertTrue("first in the brief's scroll, above its title", screen.indexOf("first?.invoke()") in 0 until screen.indexOf("ScreenTitle(brief.words.titleShown)"))
    val needsYou = File("src/main/kotlin/bot/tafs/app/views/NeedsYouView.kt").readText()
    val list = needsYou.substringAfter("fun NeedsYouView(").substringBefore("\n@Composable")
    assertTrue("first in Needs you's list, above its title", list.indexOf("item(key = \"computer-asks\")") in 0 until list.indexOf("ScreenTitle(Words.NeedsYou.title)"))
    assertEquals("Needs you's list draws no ask of its own", -1, list.indexOf("AskPanel("))
  }

  /** Approve is always in reach: the ask scrolls with the screen it's in, never in a box of its own above it. */
  @Test fun theAskScrollsWithTheScreenItIsIn() {
    tab(listOf(ask))
    compose.onNodeWithTag("the-scroll").onChildren().filterToOne(hasTestTag(COMPUTER_ASKS)).assertExists()
  }

  /** What "This wasn't me" did stands in its own line, with no ask left, and never as a failure. */
  @Test fun thisWasntMesOutcomeIsItsOwnLineNeverAFailure() {
    val outcome = androidx.compose.runtime.mutableStateOf<bot.tafs.app.app.AskOutcome?>(bot.tafs.app.app.AskOutcome(Words.Approval.Unpaired.declined, stillIn = false))
    compose.setContent {
      TafsTheme {
        ComputerAsks(AppState(mode = Mode.kiff), emptyList(), askAct = { null }, askFrame = { null }, askOutcome = outcome.value, onAsk = { _, _, _ -> }) { first -> Column { first?.invoke() } }
      }
    }
    compose.onNodeWithTag(bot.tafs.app.views.ASK_OUTCOME).assertIsDisplayed()
    compose.onNodeWithText(Words.Approval.Unpaired.declined).assertIsDisplayed()
    compose.onNodeWithTag("ask-error").assertDoesNotExist()
    compose.onNodeWithTag(bot.tafs.app.views.ASK_ERROR_GONE).assertDoesNotExist()
    outcome.value = bot.tafs.app.app.AskOutcome(Words.Approval.Unpaired.declinedStillSignedIn, stillIn = true)
    compose.onNodeWithText(Words.Approval.Unpaired.declinedStillSignedIn).assertIsDisplayed()
    outcome.value = null
    compose.onNodeWithTag(COMPUTER_ASKS).assertDoesNotExist()
  }

  /** Its colour: the soft one when the computer is out, amber while it's still signed in and needs its person in Devices. */
  @Test fun thisWasntMesOutcomeColourFollowsKiffsWord() {
    val view = File("src/main/kotlin/bot/tafs/app/views/NeedsYouView.kt").readText()
    assertTrue(view.contains("color = if (o.stillIn) Theme.amberText else Theme.soft), modifier = Modifier.testTag(ASK_OUTCOME)"))
    val model = File("src/main/kotlin/bot/tafs/app/app/AppModel.kt").readText()
    assertTrue("never as an error", !model.contains("_askError.value = if (signedOut)"))
  }

  /** A computer's ask for a draft, drawn as ComputerAsks draws it: confirming draft dr_1 at v1, its frame KIFF's draft. */
  private fun draftAsk(draft: bot.tafs.app.kiff.AgentDraft) = compose.setContent {
    TafsTheme {
      ComputerAsks(
        AppState(mode = Mode.kiff), listOf(ask), askAct = { bot.tafs.app.kiff.AskAct.ConfirmDraft("dr_1") }, askFrame = { AskFrame.Draft(draft) },
        onAsk = { _, _, _ -> },
      ) { first -> Column { first?.invoke() } }
    }
  }

  private val readLine = bot.tafs.app.kiff.DraftLine(group = "goes_ahead", category = "read", words = "List the shop's charges: goes ahead")
  private val connectsLine = bot.tafs.app.kiff.DraftLine(group = "goes_ahead", category = "connection", words = "Connects Demo shop (the shop's account), to use: List the shop's charges")
  private val oneConnection = listOf(kotlinx.serialization.json.buildJsonObject { put("app", kotlinx.serialization.json.JsonPrimitive("demo_shop")) })

  /** Headed by KIFF's own title for the draft, for a taf this phone doesn't list yet: never "A new Card" over it. */
  @Test fun aDraftsAskIsHeadedByKiffsOwnTitleForATafThePhoneDoesntList() {
    draftAsk(bot.tafs.app.kiff.AgentDraft(id = "dr_1", agentId = "a_new_one", status = "draft", version = "v1", lines = listOf(readLine), cardTitle = "Morning charges total"))
    compose.onNodeWithText("Morning charges total").assertIsDisplayed()
    compose.onNodeWithText(Words.Version.newCard).assertDoesNotExist()
    compose.onNodeWithText(Words.Approval.askCantApproveHere).assertDoesNotExist()
  }

  /** A draft that connects an app with no line of KIFF's for it: nothing to approve here, Decline alone, its lines not drawn. */
  @Test fun aDraftThatConnectsAnAppKiffDidntWordIsNeverApprovedHere() {
    draftAsk(bot.tafs.app.kiff.AgentDraft(id = "dr_1", agentId = "a", status = "draft", version = "v1", lines = listOf(readLine), cardTitle = "Morning charges total", connections = oneConnection))
    compose.onNodeWithText(Words.Approval.askCantApproveHere).assertIsDisplayed()
    compose.onNodeWithText(Words.Coach.Approval.decline).assertIsDisplayed()
    compose.onNodeWithTag(ASK_FRAME + "ask_1").assertDoesNotExist()
    compose.onNodeWithText("Morning charges total").assertDoesNotExist()
  }

  /** With KIFF's line for its connection, the same draft is drawn whole, that line first, and headed by its title. */
  @Test fun withItsConnectionsLineTheDraftIsDrawnAndTitled() {
    draftAsk(bot.tafs.app.kiff.AgentDraft(id = "dr_1", agentId = "a", status = "draft", version = "v1", lines = listOf(connectsLine, readLine), cardTitle = "Morning charges total", connections = oneConnection))
    compose.onNodeWithText("Morning charges total").assertIsDisplayed()
    compose.onNodeWithText(connectsLine.words).assertIsDisplayed()
    compose.onNodeWithText(Words.Approval.askCantApproveHere).assertDoesNotExist()
  }

  /** A taf with no app's confirm is held to the same rule: a connection it makes without KIFF's line for it, no Approve. */
  @Test fun aNoAppConfirmThatConnectsAnAppUnwordedIsNeverApprovedHere() {
    val draft = bot.tafs.app.kiff.AgentDraft(id = "dr_1", agentId = "a", status = "draft", version = "v1", cards = emptyList(), connections = oneConnection)
    compose.setContent {
      TafsTheme {
        ComputerAsks(
          AppState(mode = Mode.kiff), listOf(ask), askAct = { bot.tafs.app.kiff.AskAct.ConfirmDraft("dr_1") }, askFrame = { AskFrame.NoApp(draft) },
          onAsk = { _, _, _ -> },
        ) { first -> Column { first?.invoke() } }
      }
    }
    compose.onNodeWithText(Words.Approval.askCantApproveHere).assertIsDisplayed()
    compose.onNodeWithText(Words.Approval.NoApp.title).assertDoesNotExist()
  }

  private fun noAppAsk(draft: bot.tafs.app.kiff.AgentDraft) = compose.setContent {
    TafsTheme {
      ComputerAsks(
        AppState(mode = Mode.kiff), listOf(ask), askAct = { bot.tafs.app.kiff.AskAct.ConfirmDraft("dr_1") }, askFrame = { AskFrame.NoApp(draft) },
        onAsk = { _, _, _ -> },
      ) { first -> Column { first?.invoke() } }
    }
  }

  /** What a taf with no app is for is signed with its confirm: it stands on the ask, above Approve. */
  @Test fun aNoAppConfirmShowsWhatItsTafIsForAboveApprove() {
    noAppAsk(bot.tafs.app.kiff.AgentDraft(id = "dr_1", agentId = "a", status = "draft", version = "v1", cards = emptyList(), job = "answer refunds"))
    compose.onNodeWithText(Words.Approval.NoApp.title).assertIsDisplayed()
    compose.onNodeWithText("\u201Canswer refunds\u201D").assertIsDisplayed()
    compose.onNodeWithText(Words.Approval.askCantApproveHere).assertDoesNotExist()
  }

  /** One whose job can't be shown here is never approved here: Decline alone, as on Coach's card. */
  @Test fun aNoAppConfirmWhoseJobCantBeShownIsNeverApprovedHere() {
    noAppAsk(bot.tafs.app.kiff.AgentDraft(id = "dr_1", agentId = "a", status = "draft", version = "v1", cards = emptyList(), job = "\u200B"))
    compose.onNodeWithText(Words.Approval.askCantApproveHere).assertIsDisplayed()
    compose.onNodeWithText(Words.Approval.NoApp.title).assertDoesNotExist()
  }

  /** A new Card's ask whose job can't be shown is held the same way, whatever KIFF's title. */
  @Test fun aDraftAskWhoseJobCantBeShownIsNeverApprovedHere() {
    draftAsk(bot.tafs.app.kiff.AgentDraft(id = "dr_1", agentId = "a", status = "draft", version = "v1", lines = listOf(readLine), job = "\u200B"))
    compose.onNodeWithText(Words.Approval.askCantApproveHere).assertIsDisplayed()
  }
}
