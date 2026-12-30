package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.ShownComponent
import bot.tafs.app.model.KnobWords
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.CoachActions
import bot.tafs.app.views.CoachCard
import bot.tafs.app.views.TAF_MISSING
import java.time.Instant
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A card that names a taf the phone's list still didn't hold once looked for: it says why, with Try again, never "Reading…"
 * for ever (one answer for two states). The dial card and an app's event card alike.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class TafMissingCardTest {
  @get:Rule val compose = createComposeRule()

  private val looked = mutableListOf<String>()

  private fun draw(card: String, missing: Map<String, String>) {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val c = KiffClient.json.decodeFromString<SetupComponent>(card)
    compose.setContent {
      TafsTheme {
        CoachCard(
          ShownComponent(Instant.parse("2026-12-29T20:00:00Z"), "s1", "r1", c),
          AppState(mode = Mode.kiff, ready = true, tafs = emptyList()),
          CoachActions(
            answer = { _, _, _ -> }, approve = { _, _, _ -> }, cancelSignIn = {},
            readTafsFor = { looked += "look $it" },
            tafsMissing = MutableStateFlow(missing),
            readTafsAgain = { looked += "again $it" },
          ),
        )
      }
    }
    compose.waitForIdle()
  }

  private val dial = """{"type":"knob","id":"k1","taf_id":"taf_9","version":9}"""
  private val event = """{"type":"app_event","id":"e1","taf_id":"taf_9","version":9,"trigger":"t1"}"""

  @Test fun aDialCardWhoseTafIsGoneSaysSoWithTryAgain() {
    draw(dial, mapOf("taf_9" to Words.Taf.gone))
    compose.onNodeWithTag(TAF_MISSING).assertIsDisplayed()
    compose.onNodeWithText(Words.Taf.gone).assertIsDisplayed()
    compose.onAllNodesWithText(KnobWords.READING_DRAFT).assertCountEquals(0)
    looked.clear()
    compose.onNodeWithText(Words.Common.tryAgain).performClick()
    compose.waitForIdle()
    assertEquals(listOf("again taf_9"), looked)
  }

  @Test fun aDialCardWhoseListCouldntBeReadSaysWhy() {
    val line = Words.Knob.dialCouldNotRead(why = "Can't reach KIFF")
    draw(dial, mapOf("taf_9" to line))
    compose.onNodeWithText(line).assertIsDisplayed()
    compose.onAllNodesWithText(KnobWords.READING_DRAFT).assertCountEquals(0)
  }

  /** Still looked for: "Reading…" stands, and the list is read for it, nothing said yet. */
  @Test fun aDialCardStillLookedForReadsAndSaysNothingYet() {
    draw(dial, emptyMap())
    assertEquals(listOf("look taf_9"), looked)
    compose.onNodeWithTag(TAF_MISSING).assertDoesNotExist()
    compose.onNodeWithText(KnobWords.READING_DRAFT).assertIsDisplayed()
  }

  @Test fun anEventCardWhoseTafIsGoneSaysSoWithTryAgain() {
    draw(event, mapOf("taf_9" to Words.Taf.gone))
    compose.onNodeWithTag(TAF_MISSING).assertIsDisplayed()
    compose.onAllNodesWithText(Words.Common.loading).assertCountEquals(0)
    looked.clear()
    compose.onNodeWithText(Words.Common.tryAgain).performClick()
    compose.waitForIdle()
    assertEquals(listOf("again taf_9"), looked)
  }

  /** A taf another card names, gone, says nothing on this card. */
  @Test fun anotherTafsLineIsntThisCardsOwn() {
    draw(dial, mapOf("taf_2" to Words.Taf.gone))
    compose.onNodeWithTag(TAF_MISSING).assertDoesNotExist()
  }
}
