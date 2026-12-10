package bot.tafs.app

import android.graphics.Bitmap
import bot.tafs.app.views.SHOT_MAX_HEIGHT
import bot.tafs.app.views.SHOT_MAX_WIDTH
import bot.tafs.app.views.shotBitmap
import java.io.ByteArrayOutputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A step picture is decoded only once its header says it fits (docs/android-app.md, the step picture): a small JPEG or WebP can
 * claim a huge size, so anything wider than 4096 or taller than 8000, as Linux's reader bounds it, draws nothing.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class ChromeShotBoundsTest {
  private fun picture(width: Int, height: Int, format: Bitmap.CompressFormat = Bitmap.CompressFormat.JPEG): ByteArray {
    val out = ByteArrayOutputStream()
    Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).compress(format, 60, out)
    return out.toByteArray()
  }

  @Test fun aPictureWithinTheBoundsIsDrawn() {
    val shown = shotBitmap(picture(1280, 2))
    assertNotNull(shown)
    assertEquals(1280, shown!!.width)
    assertNotNull("the tallest page fits", shotBitmap(picture(4, SHOT_MAX_HEIGHT)))
    assertNotNull("a WebP the same way", shotBitmap(picture(1280, 2, Bitmap.CompressFormat.WEBP_LOSSY)))
  }

  @Test fun aPictureClaimingMoreThanAPageDrawsNothing() {
    assertNull("one pixel too wide", shotBitmap(picture(SHOT_MAX_WIDTH + 1, 1)))
    assertNull("one pixel too tall", shotBitmap(picture(1, SHOT_MAX_HEIGHT + 1)))
    assertNull("not a picture at all", shotBitmap(ByteArray(64) { 7 }))
  }
}
