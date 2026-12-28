package bot.tafs.app

import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Switching
import bot.tafs.app.kiff.Version
import bot.tafs.app.model.Res
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.model.Words
import bot.tafs.app.views.SwitchUnderWay
import bot.tafs.app.views.VersionActions
import bot.tafs.app.views.VersionsSheet
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A live test (154): Finish on a switch under way answered "didn't finish" in words the owner never saw, drawn under the version
 * list, below the fold, while the row they tapped looked the same. Why it didn't finish now sits right under Finish.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class SwitchErrorTest {
  @get:Rule val compose = createComposeRule()

  private val why = "Installing version 4 didn't finish. Version 4 isn't installed: its scheduled check reads something none of this taf's connections reaches now."
  private val version = Version(n = 4, created = Instant.parse("2026-11-28T22:56:48Z"))

  @Test fun whyItDidntFinishSitsUnderFinish() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { SwitchUnderWay(Switching(n = 4), version, working = false, error = why, onFinish = {}, onCancel = {}) } }
    compose.onNodeWithTag("switch-error").assertExists()
    compose.onNodeWithText(why).assertExists()
  }

  @Test fun whileItWorksTheLastErrorIsntShown() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { SwitchUnderWay(Switching(n = 4), version, working = true, error = why, onFinish = {}, onCancel = {}) } }
    compose.onNodeWithTag("switch-error").assertDoesNotExist()
  }

  @Test fun withNoErrorNothingIsDrawn() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { SwitchUnderWay(Switching(n = 4), version, working = false, error = null, onFinish = {}, onCancel = {}) } }
    compose.onNodeWithTag("switch-error").assertDoesNotExist()
  }

  private val actions = VersionActions(
    load = {}, prepare = { _, _, _, _ -> null }, card = { _, _ -> null }, use = { _, _, _ -> false }, cancel = {},
    loadTrial = {}, trialCard = { _, _ -> null }, startTrying = { _, _, _ -> null }, installTrial = { _, _ -> false }, goBack = { false },
  )

  /** A version live whose check didn't move: tafs cloud's words and its button, which asks the model to move only the check. */
  @Test fun aCheckThatDidntMoveShowsTafsCloudsWordsAndMoveTheCheck() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val asked = mutableListOf<String>()
    val moving = VersionActions(
      load = {}, prepare = { _, _, _, _ -> null }, card = { _, _ -> null }, use = { _, _, _ -> false }, cancel = {},
      loadTrial = {}, trialCard = { _, _ -> null }, startTrying = { _, _, _ -> null }, installTrial = { _, _ -> false }, goBack = { false },
      moveCheck = { asked += it; true },
    )
    val versions = (1..2).map { Version(n = it, created = Instant.parse("2026-11-2${it}T09:00:00Z")) }
    val notMoved = bot.tafs.app.kiff.CheckNotMoved("Version 2 is live, but its check still reads the removed connection.", "Move the check", "t", "g")
    val state = AppState(mode = Mode.kiff, versions = mapOf("taf_1" to versions), checksNotMoved = mapOf("taf_1" to (2 to notMoved)))
    compose.setContent { TafsTheme { VersionsSheet("taf_1", state, moving, onOpenTrial = {}, onClose = {}) } }
    compose.onNodeWithText(notMoved.words).assertExists()
    compose.onNodeWithText("Move the check").performClick()
    compose.waitForIdle()
    assertEquals(listOf("taf_1"), asked)
  }

  /**
   * A version Coach installed itself whose alert's Go back was tapped (install line B): the alert's words and its button at the
   * top of Versions, which asks the model to go back; ended, or for another taf, nothing is drawn.
   */
  @Test fun withNoSwitchTheReasonSitsAboveTheVersions() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val kept = "Version 4 isn't installed. The Card you confirmed for it stays."
    val versions = (1..4).map { Version(n = it, created = Instant.parse("2026-11-2${it}T09:00:00Z")) }
    val state = AppState(mode = Mode.kiff, versions = mapOf("taf_1" to versions), versionErrors = mapOf("taf_1" to kept))
    compose.setContent { TafsTheme { VersionsSheet("taf_1", state, actions, onOpenTrial = {}, onClose = {}) } }
    compose.waitForIdle()
    val error = compose.onNodeWithTag("versions-error").assertExists().getUnclippedBoundsInRoot()
    val newest = compose.onNodeWithText(Words.Version.number("4")).getUnclippedBoundsInRoot()
    assertTrue("the reason is drawn above the newest version", error.bottom <= newest.top)
  }
}
