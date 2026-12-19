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

/**
 * Why an Approve on Coach's Card step didn't go is drawn above the button, where it's seen (docs/coach.md, "Coach's tools step").
 * Under the button, inside the step's capped scroll, "Sign in with KIFF again to approve from this phone." was off screen, and
 * Approve looked like it did nothing.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class CoachStepErrorTest {
  @get:Rule val compose = createComposeRule()

  private val start: CoachStart =
    CoachStart.read(KiffClient.json.parseToJsonElement(File("../../contracts/setup-start.json").readText()).jsonObject["answer"]!!.jsonObject["start"])!!

  private val actions = TafActions(
    answer = { _, _ -> }, togglePause = {}, revoke = {}, loadMemory = {}, forget = { _, _ -> }, loadChat = {},
    sendChat = { _, _, _, _ -> }, issuer = "KIFF",
    doors = DoorActions({}, { _, _ -> null }, { _, _, _ -> }, { _, _ -> }, { _, _, _, _ -> }, { _, _, _ -> }, { _, _, _, _ -> }, {}),
    coach = CoachActions(answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {}),
    connections = ConnectionActions({ false }),
    loadVersions = {},
  )

  /** The step as this phone checked it against KIFF's own preview: passed, so Give is offered (AppModel.coachDraftCheck). */
  private val signed = bot.tafs.app.views.CoachChatActions(
    draftCheck = kotlinx.coroutines.flow.MutableStateFlow(
      bot.tafs.app.app.AppModel.CoachDraftCheck("{}", null, bot.tafs.app.kiff.SignCheck.Out.Sign(listOf(listOf("See your tafs")))),
    ),
  )

  @Test fun whyApproveDidntGoIsAboveTheButtonAndOnScreen() {
    RuntimeEnvironment.setQualifiers("en-w411dp-h891dp-port-xxhdpi")
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val why = Words.SignIn.againToSignDevice(bot.tafs.app.model.ThisDevice.word)
    val state = AppState(
      mode = Mode.kiff, ready = true, kiffAccount = Account("t_01", "acme", capabilities = listOf("members.manage")),
      coachChecked = true, coachStart = start, coachToolsError = why,
    )
    val fingerprint = bot.tafs.app.signing.Biometry.name(strongEnrolled = true, face = false, fingerprintEnrolled = true)
    assertTrue("the fixture is the Card step", start.cardStep(fingerprint) && start.cardStepSigns)
    compose.setContent {
      CompositionLocalProvider(LocalBiometry provides fingerprint) {
        TafsTheme { bot.tafs.app.views.CoachScreen(state, actions, loadCoach = {}, onBack = {}, chats = signed) }
      }
    }
    compose.waitForIdle()
    val error = compose.onNode(hasTestTag(CARD_STEP_ERROR), useUnmergedTree = true)
    error.assertExists()
    val give = compose.onNode(hasTestTag(CARD_STEP_GIVE), useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
    val said = error.fetchSemanticsNode().boundsInRoot
    assertTrue("the reason is above Approve ($said, $give)", said.bottom <= give.top)
    // Scrolled to the button, the reason is on screen with it.
    compose.onNode(hasTestTag(CARD_STEP_GIVE), useUnmergedTree = true).performScrollTo()
    error.assertIsDisplayed()
  }
}
