package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Access
import bot.tafs.app.kiff.Account
import bot.tafs.app.model.Card
import bot.tafs.app.model.Chat
import bot.tafs.app.model.ChatMessage
import bot.tafs.app.model.HeldCall
import bot.tafs.app.model.ProposedAction
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.ConnectionActions
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.JUMP_TO_LATEST
import bot.tafs.app.views.TafActions
import bot.tafs.app.views.TafChatView
import com.github.takahirom.roborazzi.captureScreenRoboImage
import java.time.Instant
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import bot.tafs.app.model.Answer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The chat's way to the end never covers a card that waits for the owner (the OPPO on 166: the arrow sat over "Approve with
 * your fingerprint"). It waits while such a card reaches under it, and comes back once the card has scrolled out from under it.
 * Drawn at the OPPO's size, 360 × 800 dp; the picture is written to android/app/build/outputs/roborazzi/ when asked
 * (`-PphoneScreenshots`).
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class ArrowOverCardTest {
  @get:Rule val compose = createComposeRule()

  @Test fun aCardReachingIntoTheArrowsPlaceHidesIt() {
    // The list ends at 1000 and the arrow takes its last 56: a card from 900 to 960 is under it, one ending at 940 too.
    assertTrue(Chat.overCard(listOf(900 to 60), viewportEnd = 1000, zone = 56))
    assertTrue(Chat.overCard(listOf(600 to 350), viewportEnd = 1000, zone = 56))
    // A card that starts below the screen isn't drawn there; one that ends above the arrow's place leaves it free.
    assertFalse(Chat.overCard(listOf(1000 to 300), viewportEnd = 1000, zone = 56))
    assertFalse(Chat.overCard(listOf(400 to 500), viewportEnd = 1000, zone = 56))
    // No card on screen: the way down shows as before.
    assertFalse(Chat.overCard(emptyList(), viewportEnd = 1000, zone = 56))
  }

  private val taf = Taf(id = "refunds-1", name = "Refunds", job = "Refund", tools = emptyList(), colorIndex = 1, card = Card(emptyList(), "You"), cloudId = "taf_1")
  private val actions = TafActions(
    answer = { _, _ -> }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
    sendChat = { _, _, _, _ -> }, issuer = "KIFF",
    doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {}),
    coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}),
    connections = ConnectionActions({}, { false }),
  )

  @Before fun oppo() {
    RuntimeEnvironment.setQualifiers("en-w360dp-h800dp-xhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
  }

  /** A thread long enough to scroll, and a held call after it that waits for the owner's answer. */
  private fun state(): AppState {
    val start = Instant.parse("2026-12-04T08:00:00Z")
    val messages = (0 until 16).map { i ->
      ChatMessage(start.plusSeconds(60L * i), if (i % 2 == 0) ChatMessage.From.owner else ChatMessage.From.taf, "Message $i about order ${1000 + i}", "s$i")
    }
    val held = HeldCall(
      tafId = "refunds-1",
      proposed = ProposedAction("refund", "Refund order #1042", context = "The customer asked for a refund"),
      reason = "Over €50 each",
      heldAt = start.plusSeconds(60L * 20),
      expiresAt = start.plusSeconds(60L * 60 * 24),
    )
    return AppState(
      mode = Mode.kiff, ready = true, tafs = listOf(taf), kiffAccount = Account("t_01", "acme", capabilities = listOf("cards.manage")),
      access = mapOf("refunds-1" to Access(use = true, oversee = true, manage = true)), chats = mapOf("refunds-1" to messages),
      held = listOf(held),
    )
  }

  @Test fun theArrowWaitsWhileTheHeldCardIsUnderItAtTheOpposSize() {
    // The held card keeps time (its countdown), so Compose is never idle: the test moves the clock itself.
    compose.mainClock.autoAdvance = false
    compose.setContent { TafsTheme { TafChatView("refunds-1", state(), actions) } }
    compose.mainClock.advanceTimeBy(3_000)
    // Read back a little: the thread no longer follows, and the held card, the last row, still reaches under the arrow's place.
    compose.onNodeWithTag("chat-thread").performTouchInput { swipeDown(startY = centerY, endY = centerY + 120f, durationMillis = 400) }
    compose.mainClock.advanceTimeBy(3_000)
    compose.onNodeWithTag(JUMP_TO_LATEST).assertDoesNotExist()
    captureScreenRoboImage("build/outputs/roborazzi/arrow-over-held-card-360x800.png")

    // Further up, the card is out from under it: the way down is back.
    repeat(2) {
      compose.onNodeWithTag("chat-thread").performTouchInput { swipeDown(startY = top + 40f, endY = bottom - 40f, durationMillis = 400) }
      compose.mainClock.advanceTimeBy(3_000)
    }
    compose.onNodeWithTag(JUMP_TO_LATEST).assertExists()
  }

  /**
   * A held call answered in the chat, while the person had read back up: the chat follows to what the taf says next, as after a
   * send, so the reply the yes lets it give lands on screen, never below the fold under a still screen.
   */
  @Test fun answeringAHeldCallInTheChatFollowsToTheTafsNextWords() {
    compose.mainClock.autoAdvance = false
    // One who answers holds for the account (KIFF's holds.answer), so the card offers its buttons.
    // One who answers holds for the account (KIFF's holds.answer), on a call still waiting (it expires a day from now), so the card
    // offers its buttons.
    var shown by mutableStateOf(state().let { s ->
      s.copy(
        kiffAccount = s.kiffAccount?.copy(capabilities = listOf("cards.manage", "holds.answer")),
        held = s.held.map { it.copy(expiresAt = Instant.now().plusSeconds(86_400)) },
      )
    })
    val answered = mutableListOf<Answer>()
    val acts = TafActions(
      answer = { _, a -> answered += a }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
      sendChat = { _, _, _, _ -> }, issuer = "KIFF",
      doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {}),
      coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}),
      connections = ConnectionActions({}, { false }),
    )
    compose.setContent { TafsTheme { TafChatView("refunds-1", shown, acts) } }
    compose.mainClock.advanceTimeBy(3_000)
    // Read back a little: the thread stops following, and the held card is still on screen to answer.
    compose.onNodeWithTag("chat-thread").performTouchInput { swipeDown(startY = centerY, endY = centerY + 40f, durationMillis = 400) }
    compose.mainClock.advanceTimeBy(3_000)
    compose.onNode(hasText("Approve once", substring = true), useUnmergedTree = true).performClick()
    compose.mainClock.advanceTimeBy(1_000)
    assertEquals(listOf<Answer>(Answer.ApproveOnce), answered)
    // The taf goes on and writes after the yes: its words arrive at the end of the thread, below the answered card (as the app shows
    // it, the card stays in place until KIFF's read moves it), and longer than the screen, so only following brings the last line.
    val start = Instant.parse("2026-12-04T08:00:00Z")
    val long = "Checked the order, the customer's message and the refund rules for this case. ".repeat(6)
    val more = (0 until 3).map { i -> ChatMessage(start.plusSeconds(60L * 21 + i), ChatMessage.From.taf, "Step $i: $long", "s9$i") }
    shown = shown.copy(
      chats = mapOf("refunds-1" to shown.chats["refunds-1"].orEmpty() + more + ChatMessage(start.plusSeconds(60L * 22), ChatMessage.From.taf, "Refunded order 1042 after your yes", "s99")),
    )
    compose.mainClock.advanceTimeBy(3_000)
    compose.onNodeWithText("Refunded order 1042 after your yes").assertIsDisplayed()
  }
}
