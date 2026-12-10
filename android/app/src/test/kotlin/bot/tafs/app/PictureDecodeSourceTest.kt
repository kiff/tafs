package bot.tafs.app

import android.graphics.Bitmap
import bot.tafs.app.views.itemBitmap
import java.io.ByteArrayOutputStream
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A picture that comes over the network is decoded only through a bounded reader: its header is read first, so a small file
 * that claims a huge size never takes that much memory. A step picture and the run watch's frame go through `shotBitmap`
 * (4096 wide, 8000 tall, 64 MB), as on Windows, Linux, iPhone and iPad; an item's picture and the logos through `itemBitmap`,
 * read down to at most 2,048 pixels a side. Only the phone's own pictures (a photo the person attaches, read at its target
 * size, and the tray's thumbnail made from it) decode elsewhere.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class PictureDecodeSourceTest {
  private val sources = File("src/main/kotlin/bot/tafs/app")

  private fun files(): List<File> = sources.walkTopDown().filter { it.isFile && it.extension == "kt" }.toList()

  private val decodes = listOf("BitmapFactory.decodeByteArray", "BitmapFactory.decodeStream", "BitmapFactory.decodeFile", "ImageDecoder.decodeBitmap")

  /** Each file that decodes a picture itself, and why it may. */
  private val allowed = mapOf(
    "ChromeShotView.kt" to "shotBitmap: the bounded reader for planque's pictures",
    "TafItemViews.kt" to "itemBitmap: reads the header, then samples down to 2,048 a side",
    "PhotoPrep.kt" to "the person's own photo, decoded at its target size",
    "AttachViews.kt" to "the tray's thumbnail, made on the phone by PhotoPrep at 160 pixels",
  )

  @Test fun onlyTheBoundedReadersDecodeAPicture() {
    val all = files()
    assertTrue("the scan read the app's sources", all.size > 100)
    val decoding = all.filter { f -> val t = f.readText(); decodes.any { t.contains(it) } }.map { it.name }.toSet()
    assertEquals("files that decode a picture themselves", allowed.keys, decoding)
  }

  @Test fun theRunWatchFrameAndTheLogosGoThroughABoundedReader() {
    fun text(path: String) = File(sources, path).readText()
    assertTrue("the run watch's frame", text("views/RunWatchViews.kt").contains("shotBitmap(f.jpeg)"))
    assertTrue("the signed brand logo", text("views/BrandViews.kt").contains("itemBitmap(it)"))
    assertTrue("an app's logo from tafs cloud", text("design/AppLogo.kt").contains("itemBitmap(b)"))
  }

  @Test fun aLargeLogoIsReadDownToAtMost2048ASide() {
    val out = ByteArrayOutputStream()
    Bitmap.createBitmap(4096, 3000, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.JPEG, 60, out)
    val shown = itemBitmap(out.toByteArray())
    assertNotNull(shown)
    assertTrue("width ${shown!!.width} at most 2048", shown.width <= 2048)
    assertTrue("height ${shown.height} at most 2048", shown.height <= 2048)
  }
}
