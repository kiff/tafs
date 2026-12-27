package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.AgentDraft
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.OpenTrial
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.model.Words
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.ConnectionActions
import bot.tafs.app.views.DoorActions
import bot.tafs.app.views.TafActions
import bot.tafs.app.views.TrialScreen
import bot.tafs.app.views.VersionActions
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * After a try, Install signs the trial's Card: the question draws that Card's lines, and its yes signs the version drawn. With no
 * Card drawn there's no Install on it (docs/android-app.md, Versions).
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class TrialInstallCardTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private val line = "Refund a payment: up to €100.00 each"
  private val draft: AgentDraft = KiffClient.json.decodeFromString(
    AgentDraft.serializer(),
    """{"id":"dr_t","agent_id":"refunds-1","status":"trying","version":"v3","label":"Refunds",
        "cards":[{"grants":[{"action":"create_refund","title":"Refund a payment"}],"lines":["$line"]}]}""",
  )
  private val taf = Taf(id = "refunds-1", name = "Refunds", job = "Refund", tools = emptyList(), colorIndex = 1, card = Card(emptyList(), "You"), cloudId = "taf_1")
  private val state = AppState(mode = Mode.kiff, tafs = listOf(taf), openTrials = mapOf("refunds-1" to OpenTrial(n = 2, draft = "dr_t")))
  private val tafActions = TafActions(
    answer = { _, _ -> }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
    sendChat = { _, _, _, _ -> }, issuer = "KIFF",
    doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {}),
    coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}),
    connections = ConnectionActions({ false }),
  )

  private fun actions(card: AgentDraft?, installed: MutableList<String>) = VersionActions(
    load = {}, prepare = { _, _, _, _ -> null }, card = { _, _ -> null }, use = { _, _, _ -> false }, cancel = {},
    loadTrial = {}, trialCard = { _, _ -> null }, startTrying = { _, _, _ -> null },
    installTrial = { _, shown -> installed += shown; true }, goBack = { false }, trialDraft = { card },
  )

  @Test fun installDrawsTheTrialsCardAndSignsTheVersionItDrew() {
    val installed = mutableListOf<String>()
    compose.setContent { TafsTheme { TrialScreen("refunds-1", state, actions(draft, installed), tafActions, onBack = {}) } }
    compose.onNodeWithText(Words.Version.install).performClick()
    compose.waitForIdle()
    compose.onNodeWithText(line).assertExists()
    compose.onNodeWithText(Words.Version.installWith(Words.Approval.Biometry.screenLock)).performClick()
    compose.waitForIdle()
    assertEquals(listOf("v3"), installed)
  }

  @Test fun aTrialCardNotReadHasNoInstallOnTheQuestion() {
    val installed = mutableListOf<String>()
    compose.setContent { TafsTheme { TrialScreen("refunds-1", state, actions(null, installed), tafActions, onBack = {}) } }
    compose.onNodeWithText(Words.Version.install).performClick()
    compose.waitForIdle()
    compose.onNodeWithText(Words.Version.trialCardUnreadable).assertExists()
    compose.onNodeWithText(Words.Version.installWith(Words.Approval.Biometry.screenLock)).assertDoesNotExist()
    assertTrue(installed.isEmpty())
  }
}
