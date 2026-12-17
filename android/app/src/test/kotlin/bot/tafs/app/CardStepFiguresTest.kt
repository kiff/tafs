package bot.tafs.app

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.LocalBiometry
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Account
import bot.tafs.app.kiff.CoachStart
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.CARD_STEP_ERROR
import bot.tafs.app.views.CARD_STEP_GIVE
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.ConnectionActions
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.TafActions
import java.io.File
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performClick
import bot.tafs.app.views.CARD_STEP_EXACT
import bot.tafs.app.views.CoachChatActions
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * Shown = signed on Coach's tools step (ledger 3.1): every figure the step draws is one the bytes signed hold. KIFF's lines come
 * from this phone's own preview of the draft's exact bytes ([bot.tafs.app.kiff.SignCheck]); a tool's line, which carries its Card's
 * limit in tafs cloud's words, is drawn only beside a check that passed and only while that figure is the draft's
 * ([bot.tafs.app.kiff.CardStepCheck]). With either missing, no figure is drawn and Give isn't offered.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class CardStepFiguresTest {
  @get:Rule val compose = createComposeRule()

  private val start: CoachStart =
    CoachStart.read(KiffClient.json.parseToJsonElement(File("../../contracts/setup-start.json").readText()).jsonObject["answer"]!!.jsonObject["start"])!!

  private val actions = TafActions(
    answer = { _, _ -> }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
    sendChat = { _, _, _, _ -> }, issuer = "KIFF",
    doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {}),
    coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}),
    connections = ConnectionActions({}, { false }),
    loadVersions = {},
  )

  private val kiffLine = "Read your tafs: up to 500 a day, KIFF's own words"
  private val passed = MutableStateFlow(
    bot.tafs.app.app.AppModel.CoachDraftCheck("{}", null, bot.tafs.app.kiff.SignCheck.Out.Sign(listOf(listOf(kiffLine)))),
  )

  /** [start] with every tool's `limit` and its line's figure changed to [n] a day: tafs cloud saying another figure than the draft. */
  private fun otherFigures(n: Int): CoachStart {
    val raw = KiffClient.json.parseToJsonElement(File("../../contracts/setup-start.json").readText()).jsonObject["answer"]!!.jsonObject["start"]!!.jsonObject
    // The step alone: the draft's bytes keep their own figure.
    val step = raw["coach_tools_step"].toString().replace("Up to 500 a day", "Up to $n a day").replace("\"limit\":500", "\"limit\":$n")
    return CoachStart.read(JsonObject(raw + ("coach_tools_step" to KiffClient.json.parseToJsonElement(step))))!!
  }

  private fun show(s: CoachStart, chats: CoachChatActions) {
    RuntimeEnvironment.setQualifiers("en-w411dp-h891dp-port-xxhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val state = AppState(mode = Mode.kiff, ready = true, kiffAccount = Account("t_01", "acme", capabilities = listOf("members.manage")), coachChecked = true, coachStart = s)
    val fingerprint = bot.tafs.app.signing.Biometry.name(strongEnrolled = true, face = false, fingerprint = true)
    assertTrue("the fixture is the Card step", s.cardStep(fingerprint))
    compose.setContent {
      CompositionLocalProvider(LocalBiometry provides fingerprint) {
        TafsTheme { bot.tafs.app.views.CoachScreen(state, actions, loadCoach = {}, onBack = {}, chats = chats) }
      }
    }
  }

  private fun toolLines(s: CoachStart) = s.tools.step!!.groups.flatMap { g -> g.tools.map { it.does } }.filter { it.isNotBlank() }

  @Test fun theFiguresDrawnAreKiffsAndTheDraftsWhenBothHold() {
    show(start, CoachChatActions(draftCheck = passed))
    assertTrue(start.cardStepSigns)
    compose.onAllNodesWithText(toolLines(start).first()).assertCountEquals(1)
    compose.onNode(hasTestTag(CARD_STEP_EXACT)).performScrollTo().performClick()
    compose.onAllNodesWithText(kiffLine).assertCountEquals(1)
    compose.onNode(hasTestTag(CARD_STEP_GIVE)).performScrollTo().assertIsDisplayed()
  }

  // qa-kiff's condition 1: tafs cloud's figures differ from the draft's; only KIFF's are drawn, and nothing is offered to sign.
  @Test fun tafsCloudsOwnFiguresThatDifferFromTheDraftAreNeverDrawn() {
    val other = otherFigures(999)
    assertTrue("the step's figures differ from the draft's", !other.cardStepSigns)
    show(other, CoachChatActions(draftCheck = passed))
    for (line in toolLines(other)) compose.onAllNodesWithText(line).assertCountEquals(0)
    compose.onAllNodesWithText("999", substring = true).assertCountEquals(0)
    compose.onNode(hasTestTag(CARD_STEP_EXACT)).performScrollTo().performClick()
    compose.onAllNodesWithText(kiffLine).assertCountEquals(1)
    compose.onAllNodes(hasTestTag(CARD_STEP_GIVE)).assertCountEquals(0)
  }

  // An item tool's line is its item Card's figure alone, a Card each taf signs on its own (`in_draft: false`): nothing on this
  // step holds it, so it isn't drawn, while the tools whose Cards this draft signs keep theirs.
  @Test fun anItemToolsFigureThisDraftDoesntSignIsNeverDrawn() {
    val items: CoachStart = CoachStart.read(KiffClient.json.parseToJsonElement(File("../../contracts/setup-start-items.json").readText()).jsonObject["answer"])!!
    val itemLines = items.tools.step!!.groups.flatMap { g -> g.tools.filter { it.inDraft == false }.map { it.does } }
    assertTrue("the fixture has item tools", itemLines.isNotEmpty() && items.cardStepSigns)
    show(items, CoachChatActions(draftCheck = passed))
    compose.onAllNodesWithText("for each taf", substring = true).assertCountEquals(0)
    val signed = items.tools.step!!.groups.flatMap { g -> g.tools.filter { it.inDraft != false }.map { it.does } }.first { it.isNotBlank() }
    compose.onAllNodesWithText(signed).assertCountEquals(1)
  }

  // qa-kiff's condition 2: with no check that passed (the preview failed, or none yet), no figure at all, and no Give.
  private fun noFigure(chats: CoachChatActions) {
    show(start, chats)
    for (line in toolLines(start)) compose.onAllNodesWithText(line).assertCountEquals(0)
    compose.onAllNodesWithText("a day", substring = true).assertCountEquals(0)
    compose.onAllNodes(hasTestTag(CARD_STEP_GIVE)).assertCountEquals(0)
  }

  @Test fun withNoCheckYetNoFigureIsDrawn() = noFigure(CoachChatActions())

  @Test fun withNoPreviewReadNoFigureIsDrawn() = noFigure(CoachChatActions(draftCheck = MutableStateFlow(null)))

  @Test fun withAPreviewThatFailedNoFigureIsDrawn() = noFigure(
    CoachChatActions(draftCheck = MutableStateFlow(bot.tafs.app.app.AppModel.CoachDraftCheck("{}", null, bot.tafs.app.kiff.SignCheck.Out.Refuse("preview")))),
  )
}
