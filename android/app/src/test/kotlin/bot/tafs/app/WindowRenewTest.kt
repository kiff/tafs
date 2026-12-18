package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.ApprovalWindow
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.kiff.InMemorySecretStore
import java.time.Instant
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The fingerprint session ends after five minutes of no use, not five minutes after it opened: each touch or key renews the
 * held approval window at KIFF (`POST /v1/me/window/{id}/renew`, signed by the device key), at most every 30 seconds. A window
 * KIFF no longer holds open is forgotten with its words, so the next approval asks for the fingerprint.
 */
class WindowRenewTest {
  private val transport = FakeTransport()
  private val window = "win_abcdefghijklmnopqrstuvwxyz"
  private val renew = "POST /v1/me/window/$window/renew"
  private val kiff = KiffClient(transport, token = "tok").also { it.tenant = "t_01" }
  private var now = Instant.parse("2026-12-18T06:00:00Z")

  private fun model(scope: kotlinx.coroutines.CoroutineScope) = AppModel(
    null, softwareSigner(), kiff, TafsCloud(transport), InMemorySecretStore(), clock = { now }, sampleReplyDelayMs = 0, followScope = scope,
  )

  private fun slid(words: String = "No fingerprint for the next 5 minutes") =
    """{"window":{"id":"$window","expires":"2026-12-18T06:05:00Z","open":true,"words":"$words"}}"""

  @Test fun aTouchRenewsTheHeldWindowSignedByTheDeviceKeyAtMostEveryThirtySeconds() = runTest {
    kiff.window = ApprovalWindow(window, open = true)
    transport.answer(renew, 200, slid())
    val m = model(backgroundScope)

    m.usedApp(); runCurrent()
    assertEquals("the first touch renews", 1, transport.requestsTo(renew).size)
    val sent = transport.requestsTo(renew).single()
    assertTrue("signed by the device key", sent.headers["KIFF-Device-Signature"]!!.contains(",v1="))
    assertEquals("an empty body", "{}", String(sent.body!!))
    assertEquals("KIFF's words for the next tap follow its answer", "No fingerprint for the next 5 minutes", m.state.value.windowWords)
    assertEquals("the window KIFF answered is the one held", "2026-12-18T06:05:00Z", kiff.window?.expires)

    now = now.plusSeconds(29); m.usedApp(); runCurrent()
    assertEquals("a touch within 30 seconds sends nothing", 1, transport.requestsTo(renew).size)

    now = now.plusSeconds(1); m.usedApp(); runCurrent()
    assertEquals("30 seconds after the last renewal, the next touch renews", 2, transport.requestsTo(renew).size)
  }

  @Test fun withNoWindowHeldATouchSendsNothing() = runTest {
    val m = model(backgroundScope)
    m.usedApp(); runCurrent()
    assertTrue(transport.requestsTo(renew).isEmpty())
  }

  @Test fun aWindowKiffNoLongerHoldsOpenIsForgottenWithItsWords() = runTest {
    for (status in listOf(409, 404)) {
      kiff.window = ApprovalWindow(window, open = true)
      val m = model(backgroundScope)
      // First a renewal KIFF takes, so its words for the next tap are drawn.
      transport.answer(renew, 200, slid())
      now = now.plusSeconds(60)
      m.usedApp(); runCurrent()
      assertEquals("$status: the words are drawn first", "No fingerprint for the next 5 minutes", m.state.value.windowWords)
      // Then one it refuses: the window and its words go.
      transport.answer(renew, status, """{"error":"${if (status == 409) "window_required" else "no_such_window"}"}""")
      now = now.plusSeconds(60)
      m.usedApp(); runCurrent()
      assertNull("$status: forgotten, so the next approval asks for the fingerprint", kiff.window)
      assertNull("$status: no words for a tap that can't come", m.state.value.windowWords)
    }
  }

  /**
   * A 200 that answers this window closed, or another window, is forgotten as a 409 is, with its words: the next approval asks for
   * the fingerprint instead of trying a window KIFF says is over. Fails when such an answer keeps the held window.
   */
  @Test fun aRenewalThatAnswersTheWindowClosedForgetsIt() = runTest {
    val closed = """{"window":{"id":"$window","expires":"2026-12-18T06:05:00Z","open":false}}"""
    val other = """{"window":{"id":"win_zyxwvutsrqponmlkjihgfedcba","expires":"2026-12-18T06:05:00Z","open":true}}"""
    for (answer in listOf(closed, other)) {
      kiff.window = ApprovalWindow(window, open = true)
      val m = model(backgroundScope)
      transport.answer(renew, 200, slid())
      now = now.plusSeconds(60)
      m.usedApp(); runCurrent()
      assertEquals("words drawn first", "No fingerprint for the next 5 minutes", m.state.value.windowWords)
      transport.answer(renew, 200, answer)
      now = now.plusSeconds(60)
      m.usedApp(); runCurrent()
      assertNull("$answer: forgotten", kiff.window)
      assertNull("$answer: no words for a tap that can't come", m.state.value.windowWords)
    }
  }

  @Test fun anUnreachedRenewalKeepsTheWindowForKiffToEndAtItsOwnTime() = runTest {
    kiff.window = ApprovalWindow(window, open = true)
    transport.answer(renew, 503, """{"error":"window_unavailable"}""")
    val m = model(backgroundScope)
    m.usedApp(); runCurrent()
    assertEquals(window, kiff.window?.id)
  }
}
