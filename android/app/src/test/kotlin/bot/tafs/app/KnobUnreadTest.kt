package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import java.time.Instant
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.advanceTimeBy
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

  private val withPens =
    """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}},
        {"id":"taf_9","name":"Pens","kiff_agent":"pens-9","color":2,"state":"idle","card":{"ids":["c9"],"active":true}}],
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
    val looked = before + 1 + AppModel.SET_UP_READS
    assertEquals("the list is read again for it, a few times while it's read and the taf isn't on it", looked, transport.requestsTo("GET /v1/home").size)
    m.readTafsFor("taf_9")
    assertEquals("and only that once for that id", looked, transport.requestsTo("GET /v1/home").size)
  }

  /** Read, a few times, and the taf still isn't on the list: the card says so, never "Reading…" for ever. */
  @Test fun aTafTheListStillDoesntHoldIsSaid() = runTest {
    reads()
    val m = model()
    m.readTafsFor("taf_9")
    assertEquals(bot.tafs.app.model.Words.Taf.gone, m.tafsMissing.value["taf_9"])
  }

  /** Signed out: what this phone couldn't find was the account's that's gone, and it's said no more. */
  @Test fun aMissingTafIsForgottenAtSignOut() = runTest {
    reads()
    val m = model()
    m.readTafsFor("taf_9")
    assertEquals(bot.tafs.app.model.Words.Taf.gone, m.tafsMissing.value["taf_9"])
    m.signOut(tellKiff = false)
    assertTrue(m.tafsMissing.value.isEmpty())
  }

  /** The list couldn't be read: the card says why, as the app says it, read once and not again behind it. */
  @Test fun aListThatCantBeReadIsSaidWithWhy() = runTest {
    reads()
    val m = model()
    transport.answer("GET /v1/home", 503, """{"error":"unavailable","message":"try later"}""")
    val before = transport.requestsTo("GET /v1/home").size
    m.readTafsFor("taf_9")
    assertEquals("one read: it failed", before + 1, transport.requestsTo("GET /v1/home").size)
    val why = m.state.value.unreachable
    assertNotNull("the failed read is said", why)
    assertEquals(bot.tafs.app.model.Words.Knob.dialCouldNotRead(why = why!!), m.tafsMissing.value["taf_9"])
  }

  /** tafs cloud answered before Home listed the taf: a later read finds it, and nothing is said. */
  @Test fun aTafListedOnALaterReadIsFoundAndNotSaidMissing() = runTest {
    reads()
    val m = model()
    transport.answer("GET /v1/home", 200, homeBody)
    transport.answer("GET /v1/home", 200, withPens)
    m.readTafsFor("taf_9")
    assertTrue(m.state.value.tafs.any { it.cloudId == "taf_9" })
    assertTrue(m.tafsMissing.value.isEmpty())
  }

  /** The card went before its look ended (scrolled away): the look is forgotten, and the card back looks again. */
  @Test fun aLookCutShortIsLookedForAgain() = runTest {
    reads()
    val m = model()
    val look = launch { m.readTafsFor("taf_9") }
    advanceTimeBy(AppModel.SET_UP_READ_MS / 2)
    look.cancel()
    look.join()
    assertNull("nothing said for a look cut short", m.tafsMissing.value["taf_9"])
    val before = transport.requestsTo("GET /v1/home").size
    m.readTafsFor("taf_9")
    assertTrue("looked for again", transport.requestsTo("GET /v1/home").size > before)
    assertNotNull(m.tafsMissing.value["taf_9"])
  }

  /** Try again on a card whose taf was missing looks once more, and a taf now listed takes the line away. */
  @Test fun tryAgainLooksOnceMore() = runTest {
    reads()
    val m = model()
    m.readTafsFor("taf_9")
    assertNotNull(m.tafsMissing.value["taf_9"])
    transport.answer("GET /v1/home", 200, withPens)
    val before = transport.requestsTo("GET /v1/home").size
    m.readTafsAgain("taf_9")
    assertEquals(before + 1, transport.requestsTo("GET /v1/home").size)
    assertTrue(m.state.value.tafs.any { it.cloudId == "taf_9" })
    assertNull(m.tafsMissing.value["taf_9"])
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
