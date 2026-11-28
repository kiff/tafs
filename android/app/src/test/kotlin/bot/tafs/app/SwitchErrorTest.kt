package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Switching
import bot.tafs.app.kiff.Version
import bot.tafs.app.model.Res
import bot.tafs.app.views.SwitchUnderWay
import java.time.Instant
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
}
