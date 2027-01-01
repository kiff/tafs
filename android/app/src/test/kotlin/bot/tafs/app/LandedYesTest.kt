package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.FreshMove
import bot.tafs.app.kiff.FreshMoves
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.Jcs
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.LandedAccount
import bot.tafs.app.kiff.VendorSignIn
import bot.tafs.app.kiff.VendorSignInCancelled
import bot.tafs.app.views.landedAccountName
import bot.tafs.app.views.landedModeLine
import bot.tafs.app.model.Words
import java.security.MessageDigest
import java.time.Instant
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A sign-in planque holds after the vendor's page for its person's yes over the account it landed on (`fresh_landed`): the phone
 * reads the grant alone, shows the account, its mode and what the yes brings back before the fingerprint, and the yes
 * (`connect-landed`) signs its own hash of exactly what it drew (`landed_sha256`). Not this account, or a hash the phone can't
 * work out the same, sends nothing. A fake KIFF, tafs cloud and planque stand in.
 */
class LandedYesTest {
  private val t0 = Instant.parse("2027-01-01T04:00:00Z")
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
  private val connectLanded = "POST /v1/accounts/t_01/grants/g1/connect-landed"
  private val request = """{"server":"https://stripe.mcp.example","agent":"mail-1","tools":[{"tool":"list_subscriptions","read_only":true}]}"""
  private val moves = listOf(FreshMove("g1", "Mail"), FreshMove("g2", "Win-back"))
  private val movesJson = """[{"id":"g1","taf":"Mail"},{"id":"g2","taf":"Win-back"}]"""
  private val ours = LandedAccount.sha256("acct_1Synthetic0A", "test", moves)

  private fun grant(status: String, extra: String = "") =
    """{"id":"g1","status":"$status","vendor":"Stripe","text":"Connect Stripe.","digest":"${digestOf(request)}","request":$request,"reconnect":"fresh"$extra}"""

  private fun landed(sha: String? = ours, mode: String = "test") =
    ""","fresh_landed":{"account_name":"Shop","vendor_account":"acct_1Synthetic0A","mode":"$mode","list":$movesJson,""" +
      (sha?.let { """"landed_sha256":"$it",""" } ?: "") + """"until":"2027-01-01T04:10:00Z"}"""

  private fun reads(held: String = grant("signed_in", landed())) {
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
      """{"connect_again":{"grant":"g1","app":"Stripe","title":"Connect again","fresh":true,"words":"w","done_words":"d"}}""")
    transport.answer(grants, 200, """{"grants":[${grant("needs_reconnect")}]}""")
    transport.answer(connectFresh, 200, """{"status":"approved","sign_in_url":"https://accounts.example/oauth?x=1"}""")
    transport.answer(confirm, 200, held)
    // Read alone twice: first for the list a new sign-in brings back, then, once held, for the account it landed on.
    transport.answer(alone, 200, grant("needs_reconnect", ""","fresh_moves":$movesJson,"fresh_moves_sha256":"${FreshMoves.sha256(moves)}""""))
    transport.answer(alone, 200, held)
    transport.answer(connectLanded, 200, grant("connected"))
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

  private suspend fun landedSheetOf(m: AppModel): AppModel.LandedAsk {
    repeat(300) {
      m.freshAsk.value?.let { m.answerFreshAsk(true) }
      m.landedAsk.value?.let { return it }
      delay(10)
    }
    throw AssertionError("no landed account sheet")
  }

  @Test fun theAccountIsShownBeforeTheFingerprintAndTheYesSignsItsOwnHash() = runTest {
    reads()
    val m = model()
    val going = launch { m.connectAgain("mail-1") }
    val ask = landedSheetOf(m)
    assertEquals("acct_1Synthetic0A", ask.view.vendorAccount)
    assertEquals(moves, ask.view.list)
    assertTrue("nothing sent before the yes", transport.requestsTo(connectLanded).isEmpty())
    m.answerLandedAsk(true)
    going.join()
    val body = KiffClient.json.parseToJsonElement(String(transport.requestsTo(connectLanded).single().body!!)).jsonObject
    assertEquals("the phone's own hash of what it drew", ours, body.getValue("landed_sha256").jsonPrimitive.content)
    assertEquals(digestOf(request), body.getValue("digest").jsonPrimitive.content)
    assertNull("the sheet is gone", m.landedAsk.value)
  }

  @Test fun notThisAccountSendsNothing() = runTest {
    reads()
    val m = model()
    val going = launch { m.connectAgain("mail-1") }
    landedSheetOf(m)
    m.answerLandedAsk(false)
    going.join()
    assertTrue(transport.requestsTo(connectLanded).isEmpty())
    assertNull(m.landedAsk.value)
  }

  /** planque's hash isn't the one the phone works out of what it would draw: no sheet, and no yes over it. */
  @Test fun aHashThatIsntOursShowsNoSheetAndSendsNothing() = runTest {
    reads(held = grant("signed_in", landed(sha = LandedAccount.sha256("acct_1Synthetic0B", "test", moves))))
    val m = model()
    val going = launch { m.connectAgain("mail-1") }
    repeat(300) { m.freshAsk.value?.let { m.answerFreshAsk(true) }; delay(10) }
    going.join()
    assertNull(m.landedAsk.value)
    assertTrue(transport.requestsTo(connectLanded).isEmpty())
  }

  /** A list planque couldn't read now comes with no hash: no yes, and the person reads it again. */
  @Test fun noHashFromPlanqueSendsNothing() = runTest {
    reads(held = grant("signed_in", landed(sha = null)))
    val m = model()
    val going = launch { m.connectAgain("mail-1") }
    repeat(300) { m.freshAsk.value?.let { m.answerFreshAsk(true) }; delay(10) }
    going.join()
    assertNull(m.landedAsk.value)
    assertTrue(transport.requestsTo(connectLanded).isEmpty())
  }

  /** The body the yes signs: the grant's digest and the phone's hash, in their JCS bytes, and nothing else. */
  @Test fun theYesBodyIsItsDigestAndItsHash() {
    val g = KiffClient.json.decodeFromString(bot.tafs.app.kiff.Grant.serializer(), grant("signed_in", landed()))
    assertEquals("""{"digest":"${digestOf(request)}","landed_sha256":"$ours"}""",
      String(bot.tafs.app.kiff.PlanqueClient(transport).landedBody(g, null, ours)))
  }

  /** The sheet's lines are the shared words': the mode as read, none for an app without modes, and unread for any other. */
  @Test fun theModeAndTheAccountAreTheSharedWords() {
    assertEquals(Words.Connect.landedModeTest, landedModeLine("test"))
    assertEquals(Words.Connect.landedModeLive, landedModeLine("live"))
    assertEquals(Words.Connect.landedModeUnread, landedModeLine("unread"))
    assertEquals("a mode it doesn't know is never taken as test", Words.Connect.landedModeUnread, landedModeLine("sandbox"))
    assertNull(landedModeLine("none"))
    val view = bot.tafs.app.kiff.LandedView(accountName = null, vendorAccount = "someone@example.com", mode = "none")
    assertEquals("someone@example.com", landedAccountName(view))
    assertEquals("Shop", landedAccountName(view.copy(accountName = "Shop")))
  }
}
