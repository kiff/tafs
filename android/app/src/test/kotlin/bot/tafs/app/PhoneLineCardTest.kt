package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Home
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.views.PHONE_LINE_ANSWERED
import bot.tafs.app.views.PHONE_LINE_OPEN
import bot.tafs.app.views.PhoneLineCardView
import bot.tafs.app.views.PhoneLinePanel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A proposed phone line, tafs cloud's own card in Coach's chat (`phone_line`) and its line in Needs you (Home's `phone_lines`):
 * drawn only from tafs cloud's whole words, its button opening the route tafs cloud names, and once answered its words alone.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class PhoneLineCardTest {
  @get:Rule val compose = createComposeRule()

  private val route = "taf/taf-1ead0000000000000000/setup/starts-when"

  private fun card(words: String = """{"title":"Give Refunds a phone number","line":"2,000 credits a month. Claiming asks you first.","open":"Open"}""", extra: String = ""): SetupComponent =
    KiffClient.json.decodeFromString(
      SetupComponent.serializer(),
      """{"type":"phone_line","id":"phone-line-taf-1","taf":{"id":"taf-1ead0000000000000000","name":"Refunds"},"last4":"4821","credits":2000,
         "expires":"2026-12-17T00:30:00Z","route":"$route","words":$words$extra}""",
    )

  @Test fun aPhoneLineCardIsAKindTheThreadDrawsWithTafsCloudsWordsAndRoute() {
    assertTrue("phone_line" in SetupComponent.KINDS)
    val line = card().phoneLine!!
    assertEquals("Give Refunds a phone number", line.title)
    assertEquals("2,000 credits a month. Claiming asks you first.", line.line)
    assertEquals("Open", line.open)
    assertEquals(route, line.route)
    assertEquals("4821", card().last4)
  }

  @Test fun aCardWhoseWordsArentWholeDrawsNothingAndOnlyItsOwnTypeIsOne() {
    assertNull(card(words = """{"line":"2,000 credits a month.","open":"Open"}""").phoneLine)
    assertNull(card(words = """{"title":"  ","line":"x","open":"Open"}""").phoneLine)
    assertNull(card(words = "\"Open\"").phoneLine)
    val notice = KiffClient.json.decodeFromString(SetupComponent.serializer(), """{"type":"notice","id":"n1","words":{"title":"t","line":"l"}}""")
    assertNull(notice.phoneLine)
  }

  @Test fun aCardsWordsLoseDirectionCharactersBeforeTheyreDrawn() {
    val line = card(words = """{"title":"Give Refunds a phone number","line":"\u202E2,000 credits a month.","open":"Open"}""").phoneLine!!
    assertFalse(line.line.contains('\u202E'))
  }

  @Test fun whileItWaitsTheButtonOpensTafsCloudsRoute() {
    var opened: String? = null
    compose.setContent { TafsTheme { PhoneLineCardView(card().phoneLine!!, answered = null) { opened = it } } }
    compose.onNodeWithText("Give Refunds a phone number").assertIsDisplayed()
    compose.onNodeWithTag(PHONE_LINE_OPEN).performClick()
    assertEquals(route, opened)
  }

  @Test fun answeredItSaysWhatCameOfItAndOffersNoButton() {
    compose.setContent { TafsTheme { PhoneLineCardView(card().phoneLine!!, answered = "Refunds' line ending 4821 is claimed.") { } } }
    compose.onNodeWithTag(PHONE_LINE_ANSWERED).assertIsDisplayed()
    compose.onNodeWithText("Refunds' line ending 4821 is claimed.").assertIsDisplayed()
    assertEquals(0, compose.onAllNodesWithTagCount(PHONE_LINE_OPEN))
  }

  @Test fun withNoRouteServedTheCardHasNoButton() {
    val line = card(extra = "").phoneLine!!.copy(route = null)
    compose.setContent { TafsTheme { PhoneLineCardView(line, answered = null) { } } }
    assertEquals(0, compose.onAllNodesWithTagCount(PHONE_LINE_OPEN))
  }

  @Test fun homesPhoneLinesAreReadAndOnlyWholeOnesAreDrawn() {
    val home = KiffClient.json.decodeFromString(
      Home.serializer(),
      """{"tafs":[],"others":[],"removing":[],"phone_lines":[
           {"taf":{"id":"taf-1","name":"Refunds"},"last4":"4821","expires":"2026-12-17T00:30:00Z","route":"$route",
            "words":{"title":"Give Refunds a phone number","line":"Waiting for you: the line ending 4821.","open":"Open"}},
           {"taf":{"id":"taf-2","name":"Desk"},"last4":"0001","route":"","words":{"title":"t","line":"l","open":"o"}}]}""",
    )
    val lines = home.phoneLines.orEmpty()
    assertEquals(2, lines.size)
    assertEquals(listOf(true, false), lines.map { it.drawable })
  }

  @Test fun needsYousLineOpensTheRouteTafsCloudNames() {
    val home = KiffClient.json.decodeFromString(
      Home.serializer(),
      """{"tafs":[],"others":[],"removing":[],"phone_lines":[{"taf":{"id":"taf-1","name":"Refunds"},"last4":"4821","route":"$route",
           "words":{"title":"Give Refunds a phone number","line":"Waiting for you: the line ending 4821.","open":"Open"}}]}""",
    )
    var opened: String? = null
    compose.setContent { TafsTheme { PhoneLinePanel(home.phoneLines!!.single()) { opened = it } } }
    compose.onNodeWithText("Waiting for you: the line ending 4821.").assertIsDisplayed()
    compose.onNodeWithTag("phone-line-open-4821").performClick()
    assertEquals(route, opened)
  }

  @Test fun homeIsReadSayingThisAppDrawsAPhoneLinesRow() = kotlinx.coroutines.test.runTest {
    val transport = FakeTransport()
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    bot.tafs.app.kiff.TafsCloud(transport, token = "at_1").home()
    val url = transport.requestsTo("GET /v1/home").single().url
    val can = java.net.URI.create(url).query.split("&").single { it.startsWith("can=") }.removePrefix("can=").split(",")
    assertTrue(url, "phone_line" in can)
  }

  private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithTagCount(tag: String): Int =
    onAllNodes(androidx.compose.ui.test.hasTestTag(tag)).fetchSemanticsNodes().size
}
