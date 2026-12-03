package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.model.Res
import bot.tafs.app.views.ALERTS_INTRO_NOT_NOW
import bot.tafs.app.views.ALERTS_INTRO_ON
import bot.tafs.app.views.AlertsIntro
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The alerts screen before Android's prompt (app 1.2): the approved words, then Turn on alerts or Not now, and nothing else. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h1600dp-port")
class AlertsIntroTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  @Test fun itSaysWhatAlertsAreForThenAsks() {
    val taps = mutableListOf<String>()
    compose.setContent { TafsTheme { AlertsIntro(onTurnOn = { taps += "on" }, onNotNow = { taps += "not now" }) } }
    compose.onNodeWithText("Turn on alerts, so nothing waits on you").assertIsDisplayed()
    compose.onNodeWithText("See it on your watch").assertIsDisplayed()
    compose.onNodeWithText("No ads and no marketing, ever. Only your tafs' work and your account.").assertIsDisplayed()
    compose.onNodeWithTag(ALERTS_INTRO_ON).performScrollTo().performClick()
    compose.onNodeWithTag(ALERTS_INTRO_NOT_NOW).performScrollTo().performClick()
    assertEquals(listOf("on", "not now"), taps)
  }

  @Test fun turnOnWaitsWhileAlertsAreBeingTurnedOn() {
    compose.setContent { TafsTheme { AlertsIntro(onTurnOn = {}, onNotNow = {}, busy = true) } }
    compose.onNodeWithTag(ALERTS_INTRO_ON).performScrollTo().assertIsNotEnabled()
  }
}
