package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Door
import bot.tafs.app.kiff.DoorSettingText
import bot.tafs.app.kiff.DoorText
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KnobWire
import bot.tafs.app.kiff.SettingSheet
import bot.tafs.app.kiff.pauseSheetShown
import bot.tafs.app.model.Card
import bot.tafs.app.model.Taf
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.DoorAnswers
import bot.tafs.app.views.SETTING_SHEET
import bot.tafs.app.views.SHEET_PROVEN_SENDERS
import bot.tafs.app.views.SHEET_REPLIES
import bot.tafs.app.views.SheetInfo
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A switch's ⓘ sheet (docs/android-app.md, "A switch's ⓘ sheet"): drawn only when tafs cloud serves it whole, in its words, and
 * a sheet that isn't whole takes nothing else of the answer with it.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w411dp-h2000dp")
class SwitchSheetsTest {
  @get:Rule val compose = createComposeRule()

  private fun json(s: String): JsonElement = Json.parseToJsonElement(s)

  private val sheetJson = """{"title":"Answers any proven address","sections":[{"heading":"What it does","text":"Mail from a proven address runs KIFF support."},{"heading":"Why it starts off","text":"A stranger could write."}]}"""

  // MARK: Whole, or none

  @Test fun aWholeSheetIsReadInTafsCloudsWords() {
    val sheet = SettingSheet.read(json(sheetJson))!!
    assertEquals("Answers any proven address", sheet.title)
    assertEquals(listOf("What it does", "Why it starts off"), sheet.sections.map { it.heading })
    assertEquals("A stranger could write.", sheet.sections[1].text)
  }

  /** Plant: dropping any one check in `SettingSheet.read` fails one of these. */
  @Test fun aSheetThatIsntWholeIsNone() {
    listOf(
      """{"sections":[{"heading":"H","text":"T"}]}""",
      """{"title":"  ","sections":[{"heading":"H","text":"T"}]}""",
      """{"title":"T","sections":[]}""",
      """{"title":"T"}""",
      """{"title":"T","sections":["not an object"]}""",
      """{"title":"T","sections":[{"heading":"H"}]}""",
      """{"title":"T","sections":[{"heading":"H","text":" "}]}""",
      """{"title":"T","sections":[{"heading":"H","text":"T"},{"heading":"","text":"T"}]}""",
      """{"title":7,"sections":[{"heading":"H","text":"T"}]}""",
      """["title"]""",
      "null",
    ).forEach { assertNull(it, SettingSheet.read(json(it))) }
    assertNull(SettingSheet.read(null))
  }

  @Test fun aDoorsWordsWithABrokenSheetStillReadAndShowNoSheet() {
    val words = KiffClient.json.decodeFromString<DoorText>(
      """{"pair_hint":"Their email","pair_sheet":{"title":"Pair someone","sections":"oops"},"proven_senders":{"title":"A","line":"B","on_prompt":"C","sheet":{"title":"S","sections":[7]}}}""",
    )
    assertEquals("Their email", words.pairHint)
    assertNull(words.pairSheetShown)
    assertEquals(true, words.provenSenders?.whole)
    assertNull(words.provenSenders?.sheetShown)
  }

  @Test fun pauseEveryStartsSheetIsReadFromTheKnob() {
    val knob = KiffClient.json.decodeFromString<KnobWire>("""{"can_pause":true,"pause_sheet":$sheetJson}""")
    assertEquals("Answers any proven address", knob.pauseSheetShown?.title)
    assertNull(KiffClient.json.decodeFromString<KnobWire>("""{"can_pause":true}""").pauseSheetShown)
  }

  // MARK: The ⓘ on the door's screen

  private val taf = Taf(id = "support-1", name = "KIFF support", job = "", tools = emptyList(), colorIndex = 0, card = Card(emptyList(), "You"))
  private val actions = DoorActions(
    load = {}, add = { _, _ -> null }, setOpen = { _, _, _ -> }, remove = { _, _ -> }, pair = { _, _, _, _ -> }, unpair = { _, _, _ -> },
    answer = { _, _, _, _ -> }, dismissError = {}, setAnswers = { _, _, _, _, _ -> },
  )

  private fun door(words: DoorText) = Door(
    id = "door_1", app = "email", kind = "email", label = "Email", open = true, address = "kiff-support@tafs.example", proof = "proven",
    words = words, provenSenders = false, replies = "ask",
  )

  /** Plant: `SheetInfo` taken off the setting's row fails it. */
  @Test fun aSettingWithTafsCloudsSheetHasAnInfoThatOpensIt() {
    val proven = DoorSettingText("Answers any proven address", "Mail from someone proven runs the taf.", "Let it answer", sheet = json(sheetJson))
    val replies = DoorSettingText("Sends its replies by itself", "Replies go out without waiting.", "Let it send")
    compose.setContent { TafsTheme { androidx.compose.foundation.layout.Column { DoorAnswers(taf, door(DoorText(provenSenders = proven, replies = replies)), busy = false, actions = actions) } } }
    compose.onAllNodesWithTag(SHEET_REPLIES).assertCountEquals(0)
    compose.onAllNodesWithTag(SETTING_SHEET).assertCountEquals(0)
    compose.onNodeWithTag(SHEET_PROVEN_SENDERS).performClick()
    compose.onNodeWithTag(SETTING_SHEET).assertExists()
    compose.onNodeWithText("Why it starts off").assertExists()
    compose.onNodeWithText("A stranger could write.").assertExists()
    compose.onNodeWithText(bot.tafs.app.model.Words.Common.done).performClick()
    compose.onAllNodesWithTag(SETTING_SHEET).assertCountEquals(0)
  }

  @Test fun noSheetNoInfo() {
    compose.setContent { TafsTheme { SheetInfo(null, "nothing") } }
    compose.onAllNodesWithTag("nothing").assertCountEquals(0)
  }
}
