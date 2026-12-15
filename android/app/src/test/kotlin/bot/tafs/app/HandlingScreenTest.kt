package bot.tafs.app

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppModel
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.HandlingPage
import bot.tafs.app.model.Res
import bot.tafs.app.views.HANDLING_BACK
import bot.tafs.app.views.HANDLING_LINE
import bot.tafs.app.views.HANDLING_PAGE
import bot.tafs.app.views.HANDLING_ROW
import bot.tafs.app.views.HandlingBlock
import bot.tafs.app.views.HandlingDraw
import bot.tafs.app.views.LocalHandling
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The running list as the chat draws it (work#1114): tafs cloud's line, its full page with the served groups, rows a finger can
 * hit, a row that opens what it names (closing the page first), and Back closing the page alone.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h1600dp-port")
class HandlingScreenTest {
  @get:Rule val compose = createComposeRule()
  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private val page = HandlingPage.read(KiffClient.json.parseToJsonElement("""{"groups":[
    {"group":"need_you","title":"Needs you","items":[
      {"item":"c1","kind":"case","state":"waiting_on_you","line":"Needs you","door":"Email","open":{"screen":"case","taf":"cloud_1","case":"c1"}}]},
    {"group":"today","title":"Today","items":[
      {"item":"r1","kind":"run","state":"working","line":"Working on it","open":{"screen":"activity","taf":"cloud_1","run":"r1"}},
      {"item":"c9","kind":"case","state":"working","line":"Working on it","door":"Email","open":{"screen":"case","taf":"another_taf","case":"c9"}}]}]}"""))!!

  private val taps = mutableListOf<String>()

  private fun draw(count: HandlingPage.Count? = HandlingPage.Count(3, 1, "Handling 3 · 1 needs you")) {
    var open by androidx.compose.runtime.mutableStateOf<Map<String, AppModel.HandlingPages>>(emptyMap())
    compose.setContent {
      TafsTheme {
        CompositionLocalProvider(LocalHandling provides HandlingDraw(
          counts = count?.let { mapOf("t1" to it) } ?: emptyMap(),
          pages = open,
          cloudId = { if (it == "t1") "cloud_1" else null },
          open = { taps += "open"; open = mapOf("t1" to AppModel.HandlingPages(listOf(page))) },
          close = { taps += "close"; open = emptyMap() },
          openCase = { _, c -> taps += "case $c" },
          openRun = { _, r -> taps += "run $r" },
        )) { HandlingBlock("t1") }
      }
    }
  }

  @Test fun theLineIsTafsCloudsWordsAndATapOpensThePageWithItsGroups() {
    draw()
    compose.onNodeWithTag(HANDLING_LINE).assertIsDisplayed().assertHeightIsAtLeast(48.dp)
    compose.onNodeWithText("Handling 3 · 1 needs you").assertIsDisplayed()
    compose.onNodeWithTag(HANDLING_LINE).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(HANDLING_PAGE).assertIsDisplayed()
    // The group's title and the case's state, both tafs cloud's words.
    compose.onAllNodesWithText("Needs you").assertCountEquals(2)
    compose.onNodeWithText("Today").assertIsDisplayed()
    compose.onNodeWithTag(HANDLING_ROW + "c1").assertHeightIsAtLeast(48.dp)
    compose.onNodeWithTag(HANDLING_ROW + "r1").assertHeightIsAtLeast(48.dp)
  }

  @Test fun aRowOpensWhatItNamesAfterClosingThePageAndOnlyForThisTaf() {
    draw()
    compose.onNodeWithTag(HANDLING_LINE).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(HANDLING_ROW + "r1").performClick()
    compose.waitForIdle()
    assertEquals(listOf("open", "close", "run r1"), taps)
    compose.onNodeWithTag(HANDLING_PAGE).assertDoesNotExist()
    // A row naming another taf opens nothing.
    taps.clear()
    compose.onNodeWithTag(HANDLING_LINE).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(HANDLING_ROW + "c9").performClick()
    compose.waitForIdle()
    assertEquals(listOf("open"), taps)
  }

  @Test fun backClosesThePageAlone() {
    draw()
    compose.onNodeWithTag(HANDLING_LINE).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(HANDLING_BACK).assertHeightIsAtLeast(48.dp).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(HANDLING_PAGE).assertDoesNotExist()
    compose.onNodeWithTag(HANDLING_LINE).assertIsDisplayed()
    assertEquals(listOf("open", "close"), taps)
  }

  @Test fun nothingOpenIsNoLine() {
    draw(count = null)
    compose.onNodeWithTag(HANDLING_LINE).assertDoesNotExist()
  }
}
