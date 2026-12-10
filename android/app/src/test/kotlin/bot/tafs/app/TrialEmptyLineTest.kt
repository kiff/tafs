package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.app.trialChatId
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Access
import bot.tafs.app.kiff.Account
import bot.tafs.app.kiff.OpenTrial
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.model.Words
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.ConnectionActions
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.TafActions
import bot.tafs.app.views.TafChatView
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * A chat with nothing in it yet says what happens in it (docs/versions.md): the taf's own chat, that it stays inside its Card and
 * a call it needs approved shows there; a trial with a Card, that what its Card allows really happens and a step that would ask
 * first isn't done, since a trial never waits on the owner; a trial with no Card, that KIFF refuses all it tries. The trial's
 * kind is tafs cloud's (`cardless`); every word is the shared strings'.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class TrialEmptyLineTest {
  @get:Rule val compose = createComposeRule()

  private val taf = Taf(id = "refunds-1", name = "Refunds", job = "Refund", tools = emptyList(), colorIndex = 1, card = Card(emptyList(), "You"), cloudId = "taf_1")
  private val actions = TafActions(
    answer = { _, _ -> }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
    sendChat = { _, _, _, _ -> }, issuer = "KIFF",
    doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {}),
    coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}),
    connections = ConnectionActions({}, { false }),
  )

  private fun state(trial: OpenTrial? = null) = AppState(
    mode = Mode.kiff, ready = true, tafs = listOf(taf), kiffAccount = Account("t_01", "acme", capabilities = listOf("cards.manage")),
    access = mapOf("refunds-1" to Access(use = true, oversee = true, manage = true)),
    openTrials = if (trial == null) emptyMap() else mapOf("refunds-1" to trial),
  )

  private fun words() {
    RuntimeEnvironment.setQualifiers("en-w411dp-h2400dp-xhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  @Test fun theTafsOwnChatSaysItStaysInsideItsCard() {
    words()
    compose.setContent { TafsTheme { TafChatView("refunds-1", state(), actions) } }
    compose.onNodeWithText(Words.Chat.emptyNamed("Refunds")).assertExists()
  }

  @Test fun aTrialWithACardSaysAStepThatWouldAskIsNotDoneAndNeverThatItShowsHere() {
    words()
    val chat = trialChatId("refunds-1")
    val s = state(OpenTrial(n = 2, draft = "draft_1"))
    val name = s.taf(chat)!!.name
    compose.setContent { TafsTheme { TafChatView(chat, s, actions) } }
    compose.onNodeWithText(Words.Chat.emptyTrial(name)).assertExists()
    compose.onNodeWithText(Words.Chat.emptyNamed(name)).assertDoesNotExist()
  }

  @Test fun aTrialWithNoCardSaysKiffRefusesAllItTries() {
    words()
    val chat = trialChatId("refunds-1")
    val s = state(OpenTrial(n = 2, draft = "", cardless = true))
    val name = s.taf(chat)!!.name
    compose.setContent { TafsTheme { TafChatView(chat, s, actions) } }
    compose.onNodeWithText(Words.Chat.emptyCardless(name)).assertExists()
    compose.onNodeWithText(Words.Chat.emptyTrial(name)).assertDoesNotExist()
  }
}
