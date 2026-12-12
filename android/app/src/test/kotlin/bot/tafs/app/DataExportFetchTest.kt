package bot.tafs.app

import bot.tafs.app.views.Fetched
import bot.tafs.app.views.copyToFile
import bot.tafs.app.views.freshZip
import bot.tafs.app.views.fetchToFile
import bot.tafs.app.views.fetchVia
import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.util.concurrent.atomic.AtomicInteger
import bot.tafs.app.kiff.DataExportStatus
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertNull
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

  /** A row left on screen past its link's minute: Save and Share take the link read at the tap, never the row's own. */
  @Test fun aTapDownloadsFromTheLinkReadNowNotTheRowsOld() = runTest {
    val row = DataExportStatus(status = "ready", url = "https://exports.test/old")
    var reads = 0
    val url = freshZip { reads++; DataExportStatus(status = "ready", url = "https://exports.test/new") }?.url
    assertEquals("https://exports.test/new", url)
    assertEquals(1, reads)
    assertTrue(url != row.url)
  }

  /** A read that fails, or finds the zip gone, downloads nothing: the row's old link is never tried. */
  @Test fun aFailedOrNotReadyReadDownloadsNothing() = runTest {
    assertNull(freshZip { null })
    assertNull(freshZip { DataExportStatus(status = "preparing") })
    assertNull(freshZip { DataExportStatus(status = "ready", url = null) })
  }

  /** A local server for the download's rules, recording each request's path and whether it carried a session or a cookie. */
  private class Server : AutoCloseable {
    val hits = AtomicInteger()
    val moved = AtomicInteger()
    var credentials = false
    private val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
      createContext("/zip") { ex ->
        hits.incrementAndGet()
        if (ex.requestHeaders.containsKey("Authorization") || ex.requestHeaders.containsKey("Cookie")) credentials = true
        val body = ByteArray(1_000) { it.toByte() }
        ex.sendResponseHeaders(200, body.size.toLong()); ex.responseBody.use { it.write(body) }
      }
      createContext("/moved") { ex ->
        hits.incrementAndGet()
        ex.responseHeaders.add("Location", "/elsewhere"); ex.sendResponseHeaders(302, -1); ex.close()
      }
      createContext("/elsewhere") { ex ->
        moved.incrementAndGet()
        val body = ByteArray(10) { 1 }
        ex.sendResponseHeaders(200, body.size.toLong()); ex.responseBody.use { it.write(body) }
      }
      start()
    }
    val base = "http://127.0.0.1:${server.address.port}"
    override fun close() = server.stop(0)
  }

  private val open: (java.net.URL) -> java.net.HttpURLConnection = { it.openConnection() as java.net.HttpURLConnection }

  /** The zip comes only from the link tafs cloud gave, with no session or cookie sent to the storage host. */
  @Test fun theZipIsFetchedFromItsLinkWithNoSession() = runTest {
    Server().use { s ->
      val to = File(dir, "tafs-data-fetched.zip")
      assertEquals(Fetched.Saved, fetchVia("${s.base}/zip", to, open))
      assertEquals(1_000L, to.length())
      assertEquals(1, s.hits.get())
      assertFalse("no session or cookie goes to the storage host", s.credentials)
    }
  }

  /** A link that moves the zip elsewhere is a stop: the second host is never asked, and nothing is saved. */
  @Test fun aRedirectIsNeverFollowed() = runTest {
    Server().use { s ->
      val to = File(dir, "tafs-data-moved.zip")
      assertEquals(Fetched.Stopped, fetchVia("${s.base}/moved", to, open))
      assertEquals(0, s.moved.get())
      assertFalse(to.exists())
    }
  }

  /** Only https: a plain http link is never requested at all. */
  @Test fun aPlainHttpLinkIsNeverRequested() = runTest {
    Server().use { s ->
      val to = File(dir, "tafs-data-plain.zip")
      assertEquals(Fetched.Stopped, fetchToFile("${s.base}/zip", to))
      assertEquals(0, s.hits.get())
      assertFalse(to.exists())
    }
  }
}
