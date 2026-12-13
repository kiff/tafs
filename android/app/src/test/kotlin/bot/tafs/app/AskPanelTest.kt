package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Ask
import bot.tafs.app.kiff.AskFrame
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.ASK_FRAME
import bot.tafs.app.views.AskPanel
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A computer's ask on the phone (design/add-this-mac.md, "The phone signs what it shows"): what's signed is drawn above Approve,
 * never only a title; with no frame, the row offers Decline only.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h1600dp-port")
class AskPanelTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private val ask = Ask(id = "ask_1", status = "open", computer = "dev_mac", computerName = "Work Mac", method = "POST", url = "https://api.kiff.dev/v1/me/mandates")

  @Test fun aNewCardsLinesAreShownAboveApprove() {
    compose.setContent { TafsTheme { AskPanel(ask, Words.Version.newCard, AskFrame.Lines(listOf("Reads your Gmail", "20 calls a day")), null) { _, _ -> } } }
    compose.onNodeWithTag(ASK_FRAME + "ask_1").assertIsDisplayed()
    compose.onNodeWithText("Reads your Gmail").assertIsDisplayed()
    compose.onNodeWithText("20 calls a day").assertIsDisplayed()
    compose.onNodeWithText(Words.Approval.askedFromDevice(device = "Work Mac")).assertIsDisplayed()
  }

  @Test fun withNoFrameItOffersDeclineOnly() {
    compose.setContent { TafsTheme { AskPanel(ask, null, null, null) { _, _ -> } } }
    compose.onNodeWithText(Words.Approval.askCantApproveHere).assertIsDisplayed()
    compose.onNodeWithText(Words.Coach.Approval.decline).assertIsDisplayed()
    compose.onNodeWithTag(ASK_FRAME + "ask_1").assertDoesNotExist()
  }
}
