package bot.tafs.app

import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Access
import bot.tafs.app.kiff.Account
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.model.Words
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.ConnectionActions
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.TafActions
import bot.tafs.app.views.TafChatView
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * A message that didn't go comes back to the box (docs/chat.md): the box is cleared as it's sent, and the words return once the
 * model says they weren't sent, as they do when Coach can't start on this phone (its first message starts it). Fails when the
 * screen reads the draft from the state it had at the tap, which still held the words, so they never came back (the first message
 * to Coach on a phone that can't approve yet was lost).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class NotSentBackToBoxTest {
  @get:Rule val compose = createComposeRule()

  private val taf = Taf(id = "refunds-1", name = "Refunds", job = "Refund", tools = emptyList(), colorIndex = 1, card = Card(emptyList(), "You"), cloudId = "taf_1")
  private val state = mutableStateOf(
    AppState(
      mode = Mode.kiff, ready = true, tafs = listOf(taf), kiffAccount = Account("t_01", "acme", capabilities = listOf("cards.manage")),
      access = mapOf("refunds-1" to Access(use = true, oversee = true, manage = true)),
    ),
  )
  /** The model's answer, held until the screen has cleared the box: it comes later, as the real one does. */
  private var notSentLater: (() -> Unit)? = null
  private val actions = TafActions(
    answer = { _, _ -> }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
    sendChat = { text, _, _, notSent -> notSentLater = { notSent(text) } }, issuer = "KIFF",
    doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {}),
    coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}),
    connections = ConnectionActions({}, { false }),
    setDraft = { id, text -> state.value = state.value.copy(drafts = state.value.drafts + (id to text)) },
  )

  @Before fun words() {
    RuntimeEnvironment.setQualifiers("en-w411dp-h2400dp-xhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  @Test fun wordsThatWerentSentComeBackToTheEmptyBox() {
    state.value = state.value.copy(drafts = mapOf("refunds-1" to "Can you help me answer customer emails?"))
    compose.setContent { TafsTheme { TafChatView("refunds-1", state.value, actions) } }
    compose.onNodeWithContentDescription(Words.Common.send).performClick()
    compose.waitForIdle()
    assertEquals("the box is cleared as it's sent", "", state.value.drafts["refunds-1"])
    notSentLater!!.invoke()
    compose.waitForIdle()
    assertEquals("Can you help me answer customer emails?", state.value.drafts["refunds-1"])
  }

  /** Something typed since, while it was on its way, is never overwritten: the person's newer words stay. */
  @Test fun newerWordsInTheBoxStay() {
    state.value = state.value.copy(drafts = mapOf("refunds-1" to "First"))
    compose.setContent { TafsTheme { TafChatView("refunds-1", state.value, actions) } }
    compose.onNodeWithContentDescription(Words.Common.send).performClick()
    compose.waitForIdle()
    state.value = state.value.copy(drafts = mapOf("refunds-1" to "Second"))
    compose.waitForIdle()
    notSentLater!!.invoke()
    compose.waitForIdle()
    assertEquals("Second", state.value.drafts["refunds-1"])
  }
}
