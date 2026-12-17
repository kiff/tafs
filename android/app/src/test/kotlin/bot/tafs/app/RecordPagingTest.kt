package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.ActivitySection
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SectionRead
import bot.tafs.app.model.Card
import bot.tafs.app.model.Res
import bot.tafs.app.model.Taf
import bot.tafs.app.views.RECORD_MORE
import bot.tafs.app.views.RECORD_SECTION
import bot.tafs.app.views.RecordSections
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Activity's record pages by tafs cloud's cursors, a section's next 20 as its end comes into view. A cursor that doesn't move
 * (sent back as given, or come round again) ends that section's paging with no loader: it never shows Loading forever and never
 * reads without end. A page with no rows draws nothing, its loader included, and a section tafs cloud doesn't serve leaves the
 * case list as it's drawn today, even when the other is served.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h2000dp-port")
class RecordPagingTest {
  @get:Rule val compose = createComposeRule()
  private val taf = Taf(id = "support-1", name = "Support", job = "Support", tools = emptyList(), colorIndex = 1, card = Card(emptyList(), "You"), cloudId = "taf_1")

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private fun page(kind: String, ids: List<String>, next: String?) = SectionRead(
    KiffClient.json.decodeFromString(
      ActivitySection.serializer(),
      """{"kind":"$kind","title":"T $kind","entries":[${ids.joinToString(",") { """{"id":"$it","kind":"case","title":"Row $it","time":"09:10","day_title":"Today","at":"2026-12-15T09:10:00Z"}""" }}]${next?.let { ""","next":"$it"""" } ?: ""}}""",
    ),
  )

  private val asked = mutableListOf<Pair<String, String?>>()

  private fun show(load: (String, String?) -> SectionRead) {
    compose.setContent {
      TafsTheme { RecordSections(taf, { _, kind, cursor -> asked += kind to cursor; load(kind, cursor) }, open = {}, openChat = {}) {} }
    }
    compose.waitForIdle()
  }

  private fun casesAsked() = asked.filter { it.first == "cases" }.map { it.second }

  @Test fun aCursorSentBackAsGivenEndsThePagingWithNoLoader() {
    show { kind, cursor ->
      when {
        kind != "cases" -> page(kind, listOf("k1"), null)
        cursor == null -> page(kind, listOf("c1"), "A")
        else -> page(kind, listOf("c2"), "A") // the same cursor again
      }
    }
    assertEquals(listOf(null, "A"), casesAsked())
    compose.onAllNodesWithTag(RECORD_MORE + "cases").assertCountEquals(0)
    compose.onNodeWithText("Row c2").assertExists()
  }

  @Test fun cursorsThatComeRoundAgainEndThePaging() {
    show { kind, cursor ->
      when {
        kind != "cases" -> page(kind, listOf("k1"), null)
        cursor == null -> page(kind, listOf("c1"), "A")
        cursor == "A" -> page(kind, listOf("c2"), "B")
        else -> page(kind, listOf("c3"), "A") // B leads back to A
      }
    }
    assertEquals(listOf(null, "A", "B"), casesAsked())
    compose.onAllNodesWithTag(RECORD_MORE + "cases").assertCountEquals(0)
  }

  @Test fun aPageWithNoRowsDrawsNothingAndReadsNoMore() {
    show { kind, cursor -> if (kind == "cases") page(kind, emptyList(), "A") else page(kind, listOf("k1"), null) }
    compose.onAllNodesWithTag(RECORD_SECTION + "cases").assertCountEquals(0)
    compose.onAllNodesWithTag(RECORD_MORE + "cases").assertCountEquals(0)
    assertEquals(listOf<String?>(null), casesAsked())
    compose.onNodeWithTag(RECORD_SECTION + "unknown").assertExists()
  }

  @Test fun oneSectionUnservedLeavesTheCaseListEvenWithTheOtherServed() {
    var fellBack = false
    compose.setContent {
      TafsTheme {
        RecordSections(taf, { _, kind, _ -> if (kind == "cases") page(kind, listOf("c1"), null) else SectionRead() }, open = {}, openChat = {}) {
          fellBack = true
        }
      }
    }
    compose.waitForIdle()
    assertTrue(fellBack)
    compose.onAllNodesWithTag(RECORD_SECTION + "cases").assertCountEquals(0)
  }
}
