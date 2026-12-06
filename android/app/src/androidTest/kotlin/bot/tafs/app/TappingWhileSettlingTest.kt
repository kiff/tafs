package bot.tafs.app

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.requestFocus
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.unit.dp
import bot.tafs.app.design.tapping
import bot.tafs.app.design.tappingWhileSettling
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

/**
 * A row that asks first takes the tap that lands while the list still settles after a fling (Account's Sign out and Delete
 * account…); any other row keeps the platform's way, where that tap only stops the scroll.
 */
class TappingWhileSettlingTest {
  @get:Rule val rule = createComposeRule()

  private var asksFirst = 0
  private var plain = 0
  private var inputMode: androidx.compose.ui.input.InputModeManager? = null

  private fun list() = rule.setContent {
    inputMode = androidx.compose.ui.platform.LocalInputModeManager.current
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).testTag("list")) {
      repeat(30) { Text("row $it", Modifier.fillMaxWidth().height(56.dp)) }
      Text("Plain", Modifier.fillMaxWidth().height(56.dp).tapping { plain += 1 }.testTag("plain"))
      Text("Sign out", Modifier.fillMaxWidth().height(56.dp).tappingWhileSettling { asksFirst += 1 }.testTag("asks"))
      repeat(60) { Text("after $it", Modifier.fillMaxWidth().height(56.dp)) }
    }
  }

  /** Flings, then taps [tag] before the fling has ended. */
  private fun flingThenTap(tag: String) {
    rowsMidScreen()
    rule.mainClock.autoAdvance = false
    rule.onNodeWithTag("list").performTouchInput { swipeUp(startY = bottom - 10f, endY = bottom - 410f, durationMillis = 40) }
    rule.mainClock.advanceTimeBy(48)
    rule.onNodeWithTag(tag, useUnmergedTree = true).performTouchInput { click(center) }
    rule.mainClock.autoAdvance = true
    rule.waitForIdle()
  }

  /** The two rows on screen, about mid-way, with the list at rest. */
  private fun rowsMidScreen() {
    rule.onNodeWithTag("asks", useUnmergedTree = true).performScrollTo()
    rule.onNodeWithTag("list").performTouchInput { swipeUp(startY = centerY + 300f, endY = centerY - 300f, durationMillis = 1500) }
    rule.waitForIdle()
  }

  @Test fun aRowThatAsksFirstTakesTheTapThatStopsAFling() {
    list()
    flingThenTap("asks")
    assertEquals(1, asksFirst)
  }

  @Test fun anyOtherRowLeavesThatTapToStopTheScroll() {
    list()
    flingThenTap("plain")
    assertEquals(0, plain)
  }

  @Test fun atRestEitherRowTakesOneTapOnce() {
    list()
    rowsMidScreen()
    rule.onNodeWithTag("asks", useUnmergedTree = true).performTouchInput { click(center) }
    rule.onNodeWithTag("plain", useUnmergedTree = true).performTouchInput { click(center) }
    rule.waitForIdle()
    assertEquals(1, asksFirst)
    assertEquals(1, plain)
  }

  /** A keyboard or a D-pad reaches the row and presses it, as any other button. */
  @Test fun aKeyboardFocusesTheRowAndPressesIt() {
    list()
    // As a hardware keyboard or a D-pad puts the screen: out of touch mode, where a clickable takes focus.
    rule.runOnIdle { inputMode!!.requestInputMode(androidx.compose.ui.input.InputMode.Keyboard) }
    rule.onNodeWithTag("asks", useUnmergedTree = true).performScrollTo().requestFocus()
    rule.onNodeWithTag("asks", useUnmergedTree = true).assertIsFocused().performKeyInput { pressKey(Key.Enter) }
    rule.waitForIdle()
    assertEquals(1, asksFirst)
  }
}
