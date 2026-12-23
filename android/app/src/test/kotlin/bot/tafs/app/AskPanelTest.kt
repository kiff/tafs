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
import bot.tafs.app.views.ASK_FOR_TAF
import bot.tafs.app.views.ASK_FRAME
import bot.tafs.app.views.ASK_LANGUAGE
import bot.tafs.app.views.ASK_UNCHECKED
import bot.tafs.app.views.AskPanel
import bot.tafs.app.views.askOtherLanguage
import org.junit.Assert.assertEquals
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

  /** A taf with no app's confirm: its own title and the phone's line for what it can't do, then Approve, never "New Card". */
  @Test fun aTafWithNoAppIsShownAsWhatItSetsUpAboveApprove() {
    val draft = bot.tafs.app.kiff.AgentDraft(id = "dr_1", agentId = "email-replies", status = "draft", version = "v7", cards = emptyList())
    compose.setContent { TafsTheme { AskPanel(ask, Words.Approval.NoApp.title, AskFrame.NoApp(draft), null) { _, _ -> } } }
    compose.onNodeWithTag(ASK_FRAME + "ask_1").assertIsDisplayed()
    compose.onNodeWithText(Words.Approval.NoApp.title).assertIsDisplayed()
    compose.onNodeWithText(Words.Approval.NoApp.text).assertIsDisplayed()
    compose.onNodeWithText(Words.Version.newCard).assertDoesNotExist()
    compose.onNodeWithText(Words.Coach.Approval.decline).assertIsDisplayed()
  }

  @Test fun withNoFrameItOffersDeclineOnly() {
    compose.setContent { TafsTheme { AskPanel(ask, null, null, null) { _, _ -> } } }
    compose.onNodeWithText(Words.Approval.askCantApproveHere).assertIsDisplayed()
    compose.onNodeWithText(Words.Coach.Approval.decline).assertIsDisplayed()
    compose.onNodeWithTag(ASK_FRAME + "ask_1").assertDoesNotExist()
  }

  /** An ask whose digest couldn't be checked here says so, with Decline only and nothing drawn. */
  @Test fun anAskWhoseDigestCouldntBeCheckedSaysSo() {
    compose.setContent { TafsTheme { AskPanel(ask, null, null, null, unchecked = true) { _, _ -> } } }
    compose.onNodeWithTag(ASK_UNCHECKED + "ask_1").assertIsDisplayed()
    compose.onNodeWithText(Words.Approval.digestUnchecked).assertIsDisplayed()
    compose.onNodeWithTag(ASK_FRAME + "ask_1").assertDoesNotExist()
    compose.onNodeWithText(Words.Coach.Approval.decline).assertIsDisplayed()
  }

  /** planque's words in another language than the phone's are shown as they are, and said to be in that language. */
  @Test fun wordsInAnotherLanguageAreShownAsTheyAreAndSaidToBeInIt() {
    val grant = bot.tafs.app.kiff.Grant(id = "g1", status = "pending", text = "Connecter Gmail, pour lire vos messages.", wordsLang = "fr")
    compose.setContent { TafsTheme { AskPanel(ask, Words.Connect.approveTitle, AskFrame.Grant(grant), null) { _, _ -> } } }
    compose.onNodeWithText("Connecter Gmail, pour lire vos messages.").assertIsDisplayed()
    compose.onNodeWithTag(ASK_LANGUAGE + "ask_1").assertIsDisplayed()
    compose.onNodeWithText(Words.Approval.digestLang(askOtherLanguage("fr")!!)).assertIsDisplayed()
  }

  /** Words in this phone's own language get no language line. */
  @Test fun wordsInThePhonesLanguageAreNotSaidToBeInAnother() {
    assertEquals(null, askOtherLanguage("en-GB", phone = "en"))
    assertEquals(null, askOtherLanguage(null, phone = "de"))
    assertEquals("Französisch", askOtherLanguage("fr", phone = "de-DE"))
    val grant = bot.tafs.app.kiff.Grant(id = "g1", status = "pending", text = "Connect Gmail.", wordsLang = "en")
    compose.setContent { TafsTheme { AskPanel(ask, Words.Connect.approveTitle, AskFrame.Grant(grant), null) { _, _ -> } } }
    compose.onNodeWithTag(ASK_LANGUAGE + "ask_1").assertDoesNotExist()
  }

  /** An ask for a Card says whose it is: the taf its draft is for, by its KIFF agent, as this phone lists it. */
  @Test fun anAskForACardSaysWhoseTafItIsFor() {
    val taf = bot.tafs.app.model.Taf(id = "leave-requests", name = "Leave requests", job = "Leave requests", tools = emptyList(), colorIndex = 1, card = bot.tafs.app.model.Card(emptyList(), "You"), cloudId = "taf_1")
    val state = bot.tafs.app.app.AppState(tafs = listOf(taf))
    val draft = bot.tafs.app.kiff.AgentDraft(id = "dr_1", agentId = "leave-requests", status = "draft", version = "v1", cards = emptyList())
    compose.setContent { TafsTheme { AskPanel(ask, Words.Version.newCard, AskFrame.Draft(draft), null, state = state) { _, _ -> } } }
    compose.onNodeWithText(Words.Approval.askForTaf("Leave requests")).assertIsDisplayed()
  }

  /** A draft for an agent this phone doesn't list, or an ask that isn't for a Card: no line, never a guessed name. */
  @Test fun noTafLineWhenThePhoneDoesntListItsAgent() {
    val draft = bot.tafs.app.kiff.AgentDraft(id = "dr_1", agentId = "someone-elses", status = "draft", version = "v1", cards = emptyList())
    compose.setContent { TafsTheme { AskPanel(ask, Words.Version.newCard, AskFrame.Draft(draft), null, state = bot.tafs.app.app.AppState()) { _, _ -> } } }
    compose.onNodeWithTag(ASK_FOR_TAF + "ask_1").assertDoesNotExist()
  }
}
