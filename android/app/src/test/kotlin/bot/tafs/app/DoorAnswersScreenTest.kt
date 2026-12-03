package bot.tafs.app

import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.assertCountEquals
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Door
import bot.tafs.app.kiff.DoorSettingText
import bot.tafs.app.kiff.DoorText
import bot.tafs.app.model.Card
import bot.tafs.app.model.Taf
import bot.tafs.app.views.DOOR_PROVEN_SENDERS
import bot.tafs.app.views.DOOR_REPLIES_AUTO
import bot.tafs.app.views.DOOR_SHEET_ERROR
import bot.tafs.app.views.DoorsList
import bot.tafs.app.app.AppState
import bot.tafs.app.app.TafDoors
import androidx.compose.ui.test.assertTextEquals
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.DoorAnswers
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * An email door's answer settings (docs/doors.md) as the door's screen draws them: a switch each, only with tafs cloud's words for
 * it, which ask for the fingerprint in tafs cloud's own prompt when turned on.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w411dp-h2000dp")
class DoorAnswersScreenTest {
  @get:Rule val compose = createComposeRule()

  private val taf = Taf(id = "support-1", name = "KIFF support", job = "", tools = emptyList(), colorIndex = 0, card = Card(emptyList(), "You"))
  private val proven = DoorSettingText("Answers any proven address", "Mail from someone you haven't paired runs the taf when their address is proven.", "Let this taf answer anyone whose address is proven")
  private val replies = DoorSettingText("Sends its replies by itself", "Replies go out without waiting for you.", "Let this taf send its replies by itself")
  private fun door(words: DoorText?, provenSenders: Boolean = false, reply: String = "ask") = Door(
    id = "door_1", app = "email", kind = "email", label = "Email", open = true, address = "kiff-support@tafs.example", proof = "proven",
    words = words, provenSenders = provenSenders, replies = reply,
  )

  private val calls = mutableListOf<List<Any?>>()
  private val actions = DoorActions(
    load = {}, add = { _, _ -> null }, setOpen = { _, _, _ -> }, remove = { _, _ -> }, pair = { _, _, _, _ -> }, unpair = { _, _, _ -> },
    answer = { _, _, _, _ -> }, dismissError = {},
    setAnswers = { t, _, r, p, reason -> calls += listOf(t, r, p, reason) },
  )

  private fun draw(d: Door) = compose.setContent { TafsTheme { androidx.compose.foundation.layout.Column { DoorAnswers(taf, d, busy = false, actions = actions) } } }

  @Test fun eachSwitchIsDrawnInTafsCloudsWordsAndTurnsOnWithItsPrompt() {
    draw(door(DoorText(provenSenders = proven, replies = replies)))
    compose.onNodeWithText(proven.title).assertExists()
    compose.onNodeWithText(proven.line).assertExists()
    compose.onNodeWithTag(DOOR_PROVEN_SENDERS).assertIsOff().performClick()
    compose.onNodeWithTag(DOOR_REPLIES_AUTO).assertIsOff().performClick()
    compose.waitForIdle()
    assertEquals(listOf("support-1", null, true, proven.onPrompt), calls[0])
    assertEquals(listOf("support-1", "auto", null, replies.onPrompt), calls[1])
  }

  @Test fun onSettingsShowOnAndTurnOffAsATap() {
    draw(door(DoorText(provenSenders = proven, replies = replies), provenSenders = true, reply = "auto"))
    compose.onNodeWithTag(DOOR_PROVEN_SENDERS).assertIsOn().performClick()
    compose.onNodeWithTag(DOOR_REPLIES_AUTO).assertIsOn().performClick()
    compose.waitForIdle()
    assertEquals(listOf("support-1", null, false, proven.onPrompt), calls[0])
    assertEquals(listOf("support-1", "ask", null, replies.onPrompt), calls[1])
  }

  /** No switch in the app's own words: none without tafs cloud's lines, and none from lines missing a part. */
  @Test fun noSwitchWithoutTafsCloudsWholeWords() {
    draw(door(DoorText(provenSenders = proven.copy(onPrompt = ""), replies = null)))
    compose.onAllNodesWithTag(DOOR_PROVEN_SENDERS).assertCountEquals(0)
    compose.onAllNodesWithTag(DOOR_REPLIES_AUTO).assertCountEquals(0)
  }

  @Test fun aDoorThatCantProveWhoWritesHasNoSwitch() {
    draw(door(DoorText(provenSenders = proven, replies = replies)).copy(proof = "none"))
    compose.onAllNodesWithTag(DOOR_PROVEN_SENDERS).assertCountEquals(0)
  }

  /** A switch the door's service refused says so in the door's own sheet, where it was tapped, not only in the list under it. */
  @Test fun aRefusalShowsInTheDoorsOwnSheet() {
    val refused = "This app and the server didn't understand each other."
    val state = AppState(doors = mapOf(taf.id to TafDoors(doors = listOf(door(DoorText(provenSenders = proven, replies = replies))), loaded = true, error = refused)))
    compose.setContent { TafsTheme { androidx.compose.foundation.layout.Column { DoorsList(taf, state, actions, "you@example.com") } } }
    compose.onAllNodesWithTag(DOOR_SHEET_ERROR).assertCountEquals(0)
    compose.onNodeWithText(bot.tafs.app.model.SetupWords.EDIT).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(DOOR_SHEET_ERROR).assertTextEquals(refused)
  }

  @Test fun aDoorsSheetReadsTheDoorsAgainAsItOpens() {
    val loads = mutableListOf<String>()
    val counting = DoorActions(
      load = { loads += it }, add = { _, _ -> null }, setOpen = { _, _, _ -> }, remove = { _, _ -> }, pair = { _, _, _, _ -> },
      unpair = { _, _, _ -> }, answer = { _, _, _, _ -> }, dismissError = {},
    )
    val state = AppState(doors = mapOf(taf.id to TafDoors(doors = listOf(door(DoorText(provenSenders = proven, replies = replies))), loaded = true)))
    compose.setContent { TafsTheme { androidx.compose.foundation.layout.Column { DoorsList(taf, state, counting, "you@example.com") } } }
    compose.waitForIdle()
    assertEquals(listOf("support-1"), loads)
    compose.onNodeWithText(bot.tafs.app.model.SetupWords.EDIT).performClick()
    compose.waitForIdle()
    // Opened: read again, so a key's last use and today's count are tafs cloud's as they are now.
    assertEquals(listOf("support-1", "support-1"), loads)
  }
}
