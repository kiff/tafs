package bot.tafs.app

import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.ConnectApps
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.BrowsersSection
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Connect apps' Browsers (design/connect-apps-mockup, "Browsers, then each browser"), as Linux and the Mac draw it: its heading
 * and line first, the two ways in tafs cloud's order, and the cloud browser's saved sign-ins under its way, set in. With no cloud
 * way sent, the sign-ins come after the ways, never dropped; with neither, no heading at all.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h3000dp-port")
class BrowsersSectionTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private val cloud = """{"way":"cloud","words":{"title":"Cloud browser","line":"Works while your computer is off."}}"""
  private val chrome = """{"way":"chrome","words":{"title":"Chrome extension","line":"Works in your Chrome."}}"""
  private val saved = """"saved_sign_ins":[{"grant":"g_9","site":"books.example","used_by":["Month end"],"health":{"state":"signed_in","words":{"line":"Signed in"}}}]"""

  private fun read(ways: String, signIns: Boolean = true) =
    KiffClient.json.decodeFromString<ConnectApps>("""{"apps":[],"ways":[$ways]${if (signIns) ",$saved" else ""}}""")

  private fun draw(apps: ConnectApps) = compose.setContent { TafsTheme { Column { BrowsersSection(apps, null, null) } } }

  private fun top(tag: String) = compose.onNodeWithTag(tag).fetchSemanticsNode().boundsInRoot.top
  private fun bottom(tag: String) = compose.onNodeWithTag(tag).fetchSemanticsNode().boundsInRoot.bottom
  private fun left(tag: String) = compose.onNodeWithTag(tag).fetchSemanticsNode().boundsInRoot.left

  @Test fun theSignInsSitUnderTheCloudBrowserSetInAfterTheHeading() {
    draw(read("$cloud,$chrome"))
    val heading = compose.onNodeWithText(Words.Connect.V2.browsers, ignoreCase = true).fetchSemanticsNode().boundsInRoot.top
    compose.onNodeWithText(Words.Connect.V2.browsersSubtitle).assertExists()
    assertTrue("the heading first", heading < top("way-cloud"))
    assertTrue("under the cloud way", bottom("way-cloud") <= top("saved-sign-ins"))
    assertTrue("before the next way", bottom("saved-sign-ins") <= top("way-chrome"))
    assertTrue("set in", left("saved-sign-ins") > left("way-cloud"))
  }

  @Test fun inTafsCloudsOrderWhicheverWayComesFirst() {
    draw(read("$chrome,$cloud"))
    assertTrue(bottom("way-chrome") <= top("way-cloud"))
    assertTrue("still under the cloud way", bottom("way-cloud") <= top("saved-sign-ins"))
  }

  @Test fun noCloudWaySentPutsTheSignInsAfterTheWaysNeverDropped() {
    draw(read(chrome))
    assertTrue(bottom("way-chrome") <= top("saved-sign-ins"))
  }

  @Test fun neitherAWayNorASignInDrawsNoHeading() {
    draw(read("", signIns = false))
    compose.onNodeWithText(Words.Connect.V2.browsers, ignoreCase = true).assertDoesNotExist()
  }
}
