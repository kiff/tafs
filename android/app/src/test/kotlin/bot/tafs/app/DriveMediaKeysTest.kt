package bot.tafs.app

import android.view.KeyEvent
import bot.tafs.app.drive.DriveInput
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * The media keys a drive lets through: the app's own list, since `KeyEvent.isMediaSessionKey` is public only from API 31 and
 * the app runs from API 30. On a platform that has the call, every key code it counts as a media key is in the list, and no
 * other.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class DriveMediaKeysTest {
  @Test
  fun `the media keys are the platform's own, key for key`() {
    val platform = (0..KeyEvent.getMaxKeyCode()).filter { KeyEvent.isMediaSessionKey(it) }.toSet()
    assertEquals(platform, DriveInput.MEDIA_KEYS)
  }
}
