package bot.tafs.app

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.model.ApprovalWords
import bot.tafs.app.model.Res
import bot.tafs.app.model.Words
import bot.tafs.app.views.AccountApprovalLine
import bot.tafs.app.views.ApprovalKeyLine
import bot.tafs.app.views.LocalApproveAgain
import bot.tafs.app.views.LocalNoApprovalKeyHere
import bot.tafs.app.views.LocalRecheckApprovals
import bot.tafs.app.views.LocalSignInAgain
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Home's line where this phone can't approve. With no fingerprint on the phone it offers the way to add one and Check again,
 * never Sign in again: a new sign-in on a phone with no fingerprint makes no approval key either. Check again registers the key
 * a new fingerprint gives ([ApprovalKeyLaterTest]).
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class, qualifiers = "en-w400dp-h1600dp-port")
class NoFingerprintLineTest {
  @get:Rule val compose = createComposeRule()

  @Before fun words() = Res.install(bot.tafs.app.design.AndroidWords(ApplicationProvider.getApplicationContext()))

  private val taps = mutableListOf<String>()

  private fun show(noKey: Boolean) = compose.setContent {
    TafsTheme {
      CompositionLocalProvider(
        LocalApproveAgain provides null,
        LocalNoApprovalKeyHere provides noKey,
        LocalSignInAgain provides { taps += "sign in again" },
        LocalRecheckApprovals provides { taps += "check again" },
      ) { ApprovalKeyLine() }
    }
  }

  @Test fun noFingerprintOffersTheWayToAddOneAndCheckAgain() {
    show(noKey = true)
    compose.onNodeWithText(Words.Approval.noFingerprint).assertIsDisplayed()
    compose.onNodeWithText(ApprovalWords.OPEN_SETTINGS).assertIsDisplayed()
    compose.onNodeWithText(Words.Connect.signInAgain).assertDoesNotExist()
    compose.onNodeWithText(ApprovalWords.CHECK_AGAIN).performClick()
    assertEquals(listOf("check again"), taps)
  }

  /** Account's line, in Settings: the same two cases. */
  private fun showAccount(noKey: Boolean) = compose.setContent {
    TafsTheme {
      CompositionLocalProvider(LocalRecheckApprovals provides { taps += "check again" }) {
        androidx.compose.foundation.layout.Column { AccountApprovalLine(noKey) { taps += "sign in again" } }
      }
    }
  }

  @Test fun settingsWithNoFingerprintOffersTheWayToAddOneAndCheckAgain() {
    showAccount(noKey = true)
    compose.onNodeWithText(Words.Approval.noFingerprint).assertIsDisplayed()
    compose.onNodeWithText(ApprovalWords.OPEN_SETTINGS).assertIsDisplayed()
    compose.onNodeWithText(Words.Connect.signInAgain).assertDoesNotExist()
    compose.onNodeWithText(ApprovalWords.CHECK_AGAIN).performClick()
    assertEquals(listOf("check again"), taps)
  }

  @Test fun settingsWithAKeyKiffLostStillOffersSignInAgain() {
    showAccount(noKey = false)
    compose.onNodeWithText(Words.Settings.signInAgainWhy).assertIsDisplayed()
    compose.onNodeWithText(ApprovalWords.CHECK_AGAIN).assertDoesNotExist()
    compose.onNodeWithText(Words.Connect.signInAgain).performClick()
    assertEquals(listOf("sign in again"), taps)
  }

  @Test fun aKeyKiffLostStillOffersSignInAgain() {
    show(noKey = false)
    compose.onNodeWithText(ApprovalWords.CHECK_AGAIN).assertDoesNotExist()
    compose.onNodeWithText(Words.Connect.signInAgain).performClick()
    assertEquals(listOf("sign in again"), taps)
  }
}
