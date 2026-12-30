package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.FreshMove
import bot.tafs.app.kiff.FreshMoves
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.Jcs
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.VendorSignIn
import bot.tafs.app.kiff.VendorSignInCancelled
import java.security.MessageDigest
import java.time.Instant
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A new sign-in (planque's `connect-fresh`) that brings back other connections: the phone reads the grant alone for the list
 * planque would move (`fresh_moves`), shows it before the fingerprint, and the yes signs its own hash of exactly that list
 * (`with_sha256`). Not now, or a list that can't be read, sends nothing. A fake KIFF, tafs cloud and planque stand in.
 */
class FreshSignInTest {
  private val t0 = Instant.parse("2026-12-29T21:00:00Z")
  private fun digestOf(json: String) = MessageDigest.getInstance("SHA-256").digest(Jcs.canonical(json).toByteArray()).joinToString("") { "%02x".format(it) }
  private class FakeSignIn(var back: String? = null) : VendorSignIn {
    override suspend fun signIn(url: String): String = back ?: throw VendorSignInCancelled()
  }
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val signer = softwareSigner()
  private val grants = "GET /v1/accounts/t_01/grants"
  private val alone = "GET /v1/accounts/t_01/grants/g1"
  private val connectFresh = "POST /v1/accounts/t_01/grants/g1/connect-fresh"
  private val confirm = "POST /v1/accounts/t_01/grants/g1/confirm"
  private val request = """{"server":"https://gmail.mcp.example","agent":"mail-1","tools":[{"tool":"read_message","read_only":true}]}"""
  private val moves = listOf(FreshMove("g1", "Mail"), FreshMove("g2", "Win-back"), FreshMove("g3", ""))
  private val movesJson = """[{"id":"g1","taf":"Mail"},{"id":"g2","taf":"Win-back"},{"id":"g3","taf":""}]"""

  private fun grant(status: String, extra: String = "") =
    """{"id":"g1","status":"$status","vendor":"Gmail","text":"Connect Gmail.","digest":"${digestOf(request)}","request":$request,"reconnect":"fresh"$extra}"""

  private fun reads() {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["holds.answer","members.manage"]}""")
    transport.answer(
      "GET /v1/home", 200,
      """{"tafs":[{"id":"taf_1","name":"Mail","kiff_agent":"mail-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""",
    )
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"mail-1":{"use":true,"oversee":true,"manage":true}}}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    transport.answer("GET /v1/tafs/taf_1/setup", 200,
      """{"connect_again":{"grant":"g1","app":"Gmail","title":"Connect again","fresh":true,"words":"w","done_words":"d"}}""")
    transport.answer(grants, 200, """{"grants":[${grant("needs_reconnect")}]}""")
    transport.answer(connectFresh, 200, """{"status":"approved","sign_in_url":"https://accounts.example/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("connected"))
  }

  private suspend fun model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false,
      vendorSignIn = FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de")).also {
      it.restore()
      it.refresh()
      it.loadTafSetup("mail-1")
    }
  }

  /** Waits, a step at a time, for the sheet the sign-in stopped at. */
  private suspend fun sheetOf(m: AppModel): AppModel.FreshAsk {
    repeat(200) { m.freshAsk.value?.let { return it }; delay(10) }
    throw AssertionError("no fresh sign-in sheet")
  }

  @Test fun theListIsShownBeforeTheFingerprintAndTheYesSignsItsOwnHash() = runTest {
    reads()
    transport.answer(alone, 200, grant("needs_reconnect", ""","fresh_moves":$movesJson,"fresh_moves_sha256":"${FreshMoves.sha256(moves)}""""))
    val m = model()
    val going = launch { m.connectAgain("mail-1") }
    val ask = sheetOf(m)
    assertEquals(moves, ask.moves)
    assertTrue("nothing sent before the yes", transport.requestsTo(connectFresh).isEmpty())
    m.answerFreshAsk(true)
    going.join()
    val sent = transport.requestsTo(connectFresh).single()
    val body = KiffClient.json.parseToJsonElement(String(sent.body!!)).jsonObject
    assertEquals("the phone's own hash of the list it drew", FreshMoves.sha256(moves), body.getValue("with_sha256").jsonPrimitive.content)
    assertNull("the sheet is gone", m.freshAsk.value)
  }

  @Test fun notNowSendsNothing() = runTest {
    reads()
    transport.answer(alone, 200, grant("needs_reconnect", ""","fresh_moves":$movesJson"""))
    val m = model()
    val going = launch { m.connectAgain("mail-1") }
    sheetOf(m)
    m.answerFreshAsk(false)
    going.join()
    assertTrue(transport.requestsTo(connectFresh).isEmpty())
    assertNull(m.freshAsk.value)
  }

  /** Signed out with the list open: the sign-in ends as Not now does, nothing sent. */
  @Test fun aListLeftOpenAtSignOutSendsNothing() = runTest {
    reads()
    transport.answer(alone, 200, grant("needs_reconnect", ""","fresh_moves":$movesJson"""))
    val m = model()
    val going = launch { m.connectAgain("mail-1") }
    sheetOf(m)
    m.signOut(tellKiff = false)
    going.join()
    assertTrue(transport.requestsTo(connectFresh).isEmpty())
    assertNull(m.freshAsk.value)
  }

  /** The list that comes back can't be read: nothing is asked or sent, never a yes over a list nobody saw. */
  @Test fun aListThatCantBeReadSendsNothing() = runTest {
    reads()
    transport.answer(alone, 503, """{"error":"unavailable"}""")
    val m = model()
    m.connectAgain("mail-1")
    assertNull("no sheet", m.freshAsk.value)
    assertTrue(transport.requestsTo(connectFresh).isEmpty())
  }

  /** A planque that serves no list: no sheet, and the new sign-in goes as before, with no hash. */
  @Test fun noListServedGoesOnAsBefore() = runTest {
    reads()
    transport.answer(alone, 200, grant("needs_reconnect"))
    val m = model()
    m.connectAgain("mail-1")
    val sent = transport.requestsTo(connectFresh).single()
    assertFalse(KiffClient.json.parseToJsonElement(String(sent.body!!)).jsonObject.containsKey("with_sha256"))
    assertNotNull(sent)
  }

  /** Coach's own sign-in card ("Sign in again" on a signed-out connection), as tafs cloud serves it in Coach's chat. */
  private fun coachSignInCard() = KiffClient.json.decodeFromString(
    bot.tafs.app.kiff.SetupComponent.serializer(), """{"type":"sign_in","id":"si_1","grant":"g1","title":"Sign in again"}""",
  )

  /**
   * Coach's sign-in card on a connection planque marks to sign in afresh goes by the list too: shown before the fingerprint, and
   * the yes signs this phone's own hash of it. Fails when that card calls [AppModel.connect] directly, which signs no hash.
   */
  @Test fun coachsSignInCardShowsTheListBeforeTheFingerprintAndSignsItsHash() = runTest {
    reads()
    transport.answer(alone, 200, grant("needs_reconnect", ""","fresh_moves":$movesJson"""))
    val m = model()
    val going = launch { m.signInAgain(coachSignInCard()) }
    val ask = sheetOf(m)
    assertEquals(moves, ask.moves)
    assertTrue("nothing sent before the yes", transport.requestsTo(connectFresh).isEmpty())
    m.answerFreshAsk(true)
    going.join()
    val sent = transport.requestsTo(connectFresh).single()
    val body = KiffClient.json.parseToJsonElement(String(sent.body!!)).jsonObject
    assertEquals("the phone's own hash of the list it drew", FreshMoves.sha256(moves), body.getValue("with_sha256").jsonPrimitive.content)
  }

  /** Not now on that card's list sends nothing to planque. */
  @Test fun coachsSignInCardsNotNowSendsNothing() = runTest {
    reads()
    transport.answer(alone, 200, grant("needs_reconnect", ""","fresh_moves":$movesJson"""))
    val m = model()
    val going = launch { m.signInAgain(coachSignInCard()) }
    sheetOf(m)
    m.answerFreshAsk(false)
    going.join()
    assertTrue(transport.requestsTo(connectFresh).isEmpty())
    assertNull(m.freshAsk.value)
  }

  /**
   * A caller that goes to [AppModel.connect] for a new sign-in without its list read sends nothing: the stop is where the yes is
   * sent, so a way in added later can't skip the list. Fails with that stop taken out.
   */
  @Test fun aNewSignInWhoseListWasntReadSendsNothing() = runTest {
    reads()
    transport.answer(alone, 200, grant("needs_reconnect", ""","fresh_moves":$movesJson"""))
    val m = model()
    val result = m.connect("card_1", "g1", digestOf(request))
    assertTrue("stopped: $result", result is AppModel.Connected.Failed)
    assertTrue("nothing sent", transport.requestsTo(connectFresh).isEmpty())
    assertNull("no sheet", m.freshAsk.value)
  }

  /**
   * The phone's list says the connection signs in again as before, and planque's read for the yes says it needs a new sign-in:
   * nothing is sent, the card says it changed, and the next tap shows the list first. Fails with the stop in [AppModel.connect]
   * taken out.
   */
  @Test fun aConnectionThatTurnedToANewSignInSendsNothingThenShowsTheList() = runTest {
    reads()
    val same = grant("needs_reconnect").replace(""","reconnect":"fresh"""", "")
    transport.answer(grants, 200, """{"grants":[$same]}""")
    transport.answer(alone, 200, grant("needs_reconnect", ""","fresh_moves":$movesJson"""))
    val m = model()
    assertFalse("listed as signing in as before", m.state.value.grants.single { it.id == "g1" }.reconnectsFresh)
    transport.answer(grants, 200, """{"grants":[${grant("needs_reconnect")}]}""")
    val first = m.connect("card_1", "g1", digestOf(request))
    assertTrue("stopped: $first", first is AppModel.Connected.Failed)
    assertTrue("nothing sent", transport.requestsTo(connectFresh).isEmpty())
    assertTrue("the list now says a new sign-in", m.state.value.grants.single { it.id == "g1" }.reconnectsFresh)
    val going = launch { m.signInAgain(coachSignInCard()) }
    assertEquals(moves, sheetOf(m).moves)
    m.answerFreshAsk(false)
    going.join()
    assertTrue("Not now sends nothing", transport.requestsTo(connectFresh).isEmpty())
  }
}
