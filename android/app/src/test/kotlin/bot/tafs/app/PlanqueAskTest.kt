package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.Ask
import bot.tafs.app.kiff.AskAct
import bot.tafs.app.kiff.AskFrame
import bot.tafs.app.kiff.Asks
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.Jcs
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.PlanqueClient
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.kiff.VendorSignIn
import bot.tafs.app.model.Words
import java.security.MessageDigest
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A computer asks this phone to approve a connection at planque (`POST /v1/accounts/{tenant}/grants/{id}/approve`), as the iPhone
 * does it: drawn from this phone's own read of planque, in planque's words, only when its own approve body is the ask's byte for
 * byte; approved through the connection's own approval, the approval key signing that one request behind its fingerprint, naming
 * the ask, and never inside an approval window.
 */
class PlanqueAskTest {
  private class FakeSignIn(val back: String) : VendorSignIn {
    override suspend fun signIn(url: String): String = back
  }
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val kiff = KiffClient(transport)
  private val t0 = Instant.parse("2026-12-18T14:00:00Z")
  private val grants = "GET /v1/accounts/t_01/grants"
  private val approve = "POST /v1/accounts/t_01/grants/g1/approve"
  private val confirm = "POST /v1/accounts/t_01/grants/g1/confirm"
  private val request = """{"server":"https://gmail.mcp.example","agent":"mail-1","tools":[{"tool":"read_message","read_only":true}]}"""

  private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
  private fun digestOf(json: String) = hex(MessageDigest.getInstance("SHA-256").digest(Jcs.canonical(json).toByteArray()))
  private fun grant(status: String) =
    """{"id":"g1","status":"$status","vendor":"Gmail","text":"Connect Gmail, to read your messages.","digest":"${digestOf(request)}","request":$request}"""

  private fun ask(body: String, url: String = "https://planque.kiff.dev/v1/accounts/t_01/grants/g1/approve") =
    Ask(id = "ask_1", status = "open", computer = "dev_mac", computerName = "Work Mac", method = "POST", url = url, body = body,
      bodySha256 = hex(MessageDigest.getInstance("SHA-256").digest(body.toByteArray())))

  private fun asksJson(a: Ask) =
    """{"asks":[{"id":"${a.id}","status":"open","computer":"dev_mac","computer_name":"Work Mac","method":"POST","url":"${a.url}",""" +
      """"body":"${a.body.replace("\"", "\\\"")}","body_sha256":"${a.bodySha256}"}]}"""

  private val ownBody = """{"digest":"${digestOf(request)}"}"""

  private suspend fun model(status: String = "pending"): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    transport.answer(grants, 200, """{"grants":[${grant(status)}]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return AppModel(
      null, signer, kiff, TafsCloud(transport), secrets, clock = { t0 }, sampleReplyDelayMs = 0,
      planque = PlanqueClient(transport), vendorSignIn = FakeSignIn("tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"),
      openedFiles = java.nio.file.Files.createTempDirectory("opened").toFile(),
    ).also {
      it.restore()
      it.refresh()
    }
  }

  @Test fun aConnectionAskIsDrawnFromThisPhonesOwnReadAndSignedByTheApprovalKeyNamingTheAsk() = runTest {
    val asked = ask(ownBody)
    transport.answer("GET /v1/me/asks", 200, asksJson(asked))
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://accounts.example/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("connected"))
    val m = model()
    m.loadAsks()
    assertEquals(AskAct.PlanqueGrant("t_01", "g1"), m.askAct(m.asks.value.single()))
    val frame = m.askFrames.value["ask_1"] as AskFrame.Grant
    assertEquals("planque's own words, from this phone's read", "Connect Gmail, to read your messages.", frame.grant.text)
    transport.answer("GET /v1/me/asks", 200, """{"asks":[]}""")
    // The grant is still pending when Approve reads it again: that read is what's approved.
    val approved = m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle)
    assertTrue("askError: ${m.askError.value}", approved)
    val sent = transport.requestsTo(approve).single()
    assertArrayEquals("the ask's own bytes", ownBody.toByteArray(), sent.body)
    assertEquals("ask_1", sent.headers[Asks.HEADER])
    val signature = sent.headers["Planque-Device-Signature"]!!
    assertTrue("signed by the approval key, never a window's tap: $signature", signature.contains(",v1=") && !signature.contains(",w="))
    assertTrue("no window is opened for an asked approve", transport.requestsTo("POST /v1/me/window").isEmpty())
    assertEquals("one fingerprint", 1, auth.fingerprints.size)
    assertNull(m.askError.value)
  }

  /**
   * The body a profile grant's ask carries: its digest and its profile's own hash alone, never KIFF's words (a computer can't know
   * them in the phone's language). A grant in the owner's own Chrome gives none: its approve carries this phone's sites signature.
   * Fails when a profile is left out of asks again, or words go into one (plant: `askedApproveBody` with `words_sha256`).
   */
  @Test fun aProfileGrantsAskCarriesItsHashAloneAndAnOwnChromeGrantNone() {
    val profiled = """{"server":"https://shop.mcp.example","agent":"shop-1","tools":[],"profile":{"kind":"shop","pay":{"max":5000}}}"""
    val g = KiffClient.json.decodeFromString(bot.tafs.app.kiff.Grant.serializer(),
      """{"id":"g2","status":"pending","vendor":"Shop","text":"Connect Shop.","digest":"${digestOf(profiled)}","request":$profiled}""")
    val profileHash = bot.tafs.app.kiff.ProfileWords.digest(KiffClient.json.parseToJsonElement("""{"kind":"shop","pay":{"max":5000}}"""))
    assertEquals("""{"digest":"${digestOf(profiled)}","kiff_profile":{"profile_sha256":"$profileHash"}}""", String(PlanqueClient.askedApproveBody(g)!!))
    assertTrue(Asks.grantApproveAskable(String(PlanqueClient.askedApproveBody(g)!!)))
    val chrome = """{"server":"https://gmail.mcp.example","agent":"mail-1","tools":[],"browser":{"driver":"extension","chrome":"chr_1","sites":["shop.example"]}}"""
    val c = KiffClient.json.decodeFromString(bot.tafs.app.kiff.Grant.serializer(),
      """{"id":"g3","status":"pending","vendor":"Mail","text":"Connect Mail.","digest":"${digestOf(chrome)}","request":$chrome}""")
    assertNull(PlanqueClient.askedApproveBody(c))
  }

  /** The ask's body isn't this phone's own approve body (another digest): no frame, Decline only, and nothing is ever sent. */
  @Test fun anAskWhoseBodyIsntThisPhonesOwnGetsNoFrameAndSendsNothing() = runTest {
    val other = ask("""{"digest":"${"0".repeat(64)}"}""")
    transport.answer("GET /v1/me/asks", 200, asksJson(other))
    val m = model()
    m.loadAsks()
    assertEquals(AskAct.PlanqueGrant("t_01", "g1"), m.askAct(m.asks.value.single()))
    assertNull(m.askFrames.value["ask_1"])
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle))
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(auth.fingerprints.isEmpty())
  }

  /** A connection someone already answered (connected here) isn't drawn from a computer's ask. */
  @Test fun aConnectionNoLongerPendingGetsNoFrame() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(ownBody)))
    val m = model(status = "connected")
    m.loadAsks()
    assertNull(m.askFrames.value["ask_1"])
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle))
    assertTrue(transport.requestsTo(approve).isEmpty())
  }

  /** Another account's grant, named in the ask's path, is never drawn on this one. */
  @Test fun anotherAccountsGrantGetsNoFrame() = runTest {
    transport.answer("GET /v1/me/asks", 200, asksJson(ask(ownBody, "https://planque.kiff.dev/v1/accounts/t_02/grants/g1/approve")))
    val m = model()
    m.loadAsks()
    assertNull(m.askFrames.value["ask_1"])
    assertFalse(m.approveAsk(m.asks.value.single(), Words.Connect.approveTitle))
    assertTrue(transport.requestsTo("POST /v1/accounts/t_02/grants/g1/approve").isEmpty())
  }
}
