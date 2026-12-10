package bot.tafs.app

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasAnyDescendant
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.HomeSettingUp
import bot.tafs.app.kiff.KiffMapping
import bot.tafs.app.model.Res
import bot.tafs.app.views.HomeView
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * A taf being set up that this person can't finish or discard (docs/tafs.md): tafs cloud's note under its name, as sent and
 * never cut to one line, and a row with no way in takes no tap (no click role), where it used to take one that did nothing.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "w400dp-h3000dp")
class HomeSettingUpRowTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private val note = "Someone else is setting this up. Only they can finish or discard it."

  private fun home(vararg rows: HomeSettingUp) = AppState(mode = Mode.kiff, ready = true, listLoaded = true,
    kiffAccount = bot.tafs.app.kiff.Account("t_01", "acme", capabilities = listOf("members.manage")),
    settingUp = KiffMapping.settingUp(rows.toList(), "You"))

  @Test fun aRowWithNoWayInShowsTafsCloudsNoteAndTakesNoTap() {
    compose.setContent {
      TafsTheme {
        HomeView(home(HomeSettingUp(name = "Day summary", kiffAgent = "balance-x", color = 1, note = note)),
          onNeedsYou = {}, onPlayNext = {}, onOpenTaf = {}, onHaltAll = {}, onFinishSetup = {})
      }
    }
    compose.onNodeWithText(note).assertExists()
    compose.onAllNodes(hasClickAction() and hasAnyDescendant(hasText("Day summary")), useUnmergedTree = true).assertCountEquals(0)
  }

  /** The same matcher finds a row that does open, so a count of 0 above means no tap, not a matcher that finds nothing. */
  @Test fun aRowThatOpensIsFoundByTheSameMatcher() {
    val taf = KiffMapping.settingUp(listOf(HomeSettingUp(name = "Opens", kiffAgent = "opens-x", color = 1)), "You").single()
    compose.setContent { TafsTheme { bot.tafs.app.views.TafRow(taf, showState = false) {} } }
    compose.onAllNodes(hasClickAction() and hasAnyDescendant(hasText("Opens")), useUnmergedTree = true).assertCountEquals(1)
  }

  @Test fun aFinishThatCantOpenHereTakesNoTapEither() {
    // Finish sent, but this Home has nothing to open it with: no row that looks pressable and does nothing.
    val finish = bot.tafs.app.kiff.HomeFinish(taf = "setup_1", session = "s7", words = "Finish setting up")
    compose.setContent {
      TafsTheme {
        HomeView(home(HomeSettingUp(name = "Invoicing", kiffAgent = "invoicing-x", color = 2, finish = finish)),
          onNeedsYou = {}, onPlayNext = {}, onOpenTaf = {}, onHaltAll = {}, onFinishSetup = null)
      }
    }
    compose.onAllNodes(hasClickAction() and hasAnyDescendant(hasText("Invoicing")), useUnmergedTree = true).assertCountEquals(0)
  }
}
