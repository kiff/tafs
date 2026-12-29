package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A card that waits on a taf's dial: the taf is looked for when the phone's list doesn't hold it, and a dial that can't be
 * read is said, never "Reading…" for ever. A fake tafs cloud stands in.
 */
class KnobUnreadTest {
  private val transport = FakeTransport()
  private val signer = softwareSigner()
  private val secrets = InMemorySecretStore()
  private val t0 = Instant.parse("2026-12-29T03:30:00Z")
  private val knob = "GET /v1/tafs/taf_1/knob"

  private val me = """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay","email":"you@company.example"}"""
  private val homeBody =
    """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],
        "others":[],"removing":[]}"""

  private fun reads() {
    transport.answer("GET /v1/me", 200, me)
    transport.answer("GET /v1/home", 200, homeBody)
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"refunds-1":{"use":true,"oversee":true,"manage":true}}}""")
  }

  private suspend fun model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also { it.restore() }
  }

  @Test fun aDialThatCantBeReadIsSaidAndAReadThatWorksTakesItAway() = runTest {
    reads()
    transport.answer(knob, 503, """{"error":"unavailable","message":"try later"}""")
    val m = model()
    m.loadKnob("refunds-1")
    assertNull("nothing drawn as the dial", m.state.value.knobs["refunds-1"])
    assertNotNull("the card says it couldn't be read", m.knobUnread.value["refunds-1"])
    transport.answer(knob, 200, """{"version":3,"wakes":[]}""")
    m.loadKnob("refunds-1")
    assertNotNull(m.state.value.knobs["refunds-1"])
    assertNull("read: no longer said unread", m.knobUnread.value["refunds-1"])
  }

  @Test fun aVersionThatCantBeReadLeavesTheDialBehindAndIsntSaidUnread() = runTest {
    reads()
    transport.answer(knob, 503, """{"error":"unavailable","message":"try later"}""")
    val m = model()
    m.loadKnob("refunds-1", version = 4)
    assertEquals(4, m.state.value.knobBehind["refunds-1"])
    assertTrue(m.knobUnread.value.isEmpty())
  }

  @Test fun aTafACardNamesThatTheListDoesntHoldIsLookedForOnce() = runTest {
    reads()
    val m = model()
    val before = transport.requestsTo("GET /v1/home").size
    m.readTafsFor("taf_9")
    assertEquals("the list is read again for it", before + 1, transport.requestsTo("GET /v1/home").size)
    m.readTafsFor("taf_9")
    assertEquals("and only once for that id", before + 1, transport.requestsTo("GET /v1/home").size)
  }

  @Test fun aTafTheListHoldsReadsNothingMore() = runTest {
    reads()
    val m = model()
    val before = transport.requestsTo("GET /v1/home").size
    m.readTafsFor("taf_1")
    m.readTafsFor("refunds-1")
    assertEquals(before, transport.requestsTo("GET /v1/home").size)
    assertFalse(m.state.value.tafs.isEmpty())
  }
}
