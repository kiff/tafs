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
    assertTrue("the brief gets them", main.indexOf("BriefTab(state, briefActions, onAnswerHold = { call, answer -> model.answer(call, answer, back = true) }, first = first)", wrap) > wrap)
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
}
