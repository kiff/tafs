package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.HttpRequest
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.Jcs
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.PlanqueClient
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.kiff.VendorSignIn
import bot.tafs.app.kiff.VendorSignInCancelled
import bot.tafs.app.model.Words
import java.security.MessageDigest
import java.time.Instant
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The model's two flows for an app that reaches only the files the owner picks (docs/connect-apps.md › Picked files): a new
 * sign-in confirms exactly the files picked on planque's page, behind a fingerprint naming them; a connected grant's files
 * change behind two fingerprints, planque's page between them, and closing the page without picking changes nothing.
 */
class PickedFilesFlowTest {
  private val t0 = Instant.parse("2026-12-15T16:00:00Z")
  private fun digestOf(json: String) = MessageDigest.getInstance("SHA-256").digest(Jcs.canonical(json).toByteArray()).joinToString("") { "%02x".format(it) }
  private class FakeSignIn(val back: String?) : VendorSignIn {
    val opened = mutableListOf<String>()
    override suspend fun signIn(url: String): String { opened += url; return back ?: throw VendorSignInCancelled() }
  }
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val grants = "GET /v1/accounts/t_01/grants"
  private val approve = "POST /v1/accounts/t_01/grants/g1/approve"
  private val confirm = "POST /v1/accounts/t_01/grants/g1/confirm"
  private val picking = "POST /v1/accounts/t_01/grants/g1/picking"
  private val picked = "POST /v1/accounts/t_01/grants/g1/picked"
  private val setup = "GET /v1/tafs/taf_1/setup"
  private val request = """{"server":"https://sheets.mcp.example","agent":"sheets-1","tools":[{"tool":"read_rows","read_only":true}]}"""

  private fun grant(status: String, extra: String = "") =
    """{"id":"g1","status":"$status","vendor":"Google Sheets","text":"Connect Google Sheets.","digest":"${digestOf(request)}","request":$request$extra}"""

  private val files = ""","picked":[{"id":"f1","title":"Budget"}]"""

  private suspend fun model(signIn: FakeSignIn, first: String, signer: bot.tafs.app.signing.ApprovalSigning = this.signer, keyed: Boolean = true): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["holds.answer","members.manage","cards.manage"]}""")
    transport.answer(
      "GET /v1/home", 200,
      """{"tafs":[{"id":"taf_1","name":"Sheets","kiff_agent":"sheets-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""",
    )
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"sheets-1":{"use":true,"oversee":true,"manage":true}}}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    transport.answer(grants, 200, """{"grants":[$first]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    if (keyed && signer.approvalPublicKeyDER.isNotEmpty()) secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return AppModel(
      null, signer, KiffClient(transport), TafsCloud(transport), secrets, clock = { t0 }, sampleReplyDelayMs = 0,
      planque = PlanqueClient(transport), vendorSignIn = signIn, openedFiles = java.nio.file.Files.createTempDirectory("opened").toFile(),
    ).also {
      it.restore()
      it.refresh()
    }
  }

  private fun bodyOf(route: String) = KiffClient.json.parseToJsonElement(String(transport.requestsTo(route).last().body!!)).jsonObject

  @Test fun aNewSignInConfirmsExactlyTheFilesPickedBehindAFingerprintNamingThem() = runTest {
    transport.answer(setup, 200, """{"connect_again":{"grant":"g1","app":"Google Sheets","title":"Connect again","words":"Sign in again.","done_words":"Connected."}}""")
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://accounts.example/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("connected", files))
    val m = model(FakeSignIn("tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"), grant("needs_reconnect"))
    m.loadTafSetup("sheets-1")
    // Back from Google and planque's picker page: the pick waits to be signed with the confirm.
    transport.answer(grants, 200, """{"grants":[${grant("signed_in", ""","picking":{"files":[{"id":"f1","title":"Budget"},{"id":"f2","title":"Leads"}],"by":"2026-12-15T16:30:00Z"}""")}]}""")
    m.connectAgain("sheets-1")
    val sent = bodyOf(confirm)
    assertEquals("c0de", sent.getValue("confirm").jsonPrimitive.content)
    assertEquals(listOf("f1", "f2"), sent.getValue("picked").jsonArray.map { it.jsonPrimitive.content })
    assertTrue(auth.fingerprints.toString(), auth.fingerprints.any { it == Words.Connect.Picked.sign(app = "Google Sheets", files = "Budget, Leads") })
    // KIFF holds this session's approval key: that key, and not the device's, signs the confirm over the body sent.
    val request = transport.requestsTo(confirm).single()
    assertTrue("signed by the approval key", signedBy(signer.approvalPublicKeyDER, request))
    assertFalse("not by the device key", signedBy(signer.publicKeyDER, request))
  }

  /** Whether [request]'s planque signature verifies, under [der], over the exact bytes sent. */
  private fun signedBy(der: ByteArray, request: HttpRequest): Boolean {
    val sig = request.headers.getValue("Planque-Device-Signature")
    val value = sig.split(",").first { it.startsWith("v1=") }.removePrefix("v1=")
    val at = sig.split(",").first { it.startsWith("t=") }.removePrefix("t=")
    val message = PlanqueClient.message("https://planque.kiff.dev", "t_01", "POST", "/v1/accounts/t_01/grants/g1/confirm", request.body!!, at)
    val key = java.security.KeyFactory.getInstance("EC").generatePublic(java.security.spec.X509EncodedKeySpec(der))
    return runCatching { java.security.Signature.getInstance("SHA256withECDSA").run { initVerify(key); update(message); verify(java.util.Base64.getDecoder().decode(value)) } }.getOrDefault(false)
  }

  /**
   * A session KIFF holds no approval key for (here a phone with none) opens no approval window (`holdWindow`), so its confirm
   * goes once, after one fingerprint for its presence that names the files, and carries exactly them; the approval key never
   * signs it.
   */
  @Test fun withNoApprovalKeyTheConfirmIsTheDeviceKeysWithTheFilesAndNoWindow() = runTest {
    val keyless = object : bot.tafs.app.signing.ApprovalSigning by signer { override val approvalPublicKeyDER: ByteArray = ByteArray(0) }
    transport.answer(setup, 200, """{"connect_again":{"grant":"g1","app":"Google Sheets","title":"Connect again","words":"Sign in again.","done_words":"Connected."}}""")
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://accounts.example/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("connected", files))
    val m = model(FakeSignIn("tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"), grant("needs_reconnect"), keyless)
    m.loadTafSetup("sheets-1")
    transport.answer(grants, 200, """{"grants":[${grant("signed_in", ""","picking":{"files":[{"id":"f1","title":"Budget"}],"by":"2026-12-15T16:30:00Z"}""")}]}""")
    m.connectAgain("sheets-1")
    assertTrue("no window for a session with no approval key", transport.requestsTo("POST /v1/me/window").isEmpty())
    val sent = transport.requestsTo(confirm).single()
    assertEquals(listOf("f1"), KiffClient.json.parseToJsonElement(String(sent.body!!)).jsonObject.getValue("picked").jsonArray.map { it.jsonPrimitive.content })
    assertFalse("the device key signs it", sent.headers.getValue("Planque-Device-Signature").contains(",w="))
    assertTrue(auth.fingerprints.toString(), auth.fingerprints.any { it == Words.Connect.Picked.sign(app = "Google Sheets", files = "Budget") })
  }

  /** A phone whose approval key KIFF doesn't hold for this session confirms the same way: never with that key. */
  @Test fun anApprovalKeyKiffDoesntHoldNeverSignsTheConfirm() = runTest {
    transport.answer(setup, 200, """{"connect_again":{"grant":"g1","app":"Google Sheets","title":"Connect again","words":"Sign in again.","done_words":"Connected."}}""")
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://accounts.example/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("connected", files))
    val m = model(FakeSignIn("tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"), grant("needs_reconnect"), keyed = false)
    m.loadTafSetup("sheets-1")
    transport.answer(grants, 200, """{"grants":[${grant("signed_in", ""","picking":{"files":[{"id":"f1","title":"Budget"}],"by":"2026-12-15T16:30:00Z"}""")}]}""")
    m.connectAgain("sheets-1")
    val sent = transport.requestsTo(confirm).single()
    assertEquals(listOf("f1"), KiffClient.json.parseToJsonElement(String(sent.body!!)).jsonObject.getValue("picked").jsonArray.map { it.jsonPrimitive.content })
    val sig = sent.headers.getValue("Planque-Device-Signature")
    val value = sig.split(",").first { it.startsWith("v1=") }.removePrefix("v1=")
    val at = sig.split(",").first { it.startsWith("t=") }.removePrefix("t=")
    val message = PlanqueClient.message("https://planque.kiff.dev", "t_01", "POST", "/v1/accounts/t_01/grants/g1/confirm", sent.body!!, at)
    val key = java.security.KeyFactory.getInstance("EC").generatePublic(java.security.spec.X509EncodedKeySpec(signer.publicKeyDER))
    assertTrue("signed by the device key", java.security.Signature.getInstance("SHA256withECDSA").run { initVerify(key); update(message); verify(java.util.Base64.getDecoder().decode(value)) })
  }

  @Test fun anyOtherAppsConfirmCarriesNoFiles() = runTest {
    transport.answer(setup, 200, """{"connect_again":{"grant":"g1","app":"Google Sheets","title":"Connect again","words":"Sign in again.","done_words":"Connected."}}""")
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://accounts.example/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("connected"))
    val m = model(FakeSignIn("tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"), grant("needs_reconnect"))
    m.loadTafSetup("sheets-1")
    m.connectAgain("sheets-1")
    assertEquals(setOf("confirm"), bodyOf(confirm).keys)
  }

  @Test fun aChangeSignsExactlyTheFilesPickedThere() = runTest {
    transport.answer(picking, 200, """{"pick_url":"https://planque.kiff.dev/oauth/pick#k=one-use","pick_by":"2026-12-15T16:30:00Z"}""")
    transport.answer(picked, 200, grant("connected", ""","picked":[{"id":"f2","title":"Leads"}]"""))
    val signIn = FakeSignIn(null)
    val m = model(signIn, grant("connected", files))
    val g = m.state.value.grants.single()
    // The owner picks on planque's page and closes it.
    transport.answer(grants, 200, """{"grants":[${grant("connected", files + ""","picking":{"files":[{"id":"f2","title":"Leads"}],"by":"2026-12-15T16:30:00Z","change":true}""")}]}""")
    assertTrue(m.changePickedNow(g))
    assertEquals(listOf("https://planque.kiff.dev/oauth/pick#k=one-use"), signIn.opened)
    assertEquals(listOf("f2"), bodyOf(picked).getValue("picked").jsonArray.map { it.jsonPrimitive.content })
    assertEquals(listOf(Words.Connect.Picked.change, Words.Connect.Picked.sign(app = "Google Sheets", files = "Leads")), auth.fingerprints)
    assertNull(m.pickedFiles.value.changing)
    assertTrue(m.pickedFiles.value.errors.isEmpty())
  }

  @Test fun closingThePageWithoutPickingChangesNothing() = runTest {
    transport.answer(picking, 200, """{"pick_url":"https://planque.kiff.dev/oauth/pick#k=one-use","pick_by":"2026-12-15T16:30:00Z"}""")
    val m = model(FakeSignIn(null), grant("connected", files))
    assertFalse(m.changePickedNow(m.state.value.grants.single()))
    assertEquals(0, transport.requestsTo(picked).size)
    assertEquals(Words.Connect.Picked.nothingPicked, m.pickedFiles.value.errors["g1"])
    assertEquals("one fingerprint: the ask", 1, auth.fingerprints.size)
  }

  @Test fun aLinkAnywhereElseIsNeverOpened() = runTest {
    transport.answer(picking, 200, """{"pick_url":"https://elsewhere.example/oauth/pick#k=one-use"}""")
    val signIn = FakeSignIn(null)
    val m = model(signIn, grant("connected", files))
    assertFalse(m.changePickedNow(m.state.value.grants.single()))
    assertTrue(signIn.opened.isEmpty())
    assertEquals(0, transport.requestsTo(picked).size)
    assertTrue(m.pickedFiles.value.errors["g1"].orEmpty().contains(Words.Connect.Picked.notOpened))
  }

  @Test fun aConnectionThatPicksNoFilesOffersNoChange() = runTest {
    val m = model(FakeSignIn(null), grant("connected"))
    assertFalse(m.changePickedNow(m.state.value.grants.single()))
    assertEquals(0, transport.requestsTo(picking).size)
    assertTrue(auth.fingerprints.isEmpty())
  }
}
