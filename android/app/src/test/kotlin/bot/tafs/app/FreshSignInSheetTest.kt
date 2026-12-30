package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.FreshMove
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.FreshSignInSheet
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A fresh sign-in's sheet, before its fingerprint: each connection it brings back by its taf's name, in planque's order, one with no
 * taf in words of its own, that the account can't be compared, and Sign in again or Not now.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h900dp-port")
class FreshSignInSheetTest {
  @get:Rule val compose = createComposeRule()

  private val answers = mutableListOf<Boolean>()

  private fun draw() {
    Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))
    compose.setContent {
      TafsTheme { FreshSignInSheet(listOf(FreshMove("g1", "Mail"), FreshMove("g2", "Win-back"), FreshMove("g3", ""))) { answers += it } }
    }
    compose.waitForIdle()
  }

  @Test fun itNamesEachConnectionItBringsBackAndThatTheAccountCantBeCompared() {
    draw()
    compose.onNodeWithText(Words.Connect.freshBringsBack).assertIsDisplayed()
    compose.onNodeWithText("Mail", substring = true).assertIsDisplayed()
    compose.onNodeWithText("Win-back", substring = true).assertIsDisplayed()
    compose.onNodeWithText(Words.Connect.freshNoTaf, substring = true).assertIsDisplayed()
    compose.onNodeWithText(Words.Connect.freshNotCompared).assertIsDisplayed()
  }

  @Test fun signInAgainSaysYesAndNotNowSaysNo() {
    draw()
    compose.onNodeWithText(Words.Common.notNow).performClick()
    compose.waitForIdle()
    assertEquals(listOf(false), answers)
  }

  @Test fun signInAgainIsTheYes() {
    draw()
    // The title and the button say the same words: the button is the clickable one.
    compose.onAllNodesWithTextClickable(Words.Connect.signInAgain).performClick()
    compose.waitForIdle()
    assertEquals(listOf(true), answers)
  }

  private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithTextClickable(text: String) =
    onNode(androidx.compose.ui.test.hasText(text) and androidx.compose.ui.test.hasClickAction())
}
