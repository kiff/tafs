package bot.tafs.app

import bot.tafs.app.kiff.HttpRequest
import bot.tafs.app.kiff.UrlConnectionTransport
import bot.tafs.app.kiff.readAtMost
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.IOException
import java.io.InputStream
import java.net.InetSocketAddress

/**
 * The cap on a picture's read (HttpRequest.maxBytes), in the transport itself: an answer that says it's longer isn't read,
 * and one that turns out longer stops at the cap. ItemPictureTest's too-large case goes through the fake transport, so these
 * pin the real one. Plants: the length check dropped, or readAtMost's in-loop check dropped.
 */
class PictureReadCapTest {
  @Test fun aReadOfExactlyTheCapIsWholeAndOneByteMoreFails() {
    val cap = 1000
    assertEquals(cap, readAtMost(ByteArrayInputStream(ByteArray(cap)), cap).size)
    assertTrue(runCatching { readAtMost(ByteArrayInputStream(ByteArray(cap + 1)), cap) }.exceptionOrNull() is IOException)
    // A body that arrives a byte at a time is held to the same cap.
    val trickle = object : InputStream() {
      var left = cap + 1
      override fun read(): Int = if (left-- > 0) 7 else -1
    }
    assertTrue(runCatching { readAtMost(trickle, cap) }.exceptionOrNull() is IOException)
  }

  @Test fun theTransportRefusesALongerAnswerByItsLengthAndByWhatArrives() = runBlocking {
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    fun serve(path: String, declared: Long, size: Int) = server.createContext(path) { exchange ->
      try {
        exchange.sendResponseHeaders(200, declared)
        exchange.responseBody.use { it.write(ByteArray(size)) }
      } catch (e: IOException) {
        // The app stopped reading: that's the point.
      }
    }
    serve("/fits", 1000, 1000)
    serve("/declared", 2000, 2000)
    serve("/unsaid", 0, 2000) // 0: chunked, no length given
    server.start()
    try {
      val transport = UrlConnectionTransport()
      val base = "http://127.0.0.1:${server.address.port}"
      assertEquals(1000, transport.send(HttpRequest("GET", "$base/fits", maxBytes = 1000)).body.size)
      assertTrue(runCatching { transport.send(HttpRequest("GET", "$base/declared", maxBytes = 1000)) }.exceptionOrNull() is IOException)
      assertTrue(runCatching { transport.send(HttpRequest("GET", "$base/unsaid", maxBytes = 1000)) }.exceptionOrNull() is IOException)
      // With no cap, the same answer is read whole, as every other call is.
      assertEquals(2000, transport.send(HttpRequest("GET", "$base/unsaid")).body.size)
    } finally {
      server.stop(0)
    }
  }
}
