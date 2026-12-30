package bot.tafs.app

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppModel
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.PrimaryButton
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Access
import bot.tafs.app.kiff.Account
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.model.Words
import bot.tafs.app.views.APPROVE_OFFLINE
import bot.tafs.app.views.ApprovalGate
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.ConnectionActions
import bot.tafs.app.views.DONT_SEND
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.LocalOffline
import bot.tafs.app.views.OFFLINE_LINE
import bot.tafs.app.views.TafActions
import bot.tafs.app.views.TafChatView
import bot.tafs.app.views.WAITING_ROW
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * What a person sees with no internet (design/no-internet-mockup): one quiet line above the box; a message that waits, plainly not
 * sent, with Don't send; and an approval that takes no tap and says why. Online, none of it.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class NoInternetViewTest {
  @get:Rule val compose = createComposeRule()

  private val taf = Taf(id = "refunds-1", name = "Refunds", job = "Refund", tools = emptyList(), colorIndex = 1, card = Card(emptyList(), "You"), cloudId = "taf_1")
  private val state = mutableStateOf(
    AppState(
      mode = Mode.kiff, ready = true, tafs = listOf(taf), kiffAccount = Account("t_01", "acme", capabilities = listOf("cards.manage")),
      access = mapOf("refunds-1" to Access(use = true, oversee = true, manage = true)),
    ),
  )
  private val offline = MutableStateFlow(true)
  private val waiting = MutableStateFlow<List<AppModel.Waiting>>(emptyList())
  private val dontSent = mutableListOf<AppModel.Waiting>()
  private val actions = TafActions(
    answer = { _, _ -> }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
    sendChat = { _, _, _, _ -> }, issuer = "KIFF",
    doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {}),
    coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}),
    connections = ConnectionActions({ false }),
    offline = offline, waiting = waiting, dontSend = { dontSent += it },
  )

  @Before fun words() {
    RuntimeEnvironment.setQualifiers("en-w411dp-h2400dp-xhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  private fun waitingOne(text: String) = AppModel.Waiting("refunds-1", state.value.chatKey("refunds-1"), text, emptyList(), "m_$text", 0)

  @Test fun noInternetIsOneQuietLineAboveTheBox() {
    compose.setContent { TafsTheme { TafChatView("refunds-1", state.value, actions) } }
    compose.onNodeWithTag(OFFLINE_LINE).assertIsDisplayed()
    compose.onNodeWithText(Words.Chat.Offline.line).assertIsDisplayed()
  }

  @Test fun onlineThereIsNoLine() {
    offline.value = false
    compose.setContent { TafsTheme { TafChatView("refunds-1", state.value, actions) } }
    assertEquals(0, compose.onAllNodesWithTagCount(OFFLINE_LINE))
  }

  @Test fun aMessageThatWaitsIsInTheChatWithWaitingToSendAndDontSend() {
    val w = waitingOne("Refund order 1042")
    waiting.value = listOf(w)
    compose.setContent { TafsTheme { TafChatView("refunds-1", state.value, actions) } }
    compose.onNodeWithTag(WAITING_ROW + w.messageId).assertIsDisplayed()
    compose.onNodeWithText("Refund order 1042").assertIsDisplayed()
    compose.onNodeWithText(Words.Chat.Queued.waiting).assertIsDisplayed()
    // With one waiting, the line says it goes by itself.
    compose.onNodeWithText(Words.Chat.Offline.waiting).assertIsDisplayed()
    compose.onNodeWithTag(DONT_SEND).performClick()
    compose.waitForIdle()
    assertEquals(listOf(w), dontSent)
  }

  @Test fun aMessageWaitingInAnotherChatIsntDrawnHere() {
    waiting.value = listOf(AppModel.Waiting("other-1", "other-1", "Elsewhere", emptyList(), "m_x", 0))
    compose.setContent { TafsTheme { TafChatView("refunds-1", state.value, actions) } }
    assertEquals(0, compose.onAllNodesWithTagCount(WAITING_ROW + "m_x"))
    compose.onNodeWithText(Words.Chat.Offline.line).assertIsDisplayed()
  }

  @Test fun withNoInternetAnApprovalTakesNoTapAndSaysWhy() {
    var approved = 0
    compose.setContent {
      TafsTheme { CompositionLocalProvider(LocalOffline provides true) { ApprovalGate { PrimaryButton("Approve", { approved += 1 }) } } }
    }
    compose.onNodeWithText(Words.Chat.Offline.approve).assertIsDisplayed()
    compose.onNodeWithTag(APPROVE_OFFLINE).performClick()
    compose.waitForIdle()
    assertEquals("nothing approved", 0, approved)
  }

  @Test fun onlineAnApprovalTakesItsTap() {
    var approved = 0
    compose.setContent {
      TafsTheme { CompositionLocalProvider(LocalOffline provides false) { ApprovalGate { PrimaryButton("Approve", { approved += 1 }) } } }
    }
    compose.onNodeWithText("Approve").performClick()
    compose.waitForIdle()
    assertEquals(1, approved)
    assertEquals(0, compose.onAllNodesWithTagCount(APPROVE_OFFLINE))
  }

  /** Signing out ends what waits with the account: the ask says so, and staying signed in comes first. */
  @Test fun signingOutWithAMessageWaitingSaysItWontBeSentAndStayingComesFirst() {
    var stayed = 0
    var signedOut = 0
    compose.setContent {
      TafsTheme { bot.tafs.app.views.ConfirmSignOut(bot.tafs.app.views.SignOut.SignOut, onDismiss = { stayed += 1 }, messagesWaiting = true) { signedOut += 1 } }
    }
    compose.onNodeWithText(Words.Chat.Offline.signoutWaiting, substring = true).assertIsDisplayed()
    compose.onNodeWithText(Words.Chat.Offline.staySignedIn).performClick()
    compose.waitForIdle()
    assertEquals(1, stayed)
    assertEquals(0, signedOut)
  }

  /** With nothing waiting, the ask is as it was: Cancel, and no word of messages. */
  @Test fun signingOutWithNothingWaitingAsksAsBefore() {
    compose.setContent { TafsTheme { bot.tafs.app.views.ConfirmSignOut(bot.tafs.app.views.SignOut.SignOut, onDismiss = {}) {} } }
    compose.onNodeWithText(Words.Common.cancel).assertIsDisplayed()
    assertEquals(0, compose.onAllNodes(androidx.compose.ui.test.hasText(Words.Chat.Offline.signoutWaiting, substring = true)).fetchSemanticsNodes().size)
  }

  private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithTagCount(tag: String) =
    onAllNodes(androidx.compose.ui.test.hasTestTag(tag)).fetchSemanticsNodes().size
}
