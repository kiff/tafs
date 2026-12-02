package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.printToString
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.HealthFix
import bot.tafs.app.kiff.TafHealth
import bot.tafs.app.views.HealthLines
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** A taf's health lines and their fix buttons are tafs cloud's words, drawn with no direction character, as every other line from it. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w411dp-h2000dp")
class HealthLinesScreenTest {
  @get:Rule val compose = createComposeRule()

  @Test fun healthLinesAndFixWordsCarryNoDirectionCharacter() {
    val health = TafHealth(
      level = "failing",
      lines = listOf("Sign in\u202e to Stripe again", "Out of credits"),
      fixes = listOf(HealthFix(0, "coach", "Ask\u202e Coach", say = "Reconnect Stripe"), HealthFix(1, "credits", "Add\u202e credits")),
    )
    compose.setContent { TafsTheme { HealthLines(health, canUseCoach = true, onCoach = {}, onPlan = {}) } }
    compose.onNodeWithText("Sign in to Stripe again").assertExists()
    compose.onNodeWithText("Ask Coach").assertExists()
    compose.onNodeWithText("Add credits").assertExists()
    assertFalse("no U+202E drawn", compose.onRoot(useUnmergedTree = true).printToString(maxDepth = 50).contains("\u202e"))
  }
}
