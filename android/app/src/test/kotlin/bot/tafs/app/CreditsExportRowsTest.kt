package bot.tafs.app

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.CreditsFileResult
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Res
import bot.tafs.app.views.AccountActions
import bot.tafs.app.views.USAGE_EXPORT_ERROR
import bot.tafs.app.views.UsageSheet
import bot.tafs.app.views.usageExportTag
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Plan & usage's export rows (tafs#2793): drawn only as tafs cloud offers them, in its words; a tap asks for that period's file
 * and hands it to the share sheet, and a refusal is said under the rows.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w411dp-h2000dp")
class CreditsExportRowsTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private fun credits(export: String?) = KiffClient.json.decodeFromString(
    bot.tafs.app.kiff.Credits.serializer(),
    """{"period":{"start":"2026-11-01T00:00:00Z","end":"2026-12-01T00:00:00Z","current":true},"credits":1240,"runs":61,
       "words":"This period: 1,240 credits used","tafs":[]""" + (export?.let { ""","export":$it""" } ?: "") + "}",
  )

  private val offered = """{"label":"Export","periods":[{"period":"current","label":"This period"},{"period":"previous","label":"Last period"}]}"""

  private fun show(export: String?, answer: (String) -> CreditsFileResult, asked: MutableList<String>, shared: MutableList<String>) {
    val state = AppState(mode = Mode.kiff, credits = credits(export))
    val actions = AccountActions(
      halt = {}, refreshHalt = {}, resumeHalt = { false }, refreshUsage = {},
      exportCredits = { asked += it; answer(it) },
      shareCreditsFile = { _, file -> shared += file.name },
    )
    compose.setContent { TafsTheme { UsageSheet(state, actions) {} } }
    compose.waitForIdle()
  }

  @Test fun aRowPerPeriodSharesThatPeriodsFile() {
    val asked = mutableListOf<String>()
    val shared = mutableListOf<String>()
    show(offered, { CreditsFileResult.File("tafs-credits-2026-10-01.csv", "date\r\n".toByteArray()) }, asked, shared)
    compose.onNodeWithText("Export").assertExists()
    compose.onNodeWithTag(usageExportTag("current")).assertExists()
    compose.onNodeWithTag(usageExportTag("previous")).performScrollTo().performClick()
    compose.waitForIdle()
    assertEquals(listOf("previous"), asked)
    assertEquals(listOf("tafs-credits-2026-10-01.csv"), shared)
  }

  @Test fun aRefusalIsSaidUnderTheRowsAndNothingIsShared() {
    val asked = mutableListOf<String>()
    val shared = mutableListOf<String>()
    show(offered, { CreditsFileResult.Refused("Your credits couldn't be read just now.") }, asked, shared)
    compose.onNodeWithTag(usageExportTag("current")).performScrollTo().performClick()
    compose.waitForIdle()
    compose.onNodeWithTag(USAGE_EXPORT_ERROR).assertExists()
    compose.onNodeWithText("Your credits couldn't be read just now.").assertExists()
    assertEquals(emptyList<String>(), shared)
  }

  /** No export from tafs cloud (anyone who doesn't manage billing): no rows, nothing to tap. */
  @Test fun noExportNoRows() {
    show(null, { error("asked") }, mutableListOf(), mutableListOf())
    compose.onNodeWithTag(usageExportTag("current")).assertDoesNotExist()
    compose.onNodeWithTag(usageExportTag("previous")).assertDoesNotExist()
  }
}
