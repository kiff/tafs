package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafSetup
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.ConnectionRemovalText
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A connection the taf uses (docs/api.md, "The taf's setup"): tafs cloud says what the plain Remove access stops (`removal`), and
 * its confirmation shows that line before the button. The app works out none of it: no line sent, nothing drawn.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class ConnectionRemovalTest {
  @get:Rule val compose = createComposeRule()

  private val stops = "Version 4 of Unpaid Qonto invoices, the installed one, uses it: Unpaid Qonto invoices stops working until you connect it again."
  private fun row(id: String, extra: String = "") =
    """{"id":"$id","name":"Qonto","status":"connected","status_words":"Connected"$extra}"""

  private fun setup() = KiffClient.json.decodeFromString<TafSetup>("""{"connections":[
    ${row("g_used", ""","removal":{"words":"$stops"}""")},
    ${row("g_plain")},
    ${row("g_blank", ""","removal":{"words":"  "}""")},
    ${row("g_odd", ""","removal":"yes"""")}]}""").connections.associateBy { it.id }

  @Test fun aRowCarriesRemovalOnlyWithItsWords() {
    val byId = setup()
    assertEquals(stops, byId.getValue("g_used").removal?.words)
    assertNull(byId.getValue("g_plain").removal)
    assertNull(byId.getValue("g_blank").removal)
    assertNull("another shape reads as none, and the row still reads", byId.getValue("g_odd").removal)
    assertEquals(4, byId.size)
  }

  @Test fun theConfirmationSaysWhatStopsBeforeTheUsualLine() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { ConnectionRemovalText(setup().getValue("g_used")) } }
    compose.onNodeWithTag("connection-removal-words").assertExists()
    compose.onNodeWithText(stops).assertExists()
    compose.onNodeWithText(Words.Connect.disconnectBody).assertExists()
  }

  @Test fun withNoLineOnlyTheUsualOneShows() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent { TafsTheme { ConnectionRemovalText(setup().getValue("g_plain")) } }
    compose.onNodeWithTag("connection-removal-words").assertDoesNotExist()
    compose.onNodeWithText(Words.Connect.disconnectBody).assertExists()
  }
}
