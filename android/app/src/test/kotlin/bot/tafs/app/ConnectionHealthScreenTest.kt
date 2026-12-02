package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.printToString
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.ConnectApps
import bot.tafs.app.kiff.ConnectedSite
import bot.tafs.app.views.ConnectedSiteRow
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** A connection's health words are tafs cloud's, drawn with no direction character, as every other line from it. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w411dp-h2000dp")
class ConnectionHealthScreenTest {
  @get:Rule val compose = createComposeRule()

  @Test fun aSitesHealthLineAndWhyCarryNoDirectionCharacter() {
    val site = ConnectedSite(
      "books.example",
      ConnectApps.SiteHealth(state = "stopped", words = ConnectApps.HealthWords(line = "Signed\u202e out", why = "The site\u202e asked again")),
    )
    compose.setContent { TafsTheme { ConnectedSiteRow("g_1", site) } }
    compose.onNodeWithText("Signed out").assertExists()
    compose.onNodeWithText("The site asked again").assertExists()
    assertFalse("no U+202E drawn", compose.onRoot(useUnmergedTree = true).printToString(maxDepth = 50).contains("\u202e"))
  }
}
