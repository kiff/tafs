package bot.tafs.app

import bot.tafs.app.views.Fetched
import bot.tafs.app.views.copyToFile
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Download my data's copy to the phone (docs/data.md): a stream read whole is saved, one that stops is [Fetched.Stopped] (said as
 * "didn't download"), and a file that can't be written is [Fetched.NotSaved] (said as this device couldn't save it). A partial
 * file never stays.
 */
class DataExportFetchTest {
  private val dir: File = Files.createTempDirectory("export").toFile()

  @Test fun aWholeStreamIsSavedAndNoPartStays() {
    val to = File(dir, "tafs-data-2026-12-12.zip")
    assertEquals(Fetched.Saved, copyToFile(ByteArrayInputStream(ByteArray(200_000) { it.toByte() }), to))
    assertEquals(200_000L, to.length())
    assertFalse(File(dir, to.name + ".part").exists())
  }

  @Test fun aStreamThatStopsHalfwayIsStoppedAndLeavesNothing() {
    val to = File(dir, "tafs-data-2026-12-12.zip")
    val stops = object : InputStream() {
      var left = 100_000
      override fun read(): Int = throw IOException("unexpected end of stream")
      override fun read(b: ByteArray, off: Int, len: Int): Int {
        if (left <= 0) throw IOException("unexpected end of stream")
        val n = minOf(len, left); left -= n; return n
      }
    }
    assertEquals(Fetched.Stopped, copyToFile(stops, to))
    assertFalse(to.exists())
    assertFalse(File(dir, to.name + ".part").exists())
  }

  @Test fun aFileThatCantBeWrittenIsNotSaved() {
    // Its folder doesn't exist, so nothing can be written there, as on a full or missing disk.
    val to = File(File(dir, "missing"), "tafs-data-2026-12-12.zip")
    assertEquals(Fetched.NotSaved, copyToFile(ByteArrayInputStream(byteArrayOf(1, 2, 3)), to))
    assertFalse(to.exists())
  }

  @Test fun anEarlierFileWithTheSameNameIsReplaced() {
    val to = File(dir, "tafs-data-2026-12-12.zip").apply { writeText("old") }
    assertEquals(Fetched.Saved, copyToFile(ByteArrayInputStream("new".toByteArray()), to))
    assertTrue(to.readText() == "new")
  }
}
