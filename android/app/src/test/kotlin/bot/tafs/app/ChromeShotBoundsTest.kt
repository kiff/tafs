package bot.tafs.app

import android.graphics.Bitmap
import bot.tafs.app.views.SHOT_MAX_DECODED_BYTES
import bot.tafs.app.views.SHOT_MAX_HEIGHT
import bot.tafs.app.views.SHOT_MAX_WIDTH
import bot.tafs.app.views.shotBitmap
import bot.tafs.app.views.shotFits
import java.io.ByteArrayOutputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A step picture is decoded only once its header says it fits (docs/android-app.md, the step picture): a small JPEG or WebP can
 * claim a huge size, so anything wider than 4096, taller than 8000, or whose pixels would take more than 64 MB, as Windows' and
 * Linux's readers bound it, draws nothing.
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

  /** The pixels' memory, as Windows' and Linux's readers bound it: 64 MB decoded, four bytes a pixel. */
  @Test fun aPictureWhosePixelsWouldTakeMoreThan64MBDrawsNothing() {
    assertEquals(64L * 1024 * 1024, SHOT_MAX_DECODED_BYTES)
    assertTrue("4096 × 4096 is exactly 64 MiB", shotFits(4096, 4096))
    assertFalse("one row more", shotFits(4096, 4097))
    assertTrue("4096 × 4000", shotFits(4096, 4000))
    assertTrue("2097 × 8000 is just under", shotFits(2097, 8000))
    assertFalse("2098 × 8000 is just over", shotFits(2098, 8000))
    assertFalse("the widest and the tallest together (about 131 MB)", shotFits(SHOT_MAX_WIDTH, SHOT_MAX_HEIGHT))
    assertFalse("no width", shotFits(0, 10))
    assertFalse("no height", shotFits(10, 0))
    assertFalse("a negative size", shotFits(-1, 10))
    assertTrue("a page's picture", shotFits(1280, 8000))
  }
}
