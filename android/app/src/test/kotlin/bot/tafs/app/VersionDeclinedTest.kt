package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.Version
import bot.tafs.app.kiff.VersionState
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.VERSION_DECLINED
import bot.tafs.app.views.VersionActions
import bot.tafs.app.views.VersionsSheet
import java.time.Instant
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
 * A version its person said no to (tafs cloud's `declined`): listed with tafs cloud's words, and never offered to try or install.
 * Before, every version that wasn't live kept Try it and Install this version, and a person learnt of the no only by pressing.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class VersionDeclinedTest {
  @get:Rule val compose = createComposeRule()

  private val actions = VersionActions(
    load = {}, prepare = { _, _, _, _ -> null }, card = { _, _ -> null }, use = { _, _, _ -> false }, cancel = {},
    loadTrial = {}, trialCard = { _, _ -> null }, startTrying = { _, _, _ -> null }, installTrial = { _, _ -> false }, goBack = { false },
  )

  private val said = "You said no to this one."

  private fun show(versions: List<Version>) {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    val state = AppState(mode = Mode.kiff, versions = mapOf("taf_1" to versions))
    compose.setContent { TafsTheme { VersionsSheet("taf_1", state, actions, onOpenTrial = {}, onClose = {}) } }
    compose.waitForIdle()
  }

  @Test fun aDeclinedVersionSaysSoAndOffersNothingToTryOrInstall() {
    show(listOf(
      Version(n = 1, created = Instant.parse("2026-12-20T09:00:00Z"), live = true),
      Version(n = 2, created = Instant.parse("2026-12-21T09:00:00Z"), declined = true, declinedWords = said),
    ))
    compose.onNodeWithTag(VERSION_DECLINED + 2).assertExists()
    compose.onNodeWithText(said).assertExists()
    compose.onAllNodesWithText(Words.Version.tryIt).assertCountEquals(0)
    compose.onAllNodesWithText(Words.Version.installThis).assertCountEquals(0)
  }

  /** The one beside it that nobody declined keeps both, so the no is the version's alone. */
  @Test fun aVersionNobodyDeclinedKeepsTryItAndInstall() {
    show(listOf(
      Version(n = 1, created = Instant.parse("2026-12-20T09:00:00Z"), live = true),
      Version(n = 2, created = Instant.parse("2026-12-21T09:00:00Z"), declined = true, declinedWords = said),
      Version(n = 3, created = Instant.parse("2026-12-22T09:00:00Z")),
    ))
    compose.onAllNodesWithText(Words.Version.tryIt).assertCountEquals(1)
    compose.onAllNodesWithText(Words.Version.installThis).assertCountEquals(1)
    compose.onNodeWithTag(VERSION_DECLINED + 3).assertDoesNotExist()
  }

  /** From a tafs cloud that sends the mark and no words, the no is still said, in the app's own word. */
  @Test fun withNoWordsTheNoIsStillSaid() {
    show(listOf(
      Version(n = 1, created = Instant.parse("2026-12-20T09:00:00Z"), live = true),
      Version(n = 2, created = Instant.parse("2026-12-21T09:00:00Z"), declined = true),
    ))
    compose.onNodeWithText(Words.Coach.Answer.declinedShort).assertExists()
    compose.onAllNodesWithText(Words.Version.installThis).assertCountEquals(0)
  }

  /** tafs cloud's answer, as `GET /v1/tafs/{id}/versions` sends it: the mark and its words are read; one without either isn't declined. */
  @Test fun theListAnswerIsRead() {
    val read = KiffClient.json.decodeFromString<VersionState>(
      """{"versions":[{"n":1,"created":"2026-12-20T09:00:00Z","live":true},
        {"n":2,"created":"2026-12-21T09:00:00Z","declined":true,"declined_words":"$said"}]}""",
    )
    assertFalse(read.versions[0].declined)
    assertNull(read.versions[0].declinedWords)
    assertTrue(read.versions[1].declined)
    assertEquals(said, read.versions[1].declinedWords)
  }
}
