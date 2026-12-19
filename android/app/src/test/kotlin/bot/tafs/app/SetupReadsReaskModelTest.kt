package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.ApprovalWindow
import bot.tafs.app.kiff.PlanqueClient
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.Jcs
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.VendorSignIn
import java.security.MessageDigest
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Test

/**
 * The owner's approve of planque's re-ask of Setup's reads, through the model: nothing is signed while the re-ask shown isn't the one
 * planque holds, while Setup's read Card isn't read, or while a pick has no preview read for exactly it; otherwise the approve goes
 * as the approval key's `planque.request.v1`, never a window's tap, with the digest and nothing else.
 */
class SetupReadsReaskModelTest {
  private val t0 = Instant.parse("2026-11-16T21:00:00Z")
  private val window = "win_abcdefghijklmnopqrstuvwxyz"
  private fun digestOf(json: String) = MessageDigest.getInstance("SHA-256").digest(Jcs.canonical(json).toByteArray()).joinToString("") { "%02x".format(it) }
  private class FakeSignIn(val back: String) : VendorSignIn {
    override suspend fun signIn(url: String): String = back
  }
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  /** KIFF's client, kept by the test so a window held from an earlier approval can be set up. */
  private val kiff = KiffClient(transport)
  private val grants = "GET /v1/accounts/t_01/grants"
  private val approve = "POST /v1/accounts/t_01/grants/g1/approve"
  private val confirm = "POST /v1/accounts/t_01/grants/g1/confirm"
  private val open = "POST /v1/me/window"
  private val setup = "GET /v1/tafs/taf_1/setup"
  private var request = """{"server":"https://gmail.mcp.example","agent":"mail-1","tools":[{"tool":"read_message","read_only":true}]}"""

  private val askDigest = "sha256:" + "cd".repeat(32)
  private val askJson = """{"tools":["list_accounts","other_list"],"digest":"$askDigest"}"""
  private fun grant(status: String) =
    """{"id":"g1","status":"$status","vendor":"Gmail","text":"Connect Gmail.","digest":"${digestOf(request)}","request":$request,"setup_reads_ask":$askJson}"""
  private val preview = "GET /v1/me/setup-reads/preview"
  private val card =
    """{"id":"setup-reads-g1","grants":[{"action":"other_list","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"kind_choices":["read","irreversible","delete"]},{"action":"list_accounts","tool_class":"read","kind_choices":["read","irreversible","delete"]}],"lines":["May list your records","May list your accounts"]}"""

  /** A grant that uses the owner's own paired Chrome, limited to [sites]. */
  private fun ownChrome(sites: String = """["shop.example","paypal.com"]""") {
    request = """{"server":"https://gmail.mcp.example","agent":"mail-1","tools":[{"tool":"read_message","read_only":true}],""" +
      """"browser":{"driver":"extension","chrome":"chr_01HZX5","sites":$sites}}"""
  }

  private val connectAgain =
    """{"connect_again":{"grant":"g1","app":"Gmail","title":"Connect again","words":"Gmail's sign-in has expired.","done_words":"Gmail is connected again."}}"""

  private fun windowOpened(id: String = window) =
    """{"window":{"id":"$id","expires":"2026-11-16T21:05:00Z","open":true,"words":"No fingerprint for the next 4 minutes"}}"""

  /** A debug phone's one key, with no approval key: as SigningTest's. */
  private class OneKey(private val keys: bot.tafs.app.signing.SoftwareKeys = bot.tafs.app.signing.SoftwareKeys()) : bot.tafs.app.signing.SigningKeys {
    override val publicKeyDER get() = keys.publicKeyDER
    override val approvalPublicKeyDER get() = ByteArray(0)
    override fun sign(message: ByteArray) = keys.sign(message)
    override fun approvalSignature(): java.security.Signature = throw bot.tafs.app.signing.SignerException(bot.tafs.app.signing.DeviceSigner.NO_FINGERPRINT)
  }

  private suspend fun model(): AppModel = model(signer)

  private suspend fun model(signer: bot.tafs.app.signing.ApprovalSigning): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["holds.answer","members.manage"]}""")
    transport.answer(
      "GET /v1/home", 200,
      """{"tafs":[{"id":"taf_1","name":"Mail","kiff_agent":"mail-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""",
    )
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"mail-1":{"use":true,"oversee":true,"manage":true}}}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    transport.answer(setup, 200, connectAgain)
    transport.answer(grants, 200, """{"grants":[${grant("connected")}]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    if (signer.approvalPublicKeyDER.isNotEmpty()) secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    val signIn = FakeSignIn("tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de")
    return AppModel(
      null, signer, kiff, TafsCloud(transport), secrets, clock = { t0 }, sampleReplyDelayMs = 0,
      planque = PlanqueClient(transport), vendorSignIn = signIn, openedFiles = java.nio.file.Files.createTempDirectory("opened").toFile(),
    ).also {
      it.restore()
      it.refresh()
      it.loadTafSetup("mail-1")
    }
  }

  private fun connectedGrant() = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>(grant("connected"))

  @Test fun theReaskIsApprovedWithItsDigestByTheApprovalKeyNeverAWindowsTap() = runTest {
    val m = model()
    transport.answer(preview, 200, card)
    m.readReask(connectedGrant())
    transport.answer(approve, 200, """{"grant":{"id":"g1","status":"connected"}}""")
    val done = m.connect("cr", "g1", digestOf(request), shownDraft = askDigest)
    assertTrue(done.toString(), done is AppModel.Connected.Done)
    val sent = transport.requestsTo(approve).single()
    val body = KiffClient.json.parseToJsonElement(String(sent.body!!)).jsonObject
    assertEquals(setOf("digest"), body.keys)
    assertEquals(askDigest, body["digest"]!!.jsonPrimitive.content)
    val header = sent.headers["Planque-Device-Signature"]!!
    assertTrue(header, header.contains(",v1=") && !header.contains(",w="))
    assertEquals("no window opened", 0, transport.requestsTo(open).size)
    // The approval key signed it, behind exactly one fingerprint: never the device's signing key.
    val parts = header.split(",")
    val message = PlanqueClient.message("https://planque.kiff.dev", "t_01", "POST", "/v1/accounts/t_01/grants/g1/approve", sent.body!!, parts[0].removePrefix("t="))
    val v1 = java.util.Base64.getDecoder().decode(parts[1].removePrefix("v1="))
    fun verifies(der: ByteArray) = java.security.Signature.getInstance("SHA256withECDSA").run {
      initVerify(java.security.KeyFactory.getInstance("EC").generatePublic(java.security.spec.X509EncodedKeySpec(der))); update(message); verify(v1)
    }
    assertTrue("the approval key", verifies(signer.approvalPublicKeyDER))
    assertEquals("one fingerprint", 1, auth.fingerprints.size)
  }

  /** A refused approve (here KIFF's, through planque) is said as Setup's reads not approved again, never as the taf's Cards not issued. */
  @Test fun aRefusedReaskIsSaidAsItsReadsNotApprovedAgain() = runTest {
    val m = model()
    transport.answer(preview, 200, card)
    m.readReask(connectedGrant())
    transport.answer(approve, 502, """{"error":"KIFF didn't set Setup's reads up again"}""")
    val done = m.connect("cr", "g1", digestOf(request), shownDraft = askDigest)
    assertTrue(done.toString(), done is AppModel.Connected.Failed)
    val words = (done as AppModel.Connected.Failed).why
    assertTrue(words, words.startsWith("Gmail is connected: the reads Coach makes while it sets up weren't approved again."))
    assertTrue(words, !words.contains("taf's Cards"))
  }

  /** A debug phone with no lock has no approval key: a re-ask is never signed with its one key, as a demo would be. */
  @Test fun aDebugPhoneWithNoApprovalKeySignsNoReask() = runTest {
    val m = model(bot.tafs.app.signing.DeviceSigner(OneKey(), FakeAuthenticator(available = false), demoWithoutLock = true))
    transport.answer(preview, 200, card)
    m.readReask(connectedGrant())
    transport.answer(approve, 200, """{"grant":{"id":"g1","status":"connected"}}""")
    m.connect("cr", "g1", digestOf(request), shownDraft = askDigest)
    assertEquals(0, transport.requestsTo(approve).size)
  }

  /** Signing out leaves no re-ask Card behind: the next account never sees the last one's. */
  @Test fun signingOutLeavesNoReaskCardBehind() = runTest {
    val m = model()
    transport.answer(preview, 200, card)
    m.readReask(connectedGrant())
    assertTrue(m.reaskCards.value.containsKey("g1"))
    m.signOut(tellKiff = false)
    assertTrue(m.reaskCards.value.toString(), m.reaskCards.value.isEmpty())
  }

  @Test fun aReaskThatChangedSinceItWasShownSignsNothing() = runTest {
    val m = model()
    transport.answer(preview, 200, card)
    m.readReask(connectedGrant())
    val done = m.connect("cr", "g1", digestOf(request), shownDraft = "sha256:" + "00".repeat(32))
    assertEquals(AppModel.Connected.Stopped, done)
    assertEquals(0, transport.requestsTo(approve).size)
    assertEquals(0, auth.fingerprints.size)
  }

  @Test fun setupsReadCardNotReadSignsNothing() = runTest {
    val m = model()
    val done = m.connect("cr", "g1", digestOf(request), shownDraft = askDigest)
    assertEquals(AppModel.Connected.Stopped, done)
    assertEquals(0, transport.requestsTo(approve).size)
    assertEquals(0, auth.fingerprints.size)
  }

  @Test fun aPickWithNoPreviewReadForItSignsNothing() = runTest {
    val m = model()
    transport.answer(preview, 200, card)
    m.readReask(connectedGrant())
    val base = m.reaskCards.value.getValue("g1")
    val key = bot.tafs.app.model.ToolKinds.pickKey(base)
    val rows = bot.tafs.app.model.ToolKinds.rows(base.cards.orEmpty())
    transport.answer(preview, 503, """{"error":"busy"}""")
    m.pickKind(key, rows, "other_list", bot.tafs.app.model.ToolKind.read)
    val done = m.connect("cr", "g1", digestOf(request), shownDraft = askDigest)
    assertEquals(AppModel.Connected.Stopped, done)
    assertEquals(0, transport.requestsTo(approve).size)
    assertEquals(0, auth.fingerprints.size)
  }
}
