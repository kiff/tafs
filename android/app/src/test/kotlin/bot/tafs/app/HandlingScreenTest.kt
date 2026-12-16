package bot.tafs.app

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import kotlinx.coroutines.launch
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
import bot.tafs.app.views.HANDLING_PILL
import bot.tafs.app.views.HANDLING_TITLE
import bot.tafs.app.views.HANDLING_ROW
import bot.tafs.app.views.HANDLING_RETRY
import bot.tafs.app.views.HandlingPageSheet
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
 * The running list as the chat draws it: tafs cloud's line, its full page with the served groups, rows a finger can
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
      {"item":"c1","kind":"case","state":"waiting_on_you","line":"Needs you","door":"Email","handle":"Case 12","open":{"screen":"case","taf":"cloud_1","case":"c1"}},
      {"item":"r5","kind":"run","state":"waiting_on_you","line":"Waiting for your approval","open":{"screen":"needs_you","taf":"cloud_1","run":"r5","hold":"h_5"}}]},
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
          openNeedsYou = { _, h -> taps += "needs you $h" },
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

  // A page that couldn't be read says why with Try again: the head read again when none was, else the next page.
  @Test fun aFailedReadOnThePageHasTryAgain() {
    var state by androidx.compose.runtime.mutableStateOf(mapOf("t1" to AppModel.HandlingPages(error = "No connection")))
    compose.setContent {
      TafsTheme {
        CompositionLocalProvider(LocalHandling provides HandlingDraw(
          counts = mapOf("t1" to HandlingPage.Count(3, 1, "Handling 3 · 1 needs you")),
          pages = state,
          cloudId = { if (it == "t1") "cloud_1" else null },
          open = { taps += "open" },
          more = { taps += "more" },
        )) { HandlingPageSheet("t1") {} }
      }
    }
    compose.onNodeWithText("No connection").assertIsDisplayed()
    compose.onNodeWithTag(HANDLING_RETRY).assertHeightIsAtLeast(48.dp).performClick()
    compose.waitForIdle()
    assertEquals(listOf("open"), taps)
    taps.clear()
    state = mapOf("t1" to AppModel.HandlingPages(pages = listOf(page), error = "No connection"))
    compose.waitForIdle()
    compose.onNodeWithTag(HANDLING_RETRY).performScrollTo().performClick()
    compose.waitForIdle()
    assertEquals(listOf("more"), taps)
  }

  // Opening a case reads it from tafs cloud, and the page is gone (and the chat gives way to Activity) before that read answers:
  // the read isn't the page's, so it still lands.
  @Test fun aCaseStillOpensWhenItsReadAnswersAfterThePageHasClosed() {
    val answer = kotlinx.coroutines.CompletableDeferred<Unit>()
    val opened = mutableListOf<String>()
    val outside = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.Unconfined)
    var open by androidx.compose.runtime.mutableStateOf<Map<String, AppModel.HandlingPages>>(emptyMap())
    compose.setContent {
      TafsTheme {
        CompositionLocalProvider(LocalHandling provides HandlingDraw(
          counts = mapOf("t1" to HandlingPage.Count(3, 1, "Handling 3 · 1 needs you")),
          pages = open,
          cloudId = { if (it == "t1") "cloud_1" else null },
          open = { open = mapOf("t1" to AppModel.HandlingPages(listOf(page))) },
          close = { open = emptyMap() },
          openCase = { _, c -> outside.launch { answer.await(); opened += c } },
        )) { HandlingBlock("t1") }
      }
    }
    compose.onNodeWithTag(HANDLING_LINE).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(HANDLING_ROW + "c1").performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(HANDLING_PAGE).assertDoesNotExist()
    answer.complete(Unit)
    assertEquals(listOf("c1"), opened)
  }

  @Test fun aRunWaitingOnThePersonOpensNeedsYouAfterClosingThePage() {
    draw()
    compose.onNodeWithTag(HANDLING_LINE).performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(HANDLING_ROW + "r5").performClick()
    compose.waitForIdle()
    assertEquals(listOf("open", "close", "needs you h_5"), taps)
    compose.onNodeWithTag(HANDLING_PAGE).assertDoesNotExist()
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

  // The support frames' row (frame 2): the served handle is its title, the door a grey line under it, the state a pill at the
  // end. A row with no handle is titled by its door or run words, with no second line.
  @Test fun aRowIsItsHandleThenItsDoorThenItsStateAsAPill() {
    draw()
    compose.onNodeWithTag(HANDLING_LINE).performClick()
    compose.waitForIdle()
    val titles = compose.onAllNodesWithTag(HANDLING_TITLE, useUnmergedTree = true).fetchSemanticsNodes().map { n ->
      n.config[androidx.compose.ui.semantics.SemanticsProperties.Text].joinToString("") { it.text }
    }
    assertEquals(listOf("Case 12", "A scheduled run", "A scheduled run", "From Email"), titles)
    // The door under the handle, once.
    compose.onAllNodesWithText("From Email").assertCountEquals(2)
    // Each row's state, as a pill, in tafs cloud's words.
    val pills = compose.onAllNodesWithTag(HANDLING_PILL, useUnmergedTree = true).fetchSemanticsNodes().map { n ->
      n.config[androidx.compose.ui.semantics.SemanticsProperties.Text].joinToString("") { it.text }
    }
    assertEquals(listOf("Needs you", "Waiting for your approval", "Working on it", "Working on it"), pills)
  }

  // A handle is read only as text: a number, or nothing, leaves the row's own words as its title.
  @Test fun aRowsHandleIsReadOnlyAsText() {
    val p = HandlingPage.read(KiffClient.json.parseToJsonElement("""{"groups":[{"group":"today","title":"Today","items":[
      {"item":"a","kind":"case","state":"working","line":"Working on it","door":"Email","handle":12},
      {"item":"b","kind":"case","state":"working","line":"Working on it","door":"Email","handle":"  "},
      {"item":"c","kind":"case","state":"working","line":"Working on it","door":"Email","handle":"Case 3"}]}]}"""))!!
    assertEquals(listOf(null, null, "Case 3"), p.groups.single().items.map { it.handle })
  }

  @Test fun nothingOpenIsNoLine() {
    draw(count = null)
    compose.onNodeWithTag(HANDLING_LINE).assertDoesNotExist()
  }
}
