package bot.tafs.app

import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import bot.tafs.app.drive.DriveSheet
import bot.tafs.app.drive.SheetFocus
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.Duration

/**
 * A sheet that closes gives the keyboard's focus back to the screen under it (28 Dec): on Android 14, Material's bottom sheet left
 * the input system with no focused window once it closed, so Back after it waited 5 s and Android said the app isn't responding.
 * Once a sheet has left, the activity's window is said anew, and a window that is unfocusable on purpose stays so.
 */
@OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class SheetFocusTest {
  @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

  @After fun noHook() { SheetFocus.onGiveBack = null }

  @Test fun aSheetThatClosesGivesTheFocusBack() {
    val said = mutableListOf<android.view.Window>()
    SheetFocus.onGiveBack = { said += it }
    var open by mutableStateOf(true)
    compose.setContent { if (open) DriveSheet(onDismissRequest = { open = false }, containerColor = Color.White) { Text("Account") } }
    compose.waitForIdle()
    assertTrue("nothing is said while the sheet is open", said.isEmpty())

    compose.runOnIdle { open = false }
    compose.waitForIdle()
    shadowOf(android.os.Looper.getMainLooper()).idleFor(Duration.ofMillis(SheetFocus.AFTER_MS + 100))

    assertEquals("the activity's own window, once", listOf(compose.activity.window), said)
    val flags = compose.activity.window.attributes.flags
    assertEquals("and it's focusable after", 0, flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
  }

  @Test fun aWindowUnfocusableOnPurposeStaysSo() {
    val said = mutableListOf<android.view.Window>()
    SheetFocus.onGiveBack = { said += it }
    compose.runOnUiThread { compose.activity.window.addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE) }
    var open by mutableStateOf(true)
    compose.setContent { if (open) DriveSheet(onDismissRequest = { open = false }, containerColor = Color.White) { Text("Account") } }
    compose.waitForIdle()
    compose.runOnIdle { open = false }
    compose.waitForIdle()
    shadowOf(android.os.Looper.getMainLooper()).idleFor(Duration.ofMillis(SheetFocus.AFTER_MS + 100))

    assertTrue("nothing is said of it", said.isEmpty())
    val flags = compose.activity.window.attributes.flags
    assertTrue("and it stays unfocusable", flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE != 0)
  }
}
