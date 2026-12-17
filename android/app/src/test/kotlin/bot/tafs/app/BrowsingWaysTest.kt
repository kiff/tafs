package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.ConnectApps
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Res
import bot.tafs.app.views.WayCard
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * How a taf uses websites (docs/api.md, "The two ways"): Connect apps' read carries both ways at the account level, each in tafs
 * cloud's words. The app reads each way on its own and draws its words as they come; it works out nothing about either.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class BrowsingWaysTest {
  @get:Rule val compose = createComposeRule()

  private val read = """{"apps":[],"ways":[
    {"way":"cloud","words":{"title":"Cloud browser","line":"Works while your computer is off.",
      "facts":["A fresh browser for each run, only on the sites you allow.","You sign in once, in a live view. Your password is never kept."],
      "status":"2 sign-ins saved"}},
    {"way":"chrome","words":{"title":"Chrome extension","line":"Works in your Chrome, where you're signed in.",
      "facts":["Uses the sign-ins already in your Chrome. Your passwords stay there."]}},
    {"way":"later","words":{"title":""}},
    {"bad":true}]}"""

  @Test fun bothWaysAreReadOneAtATimeAndOneWithoutATitleIsLeftOut() {
    val ways = KiffClient.json.decodeFromString<ConnectApps>(read).ways
    assertEquals(listOf("cloud", "chrome"), ways.map { it.way })
    assertEquals("2 sign-ins saved", ways[0].words.status)
    assertNull(ways[1].words.status)
  }

  @Test fun aReadWithoutWaysHasNone() {
    assertEquals(emptyList<ConnectApps.Way>(), KiffClient.json.decodeFromString<ConnectApps>("""{"apps":[]}""").ways)
  }

  @Test fun aSavedSignInOffersSignInAgainWhenTafsCloudDoesWhateverItsHealth() {
    // A healthy sign-in can still be refreshed: the button follows tafs cloud's `sign_in`, never the app's reading of the health.
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val read = KiffClient.json.decodeFromString<ConnectApps>("""{"apps":[],"saved_sign_ins":[
      {"grant":"g_9","site":"books.example","used_by":["Month end"],"health":{"state":"signed_in","words":{"line":"Signed in · checked today 07:00"}},
        "sign_in":{"title":"Sign in again"}},
      {"grant":"g_7","site":"supplier-portal.example","health":{"state":"needs_you_soon","words":{"line":"Needs you by Tue 2 Dec","why":"The site set your saved sign-in to end on 2 Dec."}}}]}""")
    val opened = mutableListOf<String>()
    compose.setContent { TafsTheme { androidx.compose.foundation.layout.Column { read.savedSignIns.forEach { bot.tafs.app.views.SavedSignInRow(it) { g -> opened += g } } } } }
    compose.onNodeWithText("Sign in again").performClick()
    assertEquals(listOf("g_9"), opened)
    // Needs the owner, but tafs cloud sent no action: the line, and its why behind the ⓘ, no button of the app's own.
    compose.onNodeWithText("The site set your saved sign-in to end on 2 Dec.").assertDoesNotExist()
    compose.onNodeWithTag("saved-sign-in-why").performClick()
    compose.onNodeWithText("The site set your saved sign-in to end on 2 Dec.").assertExists()
  }

  @Test fun theTafsThatUseASavedSignInAreTafsCloudsWordsBesideItsHealth() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val read = KiffClient.json.decodeFromString<ConnectApps>("""{"apps":[],"saved_sign_ins":[
      {"grant":"g_9","site":"books.example","used_by":["Month end","Payroll"],"used_by_words":"used by Month end and Payroll",
        "health":{"state":"signed_in","words":{"line":"Signed in · checked today 07:00"}}},
      {"grant":"g_8","site":"tax-office.example","used_by":["VAT return"],"health":{"state":"stopped","words":{"line":"Stopped working at 07:55"}}}]}""")
    compose.setContent { TafsTheme { bot.tafs.app.views.SavedSignIns(read.savedSignIns) {} } }
    compose.onNodeWithTag("saved-sign-ins").assertExists()
    // One line: the health, then tafs cloud's words for who uses it; the app joins no names of its own.
    compose.onNodeWithText("Signed in · checked today 07:00 · used by Month end and Payroll").assertExists()
    // A tafs cloud that sends no words for it: the health alone, and the names listed under it as before.
    compose.onNodeWithText("Stopped working at 07:55").assertExists()
    compose.onNodeWithText("VAT return").assertExists()
  }

  @Test fun aSitesInitialsAreItsFirstTwoParts() {
    assertEquals("SP", bot.tafs.app.views.siteInitials("supplier-portal.example"))
    assertEquals("BO", bot.tafs.app.views.siteInitials("books.example"))
  }

  @Test fun aSignInThatNeedsYouHasTafsCloudsEyebrowAndWhyBesideLater() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val soon = KiffClient.json.decodeFromString<bot.tafs.app.kiff.SignInItem>("""{"kind":"sign_in_soon","grant":"g_7","site":"supplier-portal.example",
      "taf":{"id":"taf_1","name":"File invoices"},"words":{"eyebrow":"Sign-in · needs you soon","title":"supplier-portal.example asks you to sign in again",
      "line":"File invoices runs there at 8:00.","sign_in":"Sign in again","later":"Later","why":"tafs opened one page this morning.","why_title":"Why?"}}""")
    val pressed = mutableListOf<bot.tafs.app.views.SignInAnswer>()
    compose.setContent { TafsTheme { bot.tafs.app.views.SignInPanel(soon, busy = false) { _, a -> pressed += a } } }
    compose.onNodeWithText("SIGN-IN · NEEDS YOU SOON").assertExists()
    // Why? shows tafs cloud's words, and only on the tap.
    compose.onNodeWithText("tafs opened one page this morning.").assertDoesNotExist()
    compose.onNodeWithText("Why?").performClick()
    compose.onNodeWithText("tafs opened one page this morning.").assertExists()
    compose.onNodeWithText("Later").performClick()
    assertEquals(listOf(bot.tafs.app.views.SignInAnswer.Later), pressed)
  }

  @Test fun withoutTafsCloudsWhyLabelTheWhyShowsAsBeforeAndNoWhyIsDrawn() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val stopped = KiffClient.json.decodeFromString<bot.tafs.app.kiff.SignInItem>("""{"kind":"sign_in_stopped","grant":"g_8","site":"tax-office.example",
      "taf":{"id":"taf_2","name":"VAT return"},"words":{"title":"Your sign-in at tax-office.example","line":"VAT return's 8:00 run waits for you.",
      "sign_in":"Sign in again","skip":"Skip this run","why":"tafs opened one page at 7:55."}}""")
    compose.setContent { TafsTheme { bot.tafs.app.views.SignInPanel(stopped, busy = false) { _, _ -> } } }
    compose.onNodeWithText("tafs opened one page at 7:55.").assertExists()
    compose.onNodeWithTag("sign-in-why").assertDoesNotExist()
    compose.onNodeWithText("Skip this run").assertExists()
  }

  @Test fun aWayIsDrawnInTafsCloudsWords() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val cloud = KiffClient.json.decodeFromString<ConnectApps>(read).ways.first()
    compose.setContent { TafsTheme { WayCard(cloud) } }
    compose.onNodeWithTag("way-cloud").assertExists()
    compose.onNodeWithText("Cloud browser").assertExists()
    compose.onNodeWithText("Works while your computer is off.").assertExists()
    compose.onNodeWithText("· A fresh browser for each run, only on the sites you allow.").assertExists()
    compose.onNodeWithText("2 sign-ins saved").assertExists()
  }

  @Test fun anUnpairedChromeLeadsToPairingOneAndOnlyWhereChromesAreOffered() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val chrome = KiffClient.json.decodeFromString<ConnectApps.Way>("""{"way":"chrome","paired":false,"words":{"title":"Chrome extension","line":"Works in your Chrome."}}""")
    var opened = 0
    compose.setContent { TafsTheme { WayCard(chrome) { opened++ } } }
    compose.onNodeWithTag("way-pair-chrome", useUnmergedTree = true).assertExists()
    compose.onNodeWithTag("way-chrome").performClick()
    assertEquals(1, opened)
    // planque lists no Chromes for the account (404): the card offers nothing to pair.
    val open: () -> Unit = { opened++ }
    assertNull(bot.tafs.app.views.pairChromeIfOffered(null, open))
    assertEquals(open, bot.tafs.app.views.pairChromeIfOffered(emptyList(), open))
  }

  @Test fun aChromeWayWithNoPairedSaidLeadsToPairingOnlyWhenPlanqueListsNone() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    // tafs cloud left `paired` out: planque's list, read and empty, is what says none is paired.
    val chrome = KiffClient.json.decodeFromString<ConnectApps.Way>("""{"way":"chrome","words":{"title":"Chrome extension","line":"Works in your Chrome."}}""")
    var opened = 0
    val listedNone = androidx.compose.runtime.mutableStateOf(true)
    compose.setContent { TafsTheme { WayCard(chrome, noChromeListed = listedNone.value) { opened++ } } }
    compose.onNodeWithTag("way-pair-chrome", useUnmergedTree = true).assertExists()
    compose.onNodeWithTag("way-chrome").performClick()
    assertEquals(1, opened)
    // A Chrome in the list: nothing to pair, and no other line either.
    listedNone.value = false
    compose.waitForIdle()
    compose.onNodeWithTag("way-pair-chrome", useUnmergedTree = true).assertDoesNotExist()
    compose.onNodeWithTag("way-chromes-not-loaded", useUnmergedTree = true).assertDoesNotExist()
  }

  @Test fun aChromeListThatCouldntBeReadSaysWhyWithTryAgainNeverNothing() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val chrome = KiffClient.json.decodeFromString<ConnectApps.Way>("""{"way":"chrome","paired":false,"words":{"title":"Chrome extension","line":"Works in your Chrome."}}""")
    val why = bot.tafs.app.model.Words.Chrome.notLoaded(why = "The connection timed out.")
    var retried = 0
    // No list (pairChromeIfOffered gives no pairing), and planque's read failed: its why, and Try again.
    compose.setContent { TafsTheme { WayCard(chrome, chromesNotLoaded = why, onRetryChromes = { retried++ }) } }
    compose.onNodeWithTag("way-pair-chrome", useUnmergedTree = true).assertDoesNotExist()
    compose.onNodeWithText(why, useUnmergedTree = true).assertExists()
    compose.onNodeWithTag("way-chromes-retry", useUnmergedTree = true).performClick()
    assertEquals(1, retried)
  }

  @Test fun theCloudWayNeverDrawsTheChromeListsWhy() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val cloud = KiffClient.json.decodeFromString<ConnectApps>(read).ways.first()
    compose.setContent { TafsTheme { WayCard(cloud, noChromeListed = true, chromesNotLoaded = "Couldn't read your Chromes.", onRetryChromes = {}) } }
    compose.onNodeWithTag("way-chromes-not-loaded", useUnmergedTree = true).assertDoesNotExist()
    compose.onNodeWithTag("way-pair-chrome", useUnmergedTree = true).assertDoesNotExist()
  }

  @Test fun settingsKeepsTheChromeRowWhenTheListCouldntBeReadAndA404ClearsTheWhy() {
    val src = { f: String -> java.io.File("src/main/kotlin/bot/tafs/app/" + f).readText() }
    org.junit.Assert.assertTrue("if (state.chromes != null || state.chromesError != null) Action(Words.Chrome.title" in src("views/SettingsView.kt"))
    org.junit.Assert.assertTrue("if (e.status == 404) _state.update { it.copy(chromes = null, chromesError = null) }" in src("app/AppModel.kt"))
  }
}
