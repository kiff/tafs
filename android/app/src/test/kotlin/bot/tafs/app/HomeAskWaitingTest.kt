package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.HOME_ASK_WAITING
import bot.tafs.app.views.HomeView
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** While a computer's ask waits for this phone, Home says which computer, first, and a tap opens Needs you, where it stands first. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "w400dp-h3000dp")
class HomeAskWaitingTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private val home = AppState(mode = Mode.kiff, ready = true, listLoaded = true)

  @Test fun homeNamesTheComputerThatWaitsAndOpensNeedsYou() {
    var opened = 0
    compose.setContent { TafsTheme { HomeView(home, onNeedsYou = { opened++ }, onPlayNext = {}, onOpenTaf = {}, onHaltAll = {}, askWaiting = "Work Mac") } }
    compose.onNodeWithText(Words.Approval.askWaitingHome("Work Mac")).assertIsDisplayed().performClick()
    assertEquals(1, opened)
  }

  @Test fun noLineWhenNothingWaits() {
    compose.setContent { TafsTheme { HomeView(home, onNeedsYou = {}, onPlayNext = {}, onOpenTaf = {}, onHaltAll = {}) } }
    compose.onNodeWithTag(HOME_ASK_WAITING).assertDoesNotExist()
  }
}
