package bot.tafs.app

import bot.tafs.app.model.Words
import bot.tafs.app.model.ErrorWords
import bot.tafs.app.app.AppModel
import bot.tafs.app.app.BuiltCardsAsk
import bot.tafs.app.app.COACH_CHAT
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.Jcs
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.PlanqueClient
import bot.tafs.app.kiff.PlanqueError
import bot.tafs.app.kiff.SetupComponent
import bot.tafs.app.kiff.VendorSignIn
import bot.tafs.app.kiff.VendorSignInCancelled
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.time.Instant
import java.util.Base64
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import kotlinx.coroutines.async
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/** Canonical JSON, the signed requests planque takes, and approving what Coach proposes. A fake planque, KIFF and tafs cloud stand in. */
class PlanqueTest {
  // A live test: the owner saw "no coincide", and logcat had nothing. One line per mismatch, saying which way it failed, with
  // its status and digest_v only: nothing that names the grant, the account or the words.
  @Test fun aDigestMismatchIsLoggedWithItsCauseStatusAndVersionOnly() {
    val p = { s: String -> kotlinx.serialization.json.JsonPrimitive(s) }
    val request = kotlinx.serialization.json.buildJsonObject { put("agent", p("refunds")) }
    val v2 = { extra: Map<String, kotlinx.serialization.json.JsonElement> -> kotlinx.serialization.json.JsonObject(mapOf("request" to request, "digest_v" to kotlinx.serialization.json.JsonPrimitive(2)) + extra) }
    assertEquals("not in the list as sent", PlanqueClient.mismatchCause(null, null))
    assertEquals("no request", PlanqueClient.mismatchCause(kotlinx.serialization.json.JsonObject(mapOf("id" to p("g1"))), null))
    assertEquals("v2 without its words or language", PlanqueClient.mismatchCause(v2(mapOf("lang" to p("es"))), null))
    assertEquals("a digest_v the app doesn't know", PlanqueClient.mismatchCause(kotlinx.serialization.json.JsonObject(mapOf("request" to request, "digest_v" to p("3"))), null))
    assertEquals("the hash differs", PlanqueClient.mismatchCause(kotlinx.serialization.json.JsonObject(mapOf("request" to request)), request))
    assertEquals("grant digest doesn't match: the hash differs; status approved, digest_v 1", PlanqueClient.mismatchLine("approved", null, "the hash differs"))
    assertEquals("grant digest doesn't match: no request; status pending, digest_v 2",
      PlanqueClient.mismatchLine("pending", kotlinx.serialization.json.JsonPrimitive(2), "no request"))
    // Anything that isn't a plain status or version is never echoed.
    assertEquals("grant digest doesn't match: the hash differs; status unknown, digest_v unknown",
      PlanqueClient.mismatchLine("g_123 acme@example.com", p("2; g_123"), "the hash differs"))
  }

  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val t0 = Instant.parse("2026-10-28T09:00:00Z")

  // MARK: Canonical JSON

  @Test fun theCanonicalFormIsRfc8785sOwnExample() {
    val bs = '\\'
    // The string's value as RFC 8785 writes it, JSON escapes and all.
    val value = "${bs}u20ac$ ${bs}u000F${bs}u000aA'${bs}u0042${bs}u0022${bs}u005c${bs}${bs}${bs}\"${bs}/".replace("$ ", "$")
    val input = "{\"numbers\":[333333333.33333329,1E30,4.50,2e-3,0.000000000000000000000000001],\"string\":\"" + value + "\",\"literals\":[null,true,false]}"
    // The same, canonical: the characters themselves where JSON needn't escape them.
    val euro = String(Character.toChars(0x20ac))
    val expected = "{\"literals\":[null,true,false],\"numbers\":[333333333.3333333,1e+30,4.5,0.002,1e-27],\"string\":\"${euro}$${bs}u000f${bs}nA'B${bs}\"${bs}${bs}${bs}${bs}${bs}\"/\"}"
    assertEquals(expected, Jcs.canonical(input))
  }
  @Test fun keysSortByTheirUtf16UnitsAndSpacesGoAway() {
    assertEquals("""{"a":1,"b":[{"x":null,"y":2}],"é":3,"😀":4}""", Jcs.canonical("""{ "😀": 4, "é": 3, "b": [ {"y":2, "x":null} ], "a": 1 }"""))
  }

  @Test fun anIntegerIsItsDigitsAndAFractionPrintsAsADouble() {
    assertEquals("0", Jcs.number("-0"))
    assertEquals("12", Jcs.number("0012"))
    assertEquals("-5", Jcs.number("-5"))
    assertEquals("100", Jcs.number("100.0"))
    assertEquals("0.000001", Jcs.number("1e-6"))
    assertEquals("1e-7", Jcs.number("0.0000001"))
    assertEquals("1e+21", Jcs.number("1000000000000000000000.0"))
    assertEquals("123456789012345680000", Jcs.number("1.2345678901234568e20"))
    assertEquals("9007199254740991", Jcs.number("9007199254740991"))
  }

  @Test fun anIntegerPastTheSafeRangeIsRefusedAsPlanqueRefusesIt() {
    try { Jcs.number("9007199254740992"); fail("refused") } catch (_: Jcs.Failure) { }
    try { Jcs.canonical("""{"limit":99999999999999999999}"""); fail("refused") } catch (_: Jcs.Failure) { }
    try { Jcs.canonical("not json"); fail("refused") } catch (_: Jcs.Failure) { }
  }

  // MARK: The signed request

  private val me = """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay"}"""
  private var request = """{"server":"mcp.stripe.com","agent":"refunds-1","tools":[{"tool":"create_refund","name":"create_refund_repg","title":"Refund a payment","read_only":false},{"tool":"list_charges","read_only":true}]}"""
  private fun digestOf(json: String) = MessageDigest.getInstance("SHA-256").digest(Jcs.canonical(json).toByteArray()).joinToString("") { "%02x".format(it) }
  private val digest: String get() = digestOf(request)

  private fun grant(id: String = "g1", status: String = "pending", digest: String = this.digest, extra: String = "") =
    """{"id":"$id","status":"$status","text":"Connect Stripe: refund a payment, list charges.","terms":["create_refund: pinned to refunds"],"digest":"$digest","request":$request,"events":[{"at":"2026-10-28T08:00:00.123456789Z","what":"Setup asked"}]$extra}"""

  private fun planque(tenant: String? = "t_01", signed: Boolean = true, device: String? = "dev_1"): PlanqueClient {
    val client = PlanqueClient(transport)
    client.tenant = tenant
    if (signed) client.signer = { signer.signConfirmed(it) }
    client.deviceId = device
    return client
  }

  private fun verifies(publicDER: ByteArray, message: ByteArray, signatureBase64: String): Boolean {
    val key = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(publicDER))
    return Signature.getInstance("SHA256withECDSA").run {
      initVerify(key)
      update(message)
      verify(Base64.getDecoder().decode(signatureBase64))
    }
  }

  @Test fun theMessageIsSevenLinesWithNoTrailingNewline() {
    val body = """{"digest":"x"}""".toByteArray()
    val m = String(PlanqueClient.message("https://planque.kiff.dev/", "t_01", "POST", "/v1/accounts/t_01/grants/g1/approve", body, "2026-10-28T09:00:00.000Z"))
    val lines = m.split("\n")
    assertEquals(7, lines.size)
    assertEquals(listOf("planque.request.v1", "https://planque.kiff.dev", "t_01", "POST", "/v1/accounts/t_01/grants/g1/approve"), lines.take(5))
    assertEquals(MessageDigest.getInstance("SHA-256").digest(body).joinToString("") { "%02x".format(it) }, lines[5])
    assertEquals("2026-10-28T09:00:00.000Z", lines[6])
  }

  @Test fun everyRequestNamesTheDeviceAndIsSignedByThePlainKey() = runTest {
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[${grant()}]}""")
    planque().grants()
    val request = transport.requestsTo("GET /v1/accounts/t_01/grants").single()
    assertEquals("https://planque.kiff.dev/v1/accounts/t_01/grants", request.url)
    val parts = request.headers.getValue("Planque-Device-Signature").split(",")
    val at = parts[0].removePrefix("t=")
    assertEquals("dev_1", parts[2].removePrefix("d="))
    val message = PlanqueClient.message("https://planque.kiff.dev", "t_01", "GET", "/v1/accounts/t_01/grants", ByteArray(0), at)
    assertTrue(verifies(signer.publicKeyDER, message, parts[1].removePrefix("v1=")))
    assertFalse("not the approval key", verifies(signer.approvalPublicKeyDER, message, parts[1].removePrefix("v1=")))
  }

  @Test fun oneGrantThatCantBeReadLeavesOnlyItselfOut() = runTest {
    // Between two whole grants, one with a value of the wrong kind (a number for its status): it alone is left out, and each of
    // the others is still checked against its own entry, so both still match.
    val unread = """{"id":"g_bad","status":5}"""
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[${grant("g1")},$unread,${grant("g3")}]}""")
    val grants = planque().grants()
    assertEquals(listOf("g1", "g3"), grants.map { it.id })
    assertTrue(grants.all { it.digestMatches })
    assertEquals("grants left out, unreadable: 1", PlanqueClient.unreadableLine(1))
  }

  @Test fun aRequestWithNoToolsYetIsReadAndKeptAsTheIPhoneKeepsIt() = runTest {
    // "Connect your account to see what it offers": planque writes its tools and agent as null. Read as none, the card stays.
    val discovery = """{"id":"g2","status":"pending","text":"Connect Stripe to see what it offers.","digest":"d","request":{"server":"mcp.stripe.com","agent":null,"tools":null},"events":null}"""
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[${grant("g1")},$discovery]}""")
    val grants = planque().grants()
    assertEquals(listOf("g1", "g2"), grants.map { it.id })
    val kept = grants.single { it.id == "g2" }
    assertEquals(emptyList<Any>(), kept.request.tools)
    assertEquals("", kept.request.agent)
    assertTrue("g1 still matches its own entry", grants.single { it.id == "g1" }.digestMatches)
  }

  @Test fun anAnswerThatIsntAListOfGrantsIsStillNoRead() = runTest {
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":{"id":"g1"}}""")
    try { planque().grants(); fail("not a list") } catch (_: kotlinx.serialization.SerializationException) {}
    assertEquals(emptyList<Any>(), PlanqueClient.grantEntries("""{"other":1}"""))
  }

  @Test fun twoRequestsNeverCarryTheSameTime() = runTest {
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[]}""")
    val client = planque()
    client.grants(); client.grants()
    val times = transport.requestsTo("GET /v1/accounts/t_01/grants").map { it.headers.getValue("Planque-Device-Signature").split(",")[0] }
    assertEquals(2, times.toSet().size)
  }

  @Test fun noSignerOrNoTenantSendsNothing() = runTest {
    for (client in listOf(planque(signed = false), planque(tenant = null))) {
      try { client.grants(); fail("refused") } catch (e: PlanqueError) { assertEquals(PlanqueError.NotSigning, e) }
    }
    assertTrue(transport.requests.isEmpty())
  }

  @Test fun noDeviceIdSendsNothingUntilKiffNamesTheDevice() = runTest {
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[]}""")
    val client = planque(device = null)
    try { client.grants(); fail("refused") } catch (e: PlanqueError) { assertEquals(PlanqueError.NoDevice, e) }
    assertTrue(transport.requests.isEmpty())
    client.deviceLoader = { "dev_9" }
    client.grants()
    assertEquals("dev_9", transport.requests.single().headers.getValue("Planque-Device-Signature").split(",")[2].removePrefix("d="))
  }

  @Test fun aDeviceIdReadWhileTheAccountChangedIsNotKeptForTheNext() = runTest {
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[]}""")
    transport.answer("GET /v1/accounts/t_02/grants", 200, """{"grants":[]}""")
    val client = planque(device = null)
    // The first account's device is read while the phone signs in to another.
    client.deviceLoader = { client.tenant = "t_02"; "dev_1" }
    client.grants()
    // The next account's read asks KIFF again: never the last account's device.
    client.deviceLoader = { "dev_2" }
    client.grants()
    assertEquals(listOf("dev_1", "dev_2"), transport.requests.map { it.headers.getValue("Planque-Device-Signature").split(",")[2].removePrefix("d=") })
  }

  @Test fun aGrantsDigestIsCheckedAgainstItsRequestAsPlanqueSentIt() = runTest {
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[${grant("g1")},${grant("g2", digest = "0".repeat(64))}]}""")
    val (ok, bad) = planque().grants()
    assertTrue(ok.digestMatches)
    assertFalse(bad.digestMatches)
    assertEquals("mcp.stripe.com", ok.vendor)
    assertEquals(listOf("Refund a payment", "list charges"), ok.request.tools.map { it.words })
    assertTrue(ok.request.tools.all { it.tafs })
  }

  // A review of the digest check: each grant's bytes were found by its id, the first entry with it. With two entries under one id
  // (request A, then request B carrying A's digest), B was shown as B and marked matching from A's bytes, so its Approve signed
  // A's digest while the person read B. Each grant is checked against its own entry, by its place; an id that repeats matches nothing.
  @Test fun aGrantIsCheckedAgainstItsOwnEntryNeverAnotherWithItsId() = runTest {
    val other = request.replace("create_refund_repg", "create_refund_other")
    val b = """{"id":"g1","status":"pending","text":"Connect Stripe: something else.","digest":"$digest","request":$other,"events":[]}"""
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[${grant("g1")},$b]}""")
    val (first, second) = planque().grants()
    assertEquals(listOf("create_refund_repg", "create_refund_other"), listOf(first, second).map { it.request.tools.first().name })
    assertFalse("the shown request B never matches from A's bytes", second.digestMatches)
    assertFalse("an id that repeats matches nothing", first.digestMatches)
    // Paired by place: an entry under another id, or a list of another length, gives none.
    val g = { id: String -> kotlinx.serialization.json.JsonObject(mapOf("id" to kotlinx.serialization.json.JsonPrimitive(id))) }
    assertEquals(listOf(g("g1"), g("g2")), PlanqueClient.pairedRaws(listOf("g1", "g2"), listOf(g("g1"), g("g2"))))
    assertEquals(listOf(null, null), PlanqueClient.pairedRaws(listOf("g1", "g2"), listOf(g("g2"), g("g1"))))
    assertEquals(listOf(null, null), PlanqueClient.pairedRaws(listOf("g1", "g2"), listOf(g("g1"))))
    assertEquals(listOf(null, null, g("g2")), PlanqueClient.pairedRaws(listOf("g1", "g1", "g2"), listOf(g("g1"), g("g1"), g("g2"))))
    assertEquals("an id repeated in the list", PlanqueClient.unpairedCause(listOf("g1", "g1"), listOf(g("g1"), g("g1")), 1))
    assertEquals("a list of another length", PlanqueClient.unpairedCause(listOf("g1", "g2"), listOf(g("g1")), 0))
    assertEquals("not in the list as sent", PlanqueClient.unpairedCause(listOf("g1", "g2"), listOf(g("g1"), g("g3")), 1))
  }

  @Test fun aRequestTheAppCannotCanonicalizeIsNeverApproved() = runTest {
    val risky = request.replace(""""read_only":true""", """"read_only":true,"limit":99999999999999999999""")
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[{"id":"g1","status":"pending","text":"t","digest":"${digest}","request":$risky,"events":[]}]}""")
    assertFalse(planque().grants().single().digestMatches)
  }

  @Test fun approvingSignsTheDigestAndRefusesOneThatDoesNotMatch() = runTest {
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[${grant("g1")},${grant("g2", digest = "0".repeat(64))}]}""")
    transport.answer("POST /v1/accounts/t_01/grants/g1/approve", 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1","expires_at":"2026-10-28T09:15:00Z"}""")
    val client = planque()
    val (ok, bad) = client.grants()
    try { client.approve(bad); fail("refused") } catch (e: PlanqueError) { assertEquals(PlanqueError.DigestMismatch, e) }
    assertTrue(transport.requestsTo("POST /v1/accounts/t_01/grants/g2/approve").isEmpty())
    val approved = client.approve(ok)
    assertEquals("https://mcp.stripe.com/oauth?x=1", approved.signInUrl)
    assertEquals(digest, KiffClient.json.parseToJsonElement(String(transport.requestsTo("POST /v1/accounts/t_01/grants/g1/approve").single().body!!)).jsonObject.getValue("digest").jsonPrimitive.content)
  }

  @Test fun approvingWithKiffsWordsSignsBothDigestsInTheSameBody() = runTest {
    // KIFF's profile contract: the profile and the words the owner read ride in planque's approve body, under the same signature.
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[${grant("g1")}]}""")
    transport.answer("POST /v1/accounts/t_01/grants/g1/approve", 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1","expires_at":"2026-10-28T09:15:00Z"}""")
    val client = planque()
    val words = bot.tafs.app.kiff.ProfileWords("ca81de5f".repeat(8), "50723c8a".repeat(8), emptyList())
    client.approve(client.grants().single(), words)
    val sent = transport.requestsTo("POST /v1/accounts/t_01/grants/g1/approve").single()
    val body = KiffClient.json.parseToJsonElement(String(sent.body!!)).jsonObject
    assertEquals(digest, body.getValue("digest").jsonPrimitive.content)
    val profile = body.getValue("kiff_profile").jsonObject
    assertEquals("ca81de5f".repeat(8), profile.getValue("profile_sha256").jsonPrimitive.content)
    assertEquals("50723c8a".repeat(8), profile.getValue("words_sha256").jsonPrimitive.content)
    assertTrue("signed like any approval", sent.headers.keys.any { it.contains("Signature", ignoreCase = true) })
  }

  @Test fun confirmingSendsTheCodeAndDisconnectingDeletes() = runTest {
    transport.answer("POST /v1/accounts/t_01/grants/g1/confirm", 200, grant("g1", "connected"))
    transport.answer("DELETE /v1/accounts/t_01/grants/g1", 200, grant("g1", "disconnected"))
    val client = planque()
    assertTrue(client.confirm("g1", "c0de").connected)
    assertEquals("c0de", KiffClient.json.parseToJsonElement(String(transport.requestsTo("POST /v1/accounts/t_01/grants/g1/confirm").single().body!!)).jsonObject.getValue("confirm").jsonPrimitive.content)
    assertEquals("disconnected", client.disconnect("g1").status)
  }

  @Test fun planquesRefusalIsItsOwnWords() = runTest {
    transport.answer("POST /v1/accounts/t_01/grants/g1/confirm", 409, """{"error":"the sign-in expired"}""")
    transport.answer("GET /v1/accounts/t_01/grants", 500, "oops")
    try { planque().confirm("g1", "x"); fail("refused") } catch (e: PlanqueError.Server) { assertEquals(409, e.status); assertEquals("the sign-in expired", e.message) }
    try { planque().grants(); fail("refused") } catch (e: PlanqueError.Server) { assertEquals("The connection answered 500", e.message) }
  }

  @Test fun aSignInComesBackAsALinkWithTheTenantTheGrantAndTheCode() {
    val link = PlanqueClient.signedIn("tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0%2Fde")!!
    assertEquals(listOf("t_01", "g1", "c0/de"), listOf(link.tenant, link.grant, link.code))
    assertNull(PlanqueClient.signedIn("tafs://planque/signed-in?tenant=t_01&grant=g1"))
    assertNull(PlanqueClient.signedIn("tafs://planque/signed-in?tenant=t_01&grant=g1&confirm="))
    assertNull(PlanqueClient.signedIn("https://planque.kiff.dev/signed-in?tenant=t&grant=g&confirm=c"))
    assertNull(PlanqueClient.signedIn("tafs://elsewhere/signed-in?tenant=t&grant=g&confirm=c"))
    assertNull(PlanqueClient.signedIn("tafs://planque/other?tenant=t&grant=g&confirm=c"))
    assertNull(PlanqueClient.signedIn("not a url"))
  }

  // MARK: Approving what Coach proposes

  private class FakeSignIn(var back: String? = null, var opened: String? = null) : VendorSignIn {
    override suspend fun signIn(url: String): String { opened = url; return back ?: throw VendorSignInCancelled() }
  }

  private fun reads() {
    transport.answer("GET /v1/me", 200, me)
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
  }

  private suspend fun model(
    signIn: VendorSignIn = FakeSignIn(), keyed: Boolean = true, scope: kotlinx.coroutines.CoroutineScope? = null,
    signer: bot.tafs.app.signing.ApprovalSigning = this.signer,
  ): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    if (keyed) secrets.save("1", AppModel.KEYED)
    if (signer.approvalPublicKeyDER.isNotEmpty()) secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false, vendorSignIn = signIn, scope = scope).also { it.restore() }
  }

  private val grants = "GET /v1/accounts/t_01/grants"
  private val approve = "POST /v1/accounts/t_01/grants/g1/approve"
  private val confirm = "POST /v1/accounts/t_01/grants/g1/confirm"

  @Test fun aPhoneKnownToPlanqueReadsTheGrantsAndOneItDoesNotKnowIsNotReady() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    val m = model()
    m.refreshConnections()
    assertTrue(m.state.value.planqueReady)
    assertEquals(listOf("g1"), m.state.value.grants.map { it.id })
    assertTrue("a read asks for no confirmation", auth.asked.isEmpty())
    transport.answer(grants, 403, """{"error":"this device is not enrolled"}""")
    m.refreshConnections()
    assertFalse(m.state.value.planqueReady)
  }

  @Test fun approvingAConnectionConfirmsApprovesSignsInAtTheVendorAndConfirmsTheCode() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("g1", "connected"))
    val vendor = FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de")
    val m = model(vendor)
    m.refreshConnections()
    val result = m.connect("a1", "g1", digest)
    assertTrue(result.toString(), result is AppModel.Connected.Done)
    // The prompt never names the agent by its id: with no taf of that name here, it names the app alone.
    assertEquals(listOf("Connect mcp.stripe.com"), auth.asked)
    assertEquals("https://mcp.stripe.com/oauth?x=1", vendor.opened)
    assertEquals("c0de", KiffClient.json.parseToJsonElement(String(transport.requestsTo(confirm).single().body!!)).jsonObject.getValue("confirm").jsonPrimitive.content)
    val order = transport.requests.map { it.method + " " + java.net.URI(it.url).path }
    assertTrue(order.indexOf("POST /v1/accounts/t_01/grants/g1/approve") < order.indexOf("POST /v1/accounts/t_01/grants/g1/confirm"))
    assertNull("the signer a confirmed step set is gone", m.state.value.connecting)
  }

  @Test fun aSignInFromConnectAppsIsSaidAtOnceWithItsNextStep() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, twoTafs)
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    // Signed in, its tools listed for Coach to choose from.
    transport.answer(confirm, 200, grant("g1", "listed"))
    val m = model(FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"))
    m.refresh()
    m.refreshConnections()
    m.approveFromList("g1", digest)
    val now = m.state.value.connectedNow!!
    assertTrue(now.listed)
    assertEquals(
      "mcp.stripe.com is signed in for Refunds. Next, Coach chooses its actions and you approve them.",
      bot.tafs.app.model.ConnectWords.signedInFor(now.vendor, m.state.value.taf(now.request.agent)?.name),
    )
    m.dismissConnectedNow()
    assertNull(m.state.value.connectedNow)
  }

  /** A vendor page that never sends tafs back: the wait goes on until something ends it. */
  private class NeverBack : VendorSignIn {
    var opened = 0
    override suspend fun signIn(url: String): String { opened++; kotlinx.coroutines.awaitCancellation() }
  }

  /** "Not now" on the sheet ends the wait: the next Connect isn't refused as "another approval in progress". */
  @Test fun notNowOnTheListSheetEndsTheWaitAndFreesTheNextApproval() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, twoTafs)
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    val vendor = NeverBack()
    val m = model(vendor, scope = backgroundScope)
    m.refresh()
    m.refreshConnections()
    m.startListApproval("g1", digest)
    testScheduler.runCurrent()
    assertEquals(1, vendor.opened)
    assertEquals("waiting on the vendor's page", "g1", m.state.value.connecting)
    m.closeListApproval()
    testScheduler.runCurrent()
    assertNull("Not now cleared the in-progress guard", m.state.value.connecting)
    assertNull(m.state.value.listApproval)
    m.startListApproval("g1", digest)
    testScheduler.runCurrent()
    assertEquals("the next approval runs", 2, vendor.opened)
    m.closeListApproval()
  }

  /** While the vendor's page is open, planque is read again: a sign-in that finished elsewhere ends the wait. */
  @Test fun whileTheVendorPageIsOpenPlanqueIsReadAgain() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, twoTafs)
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    val m = model(NeverBack(), scope = backgroundScope)
    m.refresh()
    m.refreshConnections()
    val before = transport.requestsTo(grants).size
    m.startListApproval("g1", digest)
    testScheduler.advanceTimeBy(3_100)
    testScheduler.runCurrent()
    assertTrue("planque read while the page is open", transport.requestsTo(grants).size > before)
    m.closeListApproval()
  }

  // MARK: A connection with a profile (KIFF's profile contract): KIFF's words, read by the phone and signed with the approval

  private fun resource(name: String) = javaClass.classLoader!!.getResource("profile/$name.json")!!.readText()
  private val stripeProfile = resource("stripe-refunds")
  private val profiledRequest = request.dropLast(1) + ""","profile":""" + stripeProfile + "}"
  private fun profiledGrant() =
    """{"id":"g1","status":"pending","text":"Connect Stripe: refund a payment.","digest":"${digestOf(profiledRequest)}","request":$profiledRequest}"""
  private val words = "POST /v1/profiles/words"

  @Test fun aProfilesWordsAreReadFromKiffCheckedShownAndSignedIntoTheApproval() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${profiledGrant()}]}""")
    transport.answer(words, 200, resource("stripe-refunds.expected"))
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("g1", "connected"))
    val m = model(FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"))
    m.refreshConnections()
    assertTrue("the grant's digest covers its profile", m.state.value.grants.single().digestMatches)
    m.loadProfileWords("g1")
    // Asked of KIFF with the person's own session, the profile as the body: tafs cloud and planque never hand the phone words.
    val asked = transport.requestsTo(words).single()
    // v2: the owner's words without KIFF's bookkeeping (a KIFF before it answers v1, still taken).
    assertEquals("https://api.kiff.dev/v1/profiles/words?v=2", asked.url)
    assertEquals("Bearer at_1", asked.headers["Authorization"])
    assertEquals(Jcs.canonical(stripeProfile), Jcs.canonical(String(asked.body!!)))
    val shown = m.state.value.profileWords.getValue("g1")
    assertEquals("Refund a payment: moves money through Stripe. It pays out or charges.", shown.lines[2].text)
    val result = m.connect("a1", "g1", digestOf(profiledRequest))
    assertTrue(result.toString(), result is AppModel.Connected.Done)
    val body = KiffClient.json.parseToJsonElement(String(transport.requestsTo(approve).single().body!!)).jsonObject
    val signed = body.getValue("kiff_profile").jsonObject
    val expected = KiffClient.json.parseToJsonElement(resource("stripe-refunds.expected")).jsonObject
    assertEquals(expected["profile_sha256"], signed["profile_sha256"])
    assertEquals(expected["words_sha256"], signed["words_sha256"])
    assertNull("English signs no language", signed["words_lang"])
  }

  /** Words KIFF answered in French are drawn as written and signed into planque's approve body with `words_lang: "fr"`. */
  @Test fun frenchWordsAreSignedIntoTheApprovalWithTheirLanguage() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${profiledGrant()}]}""")
    transport.answer(words, 200, resource("lang/fr/stripe-refunds.v2.expected"))
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("g1", "connected"))
    val m = model(FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"))
    m.refreshConnections()
    m.loadProfileWords("g1")
    assertEquals("Look up a payment : lit depuis Stripe, ne modifie rien.", m.state.value.profileWords.getValue("g1").lines.first().text)
    val result = m.connect("a1", "g1", digestOf(profiledRequest))
    assertTrue(result.toString(), result is AppModel.Connected.Done)
    val signed = KiffClient.json.parseToJsonElement(String(transport.requestsTo(approve).single().body!!)).jsonObject.getValue("kiff_profile").jsonObject
    val expected = KiffClient.json.parseToJsonElement(resource("lang/fr/stripe-refunds.v2.expected")).jsonObject
    assertEquals(expected["words_sha256"], signed["words_sha256"])
    assertEquals(kotlinx.serialization.json.JsonPrimitive("fr"), signed["words_lang"])
  }

  // KIFF's words v2 drop its bookkeeping (no "isn't pinned to a version"; the lost-answer line only where money moves). Either
  // version is checked and signed as KIFF sent it; any other is refused.
  @Test fun wordsV2AreTakenAsV1AreAndAnotherVersionIsRefused() {
    val profile = KiffClient.json.parseToJsonElement(stripeProfile).jsonObject
    fun answer(v: String): kotlinx.serialization.json.JsonObject {
      val words = KiffClient.json.parseToJsonElement("""{"v":"$v","lines":[{"kind":"op","text":"Draft a reply: makes a draft in Gmail. Nothing leaves until it's approved."}]}""").jsonObject
      return kotlinx.serialization.json.JsonObject(mapOf("words" to words, "profile_sha256" to kotlinx.serialization.json.JsonPrimitive(bot.tafs.app.kiff.ProfileWords.digest(profile)),
        "words_sha256" to kotlinx.serialization.json.JsonPrimitive(bot.tafs.app.kiff.ProfileWords.digest(words))))
    }
    assertEquals(1, bot.tafs.app.kiff.ProfileWords.checked(profile, answer("kiff.words.v2")).lines.size)
    assertEquals(1, bot.tafs.app.kiff.ProfileWords.checked(profile, answer("kiff.words.v1")).lines.size)
    assertTrue(runCatching { bot.tafs.app.kiff.ProfileWords.checked(profile, answer("kiff.words.v3")) }.exceptionOrNull() is bot.tafs.app.kiff.ProfileWords.Mismatch)
  }

  /**
   * Sign in again on a connected grant with a profile, from Connect apps (Android 36's phone round): nothing had read KIFF's words,
   * so approving refused before the fingerprint. Sign in again reads them first, as the approval card does, and signs them in.
   */
  @Test fun signInAgainReadsTheProfilesWordsBeforeItApproves() = runTest {
    reads()
    val connected = """{"id":"g1","status":"connected","text":"Connect Stripe: refund a payment.","digest":"${digestOf(profiledRequest)}","request":$profiledRequest}"""
    transport.answer(grants, 200, """{"grants":[$connected]}""")
    transport.answer(words, 200, resource("stripe-refunds.expected"))
    transport.answer(approve, 200, """{"status":"connected","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("g1", "connected"))
    val m = model(FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"))
    m.refreshConnections()
    assertNull("nothing has read KIFF's words yet", m.state.value.profileWordsFor(m.state.value.grants.single()))
    m.reconnect(m.state.value.grants.single())
    assertEquals(1, transport.requestsTo(words).size)
    val body = KiffClient.json.parseToJsonElement(String(transport.requestsTo(approve).single().body!!)).jsonObject
    val expected = KiffClient.json.parseToJsonElement(resource("stripe-refunds.expected")).jsonObject
    assertEquals(expected["words_sha256"], body.getValue("kiff_profile").jsonObject["words_sha256"])
    assertEquals(1, transport.requestsTo(confirm).size)
    assertNull(m.state.value.coachNotes["g1"])
  }

  /**
   * Sign in again on a connection's row opens the approval sheet first: planque's words for the connection as it is now, then
   * Approve. Nothing is signed or sent until Approve, and Approve signs only the digest the sheet drew: a request that grew
   * after it was shown (more tools) signs nothing, and the sheet shows it again.
   */
  @Test fun signInAgainOnARowShowsTheSheetFirstAndSignsOnlyTheDigestItDrew() = runTest {
    reads()
    val connected = """{"id":"g1","status":"connected","text":"Connect Stripe: refund a payment.","digest":"${digestOf(profiledRequest)}","request":$profiledRequest}"""
    transport.answer(grants, 200, """{"grants":[$connected]}""")
    transport.answer(words, 200, resource("stripe-refunds.expected"))
    transport.answer(approve, 200, """{"status":"connected","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("g1", "connected"))
    val m = model(FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"))
    m.refreshConnections()
    m.startReconnect(m.state.value.grants.single())
    testScheduler.advanceUntilIdle()
    assertEquals("the sheet is open on it", "g1", m.state.value.listApproval)
    assertTrue(m.state.value.listApprovalAgain)
    assertTrue("nothing approved before Approve", transport.requestsTo(approve).isEmpty())
    // Drawn on a digest that's no longer the request's (planque added tools meanwhile): nothing is signed or sent.
    // The sheet's read of KIFF's words, waited for: `readProfileWords` reads them in the model's own scope, and Approve on words
    // not read yet signs nothing ("aren't read yet"), so a read still running on another thread made the approve below flaky.
    m.loadProfileWords("g1")
    assertNotNull(m.state.value.profileWordsFor(m.state.value.grants.single()))
    m.approveFromList("g1", "an-older-digest", again = true)
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertEquals(bot.tafs.app.model.VersionWords.OUT_OF_DATE_CARD, m.state.value.coachNotes[bot.tafs.app.model.ConnectWords.cardKey("g1")])
    // The digest the sheet drew: signed in again in place, once, and the sheet closes with no "connected now".
    m.approveFromList("g1", digestOf(profiledRequest), again = true)
    assertEquals(1, transport.requestsTo(approve).size)
    assertEquals(digestOf(profiledRequest), KiffClient.json.parseToJsonElement(String(transport.requestsTo(approve).single().body!!)).jsonObject["digest"]!!.jsonPrimitive.content)
    assertNull(m.state.value.listApproval)
    assertNull(m.state.value.connectedNow)
  }

  /** KIFF's words can't be read: Sign in again says why, and nothing is approved. */
  @Test fun signInAgainWhoseWordsCantBeReadApprovesNothing() = runTest {
    reads()
    val connected = """{"id":"g1","status":"connected","text":"Connect Stripe: refund a payment.","digest":"${digestOf(profiledRequest)}","request":$profiledRequest}"""
    transport.answer(grants, 200, """{"grants":[$connected]}""")
    transport.answer(words, 503, """{"error":"unavailable"}""")
    val m = model(FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"))
    m.refreshConnections()
    m.reconnect(m.state.value.grants.single())
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertEquals(m.state.value.profileWordsErrors["g1"], m.state.value.coachNotes["g1"])
    assertTrue(m.state.value.coachNotes["g1"]!!.startsWith("KIFF's words for this connection couldn't be read."))
  }

  /** A managed provider's connection isn't signed in again in place (planque's 409): it says how, and asks nothing. */
  @Test fun aProvidersConnectionSaysToDisconnectAndConnectAgainInsteadOfSigningIn() = runTest {
    reads()
    val managedRequest = """{"server":"mcp.composio.dev","agent":"refunds-1","connector":{"provider":"composio","toolkit":"stripe"},"tools":[{"tool":"list_charges","read_only":true}]}"""
    val managed = """{"id":"g9","status":"connected","vendor":"Stripe","text":"Connect Stripe.","digest":"${digestOf(managedRequest)}","request":$managedRequest}"""
    transport.answer(grants, 200, """{"grants":[$managed]}""")
    val m = model(FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g9&confirm=c0de"))
    m.refreshConnections()
    val g = m.state.value.grants.single()
    assertTrue(g.signsInThroughProvider)
    m.reconnect(g)
    assertTrue(transport.requestsTo("POST /v1/accounts/t_01/grants/g9/approve").isEmpty())
    assertEquals(
      "Stripe signs in through its connection provider. To sign in again, remove access and connect it again.",
      m.state.value.coachNotes["g9"],
    )
    // Signed out by the provider, it signs in again as any connection does: only a connected one is refused in place.
    assertFalse(g.copy(status = "needs_reconnect").signsInThroughProvider)
  }

  @Test fun aProfileChangedUnderTheSameConnectionIsReadAgainAndOnlyItsWordsAreApproved() = runTest {
    reads()
    // Tools added to a connection change its profile under the same grant id (planque merges the addition into it).
    val slackProfile = resource("slack-messages")
    val changedRequest = request.dropLast(1) + ""","profile":""" + slackProfile + "}"
    val changedGrant = """{"id":"g1","status":"pending","text":"Connect Stripe: refund a payment.","digest":"${digestOf(changedRequest)}","request":$changedRequest}"""
    transport.answer(grants, 200, """{"grants":[${profiledGrant()}]}""")
    transport.answer(words, 200, resource("stripe-refunds.expected"))
    transport.answer(words, 200, resource("slack-messages.expected"))
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("g1", "connected"))
    val m = model(FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"))
    m.refreshConnections()
    m.loadProfileWords("g1")
    assertTrue(m.state.value.profileWordsFor(m.state.value.grants.single()) != null)
    // The profile changes: the words read for the earlier one aren't this one's, and nothing can be approved with them.
    transport.answer(grants, 200, """{"grants":[$changedGrant]}""")
    m.refreshConnections()
    assertNull(m.state.value.profileWordsFor(m.state.value.grants.single()))
    val early = m.connect("a1", "g1", digestOf(changedRequest))
    assertTrue(early.toString(), early is AppModel.Connected.Failed)
    assertTrue(transport.requestsTo(approve).isEmpty())
    // Read again, for the profile as it is now.
    m.loadProfileWords("g1")
    assertEquals(2, transport.requestsTo(words).size)
    assertEquals(Jcs.canonical(slackProfile), Jcs.canonical(String(transport.requestsTo(words).last().body!!)))
    val result = m.connect("a1", "g1", digestOf(changedRequest))
    assertTrue(result.toString(), result is AppModel.Connected.Done)
    val signed = KiffClient.json.parseToJsonElement(String(transport.requestsTo(approve).single().body!!)).jsonObject.getValue("kiff_profile").jsonObject
    val expected = KiffClient.json.parseToJsonElement(resource("slack-messages.expected")).jsonObject
    assertEquals(expected["profile_sha256"], signed["profile_sha256"])
    // Read once per profile: asking again reads nothing more.
    m.loadProfileWords("g1")
    assertEquals(2, transport.requestsTo(words).size)
  }

  @Test fun aConnectionWithAProfileIsNeverApprovedBeforeItsWordsAreRead() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${profiledGrant()}]}""")
    val m = model()
    m.refreshConnections()
    val result = m.connect("a1", "g1", digestOf(profiledRequest))
    assertTrue(result.toString(), result is AppModel.Connected.Failed)
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
  }

  @Test fun wordsForAnotherProfileAreShownAsWrongAndNothingCanBeApproved() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${profiledGrant()}]}""")
    transport.answer(words, 200, resource("slack-messages.expected"))
    val m = model()
    m.refreshConnections()
    m.loadProfileWords("g1")
    assertTrue(m.state.value.profileWords.isEmpty())
    assertTrue(m.state.value.profileWordsErrors.getValue("g1").contains("Nothing was approved"))
    assertTrue(m.connect("a1", "g1", digestOf(profiledRequest)) is AppModel.Connected.Failed)
    assertTrue(transport.requestsTo(approve).isEmpty())
  }

  @Test fun aSignInPlanqueAlreadyHoldsConnectsOnApprovalWithNoVendorPage() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant(extra = ""","signed_in":true""")}]}""")
    transport.answer(approve, 200, """{"status":"connected"}""")
    val vendor = FakeSignIn()
    val m = model(vendor)
    m.refreshConnections()
    assertTrue(m.connect("a1", "g1", digest) is AppModel.Connected.Done)
    assertNull(vendor.opened)
    assertTrue(transport.requestsTo(confirm).isEmpty())
  }

  @Test fun signedInWithNoLinkConfirmsWithPlanquesCodeAndGoesOnNeverAFailure() = runTest {
    // The person's sign-in at the provider is already held: planque answers signed_in with a one-use code, no link.
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(approve, 200, """{"status":"signed_in","confirm":"code_once","confirm_by":"2026-10-28T09:15:00Z"}""")
    transport.answer(confirm, 200, grant("g1", "listed"))
    val vendor = FakeSignIn()
    val m = model(vendor)
    m.refreshConnections()
    val result = m.connect("a1", "g1", digest)
    assertTrue(result.toString(), result is AppModel.Connected.Done)
    // No second sign-in page, and the code planque gave is the one confirmed.
    assertNull(vendor.opened)
    val sent = KiffClient.json.parseToJsonElement(String(transport.requestsTo(confirm).single().body!!)).jsonObject
    assertEquals("code_once", sent.getValue("confirm").jsonPrimitive.content)
  }

  @Test fun termsThatChangedSinceTheyWereShownAreNotSignedAndAreShownAgain() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    val m = model()
    m.refreshConnections()
    assertEquals(AppModel.Connected.Stopped, m.connect("a1", "g1", "0".repeat(64)))
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertEquals("What you're asked to approve changed since it was shown. Read it again, then approve.", m.state.value.coachNotes["a1"])
    assertEquals(AppModel.Connected.Stopped, m.connect("a1", "g1", null))
  }

  @Test fun anOwnerWhoDoesNotConfirmApprovesNothing() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    val m = model()
    m.refreshConnections()
    auth.confirms = false
    assertEquals(AppModel.Connected.Stopped, m.connect("a1", "g1", digest))
    assertTrue(transport.requestsTo(approve).isEmpty())
    // The fingerprint is the approval key's, for KIFF's window: a refused one says so in the approval key's words.
    assertEquals(bot.tafs.app.signing.DeviceSigner.NOT_RECOGNIZED, m.state.value.coachNotes["a1"])
    assertNull(m.state.value.connecting)
  }

  // MARK: An API-key connection (Connect apps): the key is given on the sheet, with the same checks and confirmation

  private val key = "POST /v1/accounts/t_01/grants/g1/key"

  @Test fun aKeyIsConfirmedThenGivenToPlanqueOnceAndKeptNowhereHere() = runTest {
    windowsOpen()
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(key, 200, grant("g1", "connected"))
    val m = model()
    m.refreshConnections()
    assertTrue(m.giveKey("g1", digest, "  sk_test_4eC39H  "))
    assertEquals("confirmed with the approval key, never naming the agent id", listOf("Give mcp.stripe.com its key"), auth.asked)
    val sent = transport.requestsTo(key).single()
    assertEquals("the key, trimmed, in its header alone", "sk_test_4eC39H", sent.headers[PlanqueClient.VENDOR_KEY])
    val body = String(sent.body!!)
    assertFalse("never in the body", body.contains("sk_test_4eC39H"))
    val fields = KiffClient.json.parseToJsonElement(body).jsonObject
    assertEquals(digest, fields.getValue("digest").jsonPrimitive.content)
    val sum = MessageDigest.getInstance("SHA-256").digest("sk_test_4eC39H".toByteArray()).joinToString("") { "%02x".format(it) }
    assertEquals(sum, fields.getValue("key_sha256").jsonPrimitive.content)
    // Signed by this device, over the body, inside the window its one fingerprint opened: `key` is routine at planque.
    val parts = sent.headers.getValue("Planque-Device-Signature").split(",")
    assertEquals("w=$win", parts[2])
    val message = PlanqueClient.messageWindow("https://planque.kiff.dev", "t_01", "POST", "/v1/accounts/t_01/grants/g1/key", sent.body, parts[0].removePrefix("t="), win)
    assertTrue(verifies(signer.publicKeyDER, message, parts[1].removePrefix("v2=")))
    assertFalse("kept nowhere in the app's state", m.state.value.toString().contains("sk_test_4eC39H"))
    assertNull(m.state.value.connecting)
  }

  @Test fun anOwnerWhoDoesNotConfirmGivesNoKey() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    val m = model()
    m.refreshConnections()
    auth.confirms = false
    assertFalse(m.giveKey("g1", digest, "sk_test_4eC39H"))
    assertTrue(transport.requestsTo(key).isEmpty())
    assertEquals("Not done: it wasn't confirmed.", m.state.value.coachNotes[bot.tafs.app.model.ConnectWords.cardKey("g1")])
  }

  @Test fun aKeyForAConnectionWhoseWordsArentReadIsNeverGiven() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${profiledGrant()}]}""")
    val m = model()
    m.refreshConnections()
    assertFalse(m.giveKey("g1", digestOf(profiledRequest), "sk_test_4eC39H"))
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo(key).isEmpty())
  }

  @Test fun aKeyForWhatTheOwnerWasntShownIsNeverGiven() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    val m = model()
    m.refreshConnections()
    assertFalse(m.giveKey("g1", "an-older-digest", "sk_test_4eC39H"))
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo(key).isEmpty())
  }

  @Test fun aRequestWhoseDigestIsNotItsHashIsNeverApproved() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant(digest = "0".repeat(64))}]}""")
    val m = model()
    m.refreshConnections()
    val result = m.connect("a1", "g1", "0".repeat(64))
    assertEquals(AppModel.Connected.Failed("This request doesn't match what it asks for. Nothing was approved."), result)
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
  }

  @Test fun aVendorPageClosedBeforeTheSignInEndsLeavesNothingConnected() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth"}""")
    val m = model(FakeSignIn(back = null))
    m.refreshConnections()
    assertEquals(AppModel.Connected.Failed("The sign-in was closed. Nothing was connected."), m.connect("a1", "g1", digest))
    assertTrue(transport.requestsTo(confirm).isEmpty())
    assertNull(m.state.value.connecting)
  }

  @Test fun aSignInThatComesBackForAnotherGrantOrAccountIsNeverConfirmed() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth"}""")
    for (back in listOf("tafs://planque/signed-in?tenant=t_01&grant=g_other&confirm=c", "tafs://planque/signed-in?tenant=t_other&grant=g1&confirm=c", "tafs://planque/signed-in?tenant=t_01&grant=g1")) {
      val m = model(FakeSignIn(back = back))
      m.refreshConnections()
      val result = m.connect("a1", "g1", digest)
      assertTrue(back, result is AppModel.Connected.Failed && result.why.contains("without its confirmation code"))
    }
    assertTrue(transport.requestsTo(confirm).isEmpty())
  }

  @Test fun planqueRefusingTheApprovalIsToldInItsWords() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(approve, 409, """{"error":"this request was already approved"}""")
    val m = model()
    m.refreshConnections()
    assertEquals(AppModel.Connected.Failed("Not connected. " + bot.tafs.app.model.ErrorWords.CHANGED, "Not connected: this request was already approved"), m.connect("a1", "g1", digest))
  }

  @Test fun aGrantItsVendorSignedOutIsSignedInAgainNotRefused() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant(status = "needs_reconnect", extra = ""","status_words":"Signed out by Stripe · sign in again"""")}]}""")
    transport.answer(approve, 409, """{"error":"stop here"}""")
    val m = model()
    m.refreshConnections()
    val g = m.state.value.grants.single()
    assertTrue(g.needsReconnect)
    assertEquals("Signed out by Stripe · sign in again", g.statusWords)
    // It goes to planque's approve, as a new grant does, rather than stopping at "This connection is needs reconnect".
    m.connect("a1", "g1", digest)
    assertEquals(1, transport.requestsTo(approve).size)
  }

  private val twoTafs =
    """{"tafs":[{"id":"taf_2","name":"Bills","kiff_agent":"bills-1","color":2,"state":"idle","card":{"ids":["c2"],"active":true}},
        {"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}"""

  @Test fun aTafWhoseConnectionItsVendorSignedOutWaitsOnTheOwnerInPlanquesWords() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, twoTafs)
    transport.answer(grants, 200, """{"grants":[${grant(status = "needs_reconnect", extra = ""","status_words":"Signed out by Stripe · sign in again"""")}]}""")
    val m = model()
    m.refresh()
    // Read on the refresh itself, with no Coach and no taf page open.
    assertEquals("refunds-1", m.state.value.signedOut("refunds-1")?.request?.agent)
    assertEquals(setOf("refunds-1"), m.state.value.waitingOnOwner)
    // It goes to the top, as a held call does, and its row reads planque's words.
    assertEquals("refunds-1", m.state.value.listedTafs.first().id)
    assertEquals("Signed out by Stripe · sign in again", bot.tafs.app.model.ConnectionWords.signedOut(m.state.value.signedOut("refunds-1")!!))
    // It's still the taf's connection on its page, to sign in again.
    assertEquals(listOf("g1"), m.state.value.connections("refunds-1").map { it.id })
  }

  /**
   * With no words from planque yet, the app's own plain line, true whoever signed it out: never "by {vendor}", which isn't true
   * when planque signed it out because the connection whose sign-in it used was removed. planque's `reason` is never read for it.
   */
  @Test fun aSignedOutConnectionWithNoWordsYetSaysSoInTheAppsWords() {
    fun signedOut(reason: String?) = bot.tafs.app.model.ConnectionWords.signedOut(
      KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>(grant(status = "needs_reconnect", extra = reason?.let { ""","reason":"$it"""" } ?: "")),
    )
    assertEquals("Signed out · sign in again", signedOut(null))
    assertEquals("Signed out · sign in again", signedOut("the connection whose sign-in it used was disconnected"))
  }

  @Test fun anyLiveUpdateReadsPlanquesGrantsAgain() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, twoTafs)
    transport.answer(grants, 200, """{"grants":[${grant(status = "connected")}]}""")
    val m = model()
    m.refresh()
    transport.answer(grants, 200, """{"grants":[${grant(status = "needs_reconnect")}]}""")
    val before = transport.requestsTo(grants).size
    m.readChange("knock", "taf_1")
    assertEquals(before + 1, transport.requestsTo(grants).size)
    assertEquals(setOf("refunds-1"), m.state.value.waitingOnOwner)
  }

  @Test fun aPhonePlanqueDoesNotKnowCannotApproveAndSaysWhereToStart() = runTest {
    reads()
    val m = model()
    val before = transport.requests.count { it.url.contains("planque") }
    val result = m.connect("a1", "g1", digest)
    assertTrue(result is AppModel.Connected.Failed && result.why.contains("Start from tafs on an iPhone"))
    // The approval asks planque nothing: only the refresh read its grants.
    assertEquals(before, transport.requests.count { it.url.contains("planque") })
  }

  private val draft = """{"id":"dr_1","agent_id":"refunds-1","status":"draft","version":"v3","cards":[{"grants":[{"action":"create_refund_repg","title":"Refund a payment"}],"lines":["Refund a payment"]}]}"""

  @Test fun theCardsOverAConnectedToolAreConfirmedInKiffByTheApprovalKeyOnTheDraftShown() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant(status = "connected")}]}""")
    transport.answer("GET /v1/me/agent-drafts/dr_1", 200, draft)
    transport.answer("POST /v1/me/agent-drafts/dr_1/confirm", 200, draft.replace("draft", "confirmed"))
    val m = model()
    m.refreshConnections()
    assertTrue(m.connect("a1", "g1", digest, "dr_1", "v3") is AppModel.Connected.Done)
    assertEquals(listOf("Give refunds-1 its Card"), auth.asked)
    val sent = transport.requestsTo("POST /v1/me/agent-drafts/dr_1/confirm").single()
    assertEquals("v3", KiffClient.json.parseToJsonElement(String(sent.body!!)).jsonObject.getValue("version").jsonPrimitive.content)
    val parts = sent.headers.getValue("KIFF-Device-Signature").split(",")
    val message = KiffClient.requestMessage("t_01", "POST", "/v1/me/agent-drafts/dr_1/confirm", sent.body, parts[0].removePrefix("t="))
    assertTrue("it issues Cards: the approval key signs it", verifies(signer.approvalPublicKeyDER, message, parts[1].removePrefix("v1=")))
    assertTrue("planque is not asked to approve a connection that is connected", transport.requestsTo(approve).isEmpty())
  }

  // The owner's phone, 16 Nov: a draft read KIFF didn't answer left the card on "Reading KIFF's words…" with Approve waiting,
  // because the failure was dropped. Now it says why, and Try again reads it.
  @Test fun aDraftKiffDidntGiveSaysWhyAndTryAgainReadsIt() = runTest {
    reads()
    transport.answer("GET /v1/me/agent-drafts/dr_1", 500, """{"error":"internal"}""")
    transport.answer("GET /v1/me/agent-drafts/dr_1", 200, draft)
    val m = model()
    m.loadDraft("dr_1")
    assertNull(m.state.value.setupDrafts["dr_1"])
    assertTrue(m.state.value.draftErrors.getValue("dr_1").startsWith("KIFF's draft of this Card couldn't be read."))
    m.loadDraft("dr_1")
    assertEquals("v3", m.state.value.setupDrafts.getValue("dr_1").version)
    assertNull("a read that worked clears why", m.state.value.draftErrors["dr_1"])
  }

  // A door Card opens `irreversible`. Only KIFF's lines word that; without them the app's own would read as a Card that opens
  // nothing, so Coach's card is refused before it's drawn, and Approve keeps waiting (it needs the draft).
  @Test fun aCoachCardThatOpensACategoryWithoutKiffsLinesIsRefusedBeforeItsDrawn() = runTest {
    reads()
    val opens = """{"id":"dr_1","agent_id":"a1","status":"draft","version":"v3","label":"Desk",
      "cards":[{"grants":[{"action":"door_send_d1","title":"Send an email","opens":[{"class":"irreversible"}]}]LINES}]}"""
    transport.answer("GET /v1/me/agent-drafts/dr_1", 200, opens.replace("LINES", ""))
    transport.answer("GET /v1/me/agent-drafts/dr_1", 200, opens.replace("LINES", ""","lines":["Send an email","May do what can't be undone"]"""))
    val m = model()
    m.loadDraft("dr_1")
    assertNull(m.state.value.setupDrafts["dr_1"])
    assertEquals(
      "KIFF's draft of this Card couldn't be read. KIFF's words for this Card are missing, so it can't be approved. Nothing was approved.",
      m.state.value.draftErrors["dr_1"],
    )
    m.loadDraft("dr_1")
    assertEquals(listOf(listOf("Send an email", "May do what can't be undone")), m.state.value.setupDrafts.getValue("dr_1").cardLines)
    assertNull(m.state.value.draftErrors["dr_1"])
  }

  @Test fun aDraftThatChangedSinceItWasShownIsNotConfirmed() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant(status = "connected")}]}""")
    transport.answer("GET /v1/me/agent-drafts/dr_1", 200, draft.replace("v3", "v4"))
    val m = model()
    m.refreshConnections()
    assertEquals(AppModel.Connected.Stopped, m.connect("a1", "g1", digest, "dr_1", "v3"))
    assertEquals("v4", m.state.value.setupDrafts["dr_1"]!!.version)
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts/dr_1/confirm").isEmpty())
  }

  @Test fun aDraftKiffAlreadyConfirmedIsAlreadyApprovedAndSignsNothing() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant(status = "connected")}]}""")
    transport.answer("GET /v1/me/agent-drafts/dr_1", 200, draft.replace("\"draft\"", "\"confirmed\""))
    val m = model()
    m.refreshConnections()
    assertTrue(m.connect("a1", "g1", digest, "dr_1", "v3") is AppModel.Connected.AlreadyApproved)
    assertTrue(auth.asked.isEmpty())
  }

  @Test fun kiffRefusingTheCardsIsToldAndNothingIsClaimedDone() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant(status = "connected")}]}""")
    transport.answer("GET /v1/me/agent-drafts/dr_1", 200, draft)
    transport.answer("POST /v1/me/agent-drafts/dr_1/confirm", 409, """{"error":"a Card moved on","reason":"card_revised"}""")
    val m = model()
    m.refreshConnections()
    assertEquals(AppModel.Connected.Failed("KIFF didn't issue the taf's Cards. " + bot.tafs.app.model.ErrorWords.CHANGED, "KIFF didn't issue the taf's Cards: a Card moved on"), m.connect("a1", "g1", digest, "dr_1", "v3"))
  }

  @Test fun aSecondApprovalWaitsForTheOneGoingThrough() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    val m = model()
    m.refreshConnections()
    val field = AppModel::class.java.getDeclaredField("_state").apply { isAccessible = true }
    @Suppress("UNCHECKED_CAST")
    val flow = field.get(m) as kotlinx.coroutines.flow.MutableStateFlow<bot.tafs.app.app.AppState>
    flow.value = flow.value.copy(connecting = "g_other")
    assertEquals(AppModel.Connected.Stopped, m.connect("a1", "g1", digest))
    assertEquals("Another approval is going through. Approve this one once it's done.", m.state.value.coachNotes["a1"])
    assertTrue(auth.asked.isEmpty())
  }

  // MARK: Telling Coach

  private val approvalCard = """{"type":"approval","id":"a1","grant":"g1","service":"mcp.stripe.com","title":"Connect Stripe"}"""

  private suspend fun coachWithCard(m: AppModel) {
    transport.answer("GET /v1/setup", 200, """{"setup":{"id":"setup_1","name":"Coach"}}""")
    transport.answer(
      "GET /v1/tafs/setup_1/conversation", 200,
      """{"messages":[],"components":[{"at":"2026-10-28T08:00:00Z","session":"s1","run":"r1","component":$approvalCard}]}""",
    )
    transport.answer("POST /v1/tafs/setup_1/messages", 200, """{"session":"s1","new_session":false}""")
    m.loadCoach()
    m.loadChat(COACH_CHAT)
  }

  private val answerRoute = "POST /v1/tafs/setup_1/components/a1/answer"

  @Test fun coachsThreadIsReadWithThisPhonesProofAndTheStepsItSignsSoCardsSayWhatTheySign() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    val m = model()
    coachWithCard(m)
    val read = transport.requests.last { it.method == "GET" && it.url.contains("/v1/tafs/setup_1/conversation") }
    assertTrue(read.url, java.net.URI(read.url).rawQuery.split("&").contains("can=tools_and_cards,key_and_cards,signs"))
    assertTrue(read.headers.getValue("Planque-Device-Signature").contains(",d=dev_1"))
    assertTrue("a read asks for no fingerprint", auth.asked.isEmpty())
  }

  @Test fun readingCoachsThreadReadsWhatItsApprovalsNeed() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    val m = model()
    coachWithCard(m)
    assertEquals(listOf("g1"), m.state.value.grants.map { it.id })
    assertTrue(m.state.value.planqueReady)
  }

  private val askRoute = "POST /v1/tafs/setup_1/components/a1/approval"
  private val reportRoute = "POST /v1/tafs/setup_1/components/a1/approval/ask_1"

  /** tafs cloud asks for one signature: the connection, with the approve body as it built it (its words, not the phone's). */
  private fun signConnect(profile: String = "") = """{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"tafs.connect.v1|t_01|g1|$digest","reason":"Connect Stripe to Refunds",""" +
    """"planque":{"grant":"g1","body":{"digest":"$digest"$profile}}}}"""

  private fun bodyOf(request: bot.tafs.app.kiff.HttpRequest) = KiffClient.json.parseToJsonElement(String(request.body!!)).jsonObject

  @Test fun aKiffProfileTheCardNeverShowedIsNeverSigned() = runTest {
    reads()
    // The grant has no profile, so the card showed no KIFF words: a body that carries their digests isn't what was shown.
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    val profile = ""","kiff_profile":{"profile_sha256":"${"ab".repeat(32)}","words_sha256":"${"cd".repeat(32)}"}"""
    transport.answer(askRoute, 200, signConnect(profile))
    val m = model(FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"))
    coachWithCard(m)
    m.approveCoach(approvalComponent(), digest, null)
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertEquals(bot.tafs.app.model.CoachWords.ASK_NOT_THIS_CARDS, m.state.value.coachNotes["a1"])
  }

  @Test fun approveAsksTafsCloudSignsOnlyWhatItNamesAndReportsBackSigned() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnect(""))
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("g1", "connected"))
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    val m = model(FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"))
    coachWithCard(m)
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[]}""")
    m.approveCoach(approvalComponent(), digest, null)
    // tafs cloud was asked first, as this phone: what the card showed, and the read proof for planque.
    val ask = transport.requestsTo(askRoute).single()
    assertEquals("g1", bodyOf(ask).getValue("grant").jsonPrimitive.content)
    assertEquals(digest, bodyOf(ask).getValue("shown_digest").jsonPrimitive.content)
    assertTrue(ask.headers.getValue("Planque-Device-Signature").startsWith("t="))
    // One prompt, in tafs cloud's words; planque gets the body tafs cloud built, which is the one the card showed.
    assertEquals(listOf("Connect Stripe to Refunds"), auth.asked)
    val sent = bodyOf(transport.requestsTo(approve).single())
    assertEquals(digest, sent.getValue("digest").jsonPrimitive.content)
    assertNull("no KIFF words were shown", sent["kiff_profile"])
    assertEquals("c0de", bodyOf(transport.requestsTo(confirm).single()).getValue("confirm").jsonPrimitive.content)
    // The report: what came of it, signed as a setup call by this phone's key over exactly this request. Never an answer.
    val report = transport.requestsTo(reportRoute).single()
    // Its own read proof: the approval's was spent by tafs cloud's first read, and planque takes each signed request once.
    assertNotEquals(ask.headers.getValue("Planque-Device-Signature"), report.headers.getValue("Planque-Device-Signature"))
    assertEquals("connected", bodyOf(report).getValue("result").jsonPrimitive.content)
    assertNull(bodyOf(report)["answer"])
    val parts = report.headers.getValue("KIFF-Device-Signature").split(",")
    val message = KiffClient.requestMessage("t_01", "POST", "/v1/tafs/setup_1/components/a1/approval/ask_1", report.body!!, parts[0].removePrefix("t="))
    assertTrue(verifies(signer.publicKeyDER, message, parts[1].removePrefix("v1=")))
    assertTrue("the phone never answers the card itself", transport.requestsTo(answerRoute).isEmpty())
    assertNull(m.state.value.coachNotes["a1"])
    assertNull("the signer a confirmed step set is gone", m.state.value.connecting)
  }

  /**
   * tafs cloud refuses the signed report with its own `window_required` (the window ended before the report): the phone signs
   * nothing again and sends no second report. The card says the answer didn't go through and Coach's thread is read again, so
   * the owner taps Approve again: `phone: "approve_again"` in contracts/flows/approval.json.
   */
  @Test fun afterTafsCloudsWindowRequiredTheOwnerApprovesAgainAndNothingIsSignedAgain() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnect(""))
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("g1", "connected"))
    transport.answer(reportRoute, 403, """{"error":"Your approval window has ended.","code":"window_required"}""")
    val m = model(FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"))
    coachWithCard(m)
    val thread = "GET /v1/tafs/setup_1/conversation"
    transport.answer(thread, 200, """{"messages":[],"components":[]}""")
    val readsBefore = transport.requestsTo(thread).size
    m.approveCoach(approvalComponent(), digest, null)
    assertEquals("one fingerprint, never a second", listOf("Connect Stripe to Refunds"), auth.asked)
    assertEquals("one report, never sent again", 1, transport.requestsTo(reportRoute).size)
    assertTrue("the phone never answers the card itself", transport.requestsTo(answerRoute).isEmpty())
    val note = m.state.value.coachNotes["a1"]
    assertNotNull("the card says the answer didn't go through", note)
    assertTrue(note!!, note.contains("Your approval window has ended."))
    assertTrue("Coach's thread is read again", transport.requestsTo(thread).size > readsBefore)
  }

  // planque's re-ask of Setup's reads on the connected grant, as tafs cloud's connect step at the re-ask's digest (docs/android-app.md).
  private val askDigest = "sha256:" + "ef".repeat(32)
  private val reaskGrant get() = grant("g1", "connected", extra = ""","setup_reads_ask":{"tools":["list_charges","other_list"],"digest":"$askDigest"}""")
  private val previewRoute = "GET /v1/me/setup-reads/preview"
  private val reaskCard =
    """{"id":"setup-reads-g1","lines":["Other list: reads, as you set it","List charges: reads"],"grants":[{"action":"other_list","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"kind_choices":["read","irreversible","delete"]},{"action":"list_charges","tool_class":"read","kind_choices":["read","irreversible","delete"]}]}"""
  private fun signReask(key: String = "critical") = """{"outcome":"sign","ask":{"id":"ask_1","step":"connect","key":"$key","message":"tafs.connect.v1|t_01|g1|$askDigest","reason":"Let Setup read Stripe again",""" +
    """"planque":{"grant":"g1","body":{"digest":"$askDigest"}}}}"""

  private suspend fun reaskModel(): AppModel {
    reads()
    transport.answer(grants, 200, """{"grants":[$reaskGrant]}""")
    transport.answer(previewRoute, 200, reaskCard)
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[]}""")
    m.readReask(KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>(reaskGrant))
    return m
  }

  /**
   * The re-ask card's Approve goes the card's way, through tafs cloud: asked with the re-ask's digest and no draft, and planque's
   * approve is the digest alone, signed v1 by the approval key behind exactly one fingerprint, even where tafs cloud's hint says a tap.
   */
  @Test fun aReaskCardIsApprovedThroughTafsCloudByTheApprovalKeyBehindOneFingerprint() = runTest {
    transport.answer(askRoute, 200, signReask("window"))
    transport.answer(approve, 200, reaskGrant.replace(""","setup_reads_ask":{"tools":["list_charges","other_list"],"digest":"$askDigest"}""", ""))
    val m = reaskModel()
    m.approveCoach(approvalComponent(), askDigest, null)
    val ask = bodyOf(transport.requestsTo(askRoute).single())
    assertEquals(askDigest, ask.getValue("shown_digest").jsonPrimitive.content)
    assertNull("no draft", ask["shown_draft"])
    val sent = transport.requestsTo(approve).single()
    assertEquals(setOf("digest"), bodyOf(sent).keys)
    assertEquals(askDigest, bodyOf(sent).getValue("digest").jsonPrimitive.content)
    val parts = sent.headers.getValue("Planque-Device-Signature").split(",")
    assertTrue(parts.toString(), parts[1].startsWith("v1=") && parts.none { it.startsWith("w=") })
    val message = PlanqueClient.message("https://planque.kiff.dev", "t_01", "POST", "/v1/accounts/t_01/grants/g1/approve", sent.body!!, parts[0].removePrefix("t="))
    assertTrue("the approval key signs it", verifies(signer.approvalPublicKeyDER, message, parts[1].removePrefix("v1=")))
    assertEquals("one fingerprint", 1, auth.fingerprints.size)
    assertEquals("no window opened", 0, transport.requestsTo("POST /v1/me/window").size)
    // The report to tafs cloud, as its check reads it: this phone's device key, a v1 over exactly this request, never a window's
    // tap, and "connected" as what came of it. It grants nothing: tafs cloud says "approved" only on KIFF's re-issued Card.
    val report = transport.requestsTo(reportRoute).single()
    assertEquals("connected", bodyOf(report).getValue("result").jsonPrimitive.content)
    val reportParts = report.headers.getValue("KIFF-Device-Signature").split(",")
    assertTrue(reportParts.toString(), reportParts[1].startsWith("v1=") && reportParts.none { it.startsWith("w=") })
    val reportMessage = KiffClient.requestMessage("t_01", "POST", "/v1/tafs/setup_1/components/a1/approval/ask_1", report.body!!, reportParts[0].removePrefix("t="))
    assertTrue("the device key signs the report", verifies(signer.publicKeyDER, reportMessage, reportParts[1].removePrefix("v1=")))
    assertEquals("still one fingerprint, none for the report", 1, auth.fingerprints.size)
  }

  /** "It only reads", said on the re-ask card: planque's approve carries the kinds and KIFF's kinds_said, still by the approval key. */
  @Test fun aReaskCardsPickGoesInPlanquesApproveSignedByTheApprovalKey() = runTest {
    transport.answer(askRoute, 200, signReask())
    transport.answer(approve, 200, reaskGrant)
    val m = reaskModel()
    val base = m.reaskCards.value.getValue("g1")
    val key = bot.tafs.app.model.ToolKinds.pickKey(base)
    transport.answer(previewRoute, 200, reaskCard.dropLast(1) + ""","kinds_said":"sha256:said"}""")
    m.pickKind(key, bot.tafs.app.model.ToolKinds.rows(base.cards.orEmpty()), "other_list", bot.tafs.app.model.ToolKind.read)
    m.readKindPreview(key)
    m.approveCoach(approvalComponent(), askDigest, null)
    val sent = transport.requestsTo(approve).single()
    val body = bodyOf(sent)
    assertEquals("read", body.getValue("kinds").jsonObject.getValue("other_list").jsonPrimitive.content)
    assertEquals("sha256:said", body.getValue("kinds_said").jsonObject.getValue("setup-reads-g1").jsonPrimitive.content)
    val parts = sent.headers.getValue("Planque-Device-Signature").split(",")
    val message = PlanqueClient.message("https://planque.kiff.dev", "t_01", "POST", "/v1/accounts/t_01/grants/g1/approve", sent.body!!, parts[0].removePrefix("t="))
    assertTrue(verifies(signer.approvalPublicKeyDER, message, parts[1].removePrefix("v1=")))
    assertFalse("never the device key", verifies(signer.publicKeyDER, message, parts[1].removePrefix("v1=")))
  }

  /** A debug phone's one key, with no approval key: as SigningTest's. */
  private class OneKey(private val keys: bot.tafs.app.signing.SoftwareKeys = bot.tafs.app.signing.SoftwareKeys()) : bot.tafs.app.signing.SigningKeys {
    override val publicKeyDER get() = keys.publicKeyDER
    override val approvalPublicKeyDER get() = ByteArray(0)
    override fun sign(message: ByteArray) = keys.sign(message)
    override fun approvalSignature(): java.security.Signature = throw bot.tafs.app.signing.SignerException(bot.tafs.app.signing.DeviceSigner.NO_FINGERPRINT)
  }

  /** The card path on a debug phone with no lock and no approval key: tafs cloud's connect step is never signed with its one key. */
  @Test fun aDebugPhoneWithNoApprovalKeySignsNoReaskOnTheCard() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[$reaskGrant]}""")
    transport.answer(previewRoute, 200, reaskCard)
    transport.answer(askRoute, 200, signReask())
    transport.answer(approve, 200, reaskGrant)
    val m = model(signer = bot.tafs.app.signing.DeviceSigner(OneKey(), FakeAuthenticator(available = false), demoWithoutLock = true))
    coachWithCard(m)
    m.readReask(KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>(reaskGrant))
    m.approveCoach(approvalComponent(), askDigest, null)
    assertTrue("the ask reached tafs cloud", transport.requestsTo(askRoute).isNotEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
  }

  /** A re-ask whose Setup read Card isn't read signs nothing: the card says it's out of date. */
  @Test fun aReaskCardWithItsCardUnreadSignsNothing() = runTest {
    transport.answer(askRoute, 200, signReask())
    reads()
    transport.answer(grants, 200, """{"grants":[$reaskGrant]}""")
    val m = model()
    coachWithCard(m)
    m.approveCoach(approvalComponent(), askDigest, null)
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(auth.fingerprints.isEmpty())
  }

  /**
   * A grant for the owner's own Chrome, asked by tafs cloud: the one fingerprint signs its sites with the approval key, and planque
   * gets tafs cloud's body with this phone's `chrome_sites_sig` added; a window's tap never stands in for it.
   */
  @Test fun aGrantForTheOwnersChromeIsApprovedWithItsSitesSignedUnderTheOneFingerprint() = runTest {
    request = request.dropLast(1) + ""","browser":{"driver":"extension","chrome":"chr_01HZX5","sites":["shop.example","paypal.com"]}}"""
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnect(""))
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("g1", "connected"))
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    val m = model(FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"))
    coachWithCard(m)
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[]}""")
    m.approveCoach(approvalComponent(), digest, null)
    assertEquals("one fingerprint, the approval key's", listOf("Connect Stripe to Refunds"), auth.fingerprints)
    val sent = bodyOf(transport.requestsTo(approve).single())
    assertEquals(digest, sent.getValue("digest").jsonPrimitive.content)
    val raw = bot.tafs.app.kiff.ChromePairing.base64UrlDecoded(sent.getValue("chrome_sites_sig").jsonPrimitive.content)!!
    val signed = bot.tafs.app.kiff.ChromePairing.sitesBytes("chr_01HZX5", "g1", listOf("shop.example", "paypal.com"))
    val approvalKey = java.security.KeyFactory.getInstance("EC").generatePublic(java.security.spec.X509EncodedKeySpec(signer.approvalPublicKeyDER))
    assertTrue(java.security.Signature.getInstance("SHA256withECDSAinP1363Format").run { initVerify(approvalKey); update(signed); verify(raw) })
    assertTrue(transport.requestsTo("POST /v1/me/window").isEmpty())
  }

  /** The refused case in Coach's step: a grant for the owner's Chrome that names no sites is never signed, and nothing is approved. */
  @Test fun aGrantForTheOwnersChromeWithNoSitesIsNeverSignedInCoachsStep() = runTest {
    request = request.dropLast(1) + ""","browser":{"driver":"extension","chrome":"chr_01HZX5","sites":[]}}"""
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnect(""))
    val m = model(FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"))
    coachWithCard(m)
    m.approveCoach(approvalComponent(), digest, null)
    assertTrue(auth.asked.isEmpty())
    assertTrue(auth.fingerprints.isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
  }

  // The Connect apps sheet's watch runs the approval again with no tap: only for a grant planque holds signed in or connected, whose
  // answer is a confirm code and no page. A grant only listed may hold no sign-in, and its approval would open a vendor's page
  // unasked. With no approval to run again, the watch opens nothing; Open again, a tap, still opens the same page.
  // The rerun's own approval, answered with a page after all (the sign-in planque held lapsed): it opens nothing and stops, for
  // the person's tap. Used once: the next approval, a tap, opens the page.
  @Test fun anApprovalRunAgainWithNoTapNeverOpensAPageEvenWhenPlanqueAnswersWithOne() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=2"}""")
    transport.answer(confirm, 200, grant("g1", "connected"))
    val vendor = FakeSignIn(back = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de")
    val m = model(vendor)
    m.refreshConnections()
    m.barPageFor("g1")
    val stopped = m.connect("a1", "g1", digest)
    assertTrue(stopped.toString(), stopped is AppModel.Connected.Stopped)
    assertNull(vendor.opened)
    val tapped = m.connect("a1", "g1", digest)
    assertTrue(tapped.toString(), tapped is AppModel.Connected.Done)
    assertEquals("https://mcp.stripe.com/oauth?x=2", vendor.opened)
  }

  @Test fun theListsWatchNeverOpensAVendorsPageWithNoTap() = runTest {
    reads()
    var reopened = 0
    val signIn = object : bot.tafs.app.kiff.VendorSignIn {
      override suspend fun signIn(url: String): String = kotlinx.coroutines.awaitCancellation()
      override fun reopen() { reopened++ }
    }
    val m = model(signIn, scope = backgroundScope)
    fun held(json: String) = m.listSignInHeld(bot.tafs.app.kiff.KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>(json))
    assertFalse(held(grant("g1", "listed")))
    assertFalse(held(grant("g1", "approved")))
    assertTrue(held(grant("g1", "connected")))
    assertTrue(held(grant("g1", "approved", extra = ""","signed_in":true""")))
    // Sign in again on a connection already held: it reads held from the first look, so the watch never runs it again.
    val connected = bot.tafs.app.kiff.KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>(grant("g1", "connected"))
    assertFalse(m.listWatchReruns(heldAtStart = true, now = connected))
    assertTrue(m.listWatchReruns(heldAtStart = false, now = connected))
    m.reopenSignIn(auto = true)
    assertEquals(0, reopened)
    m.reopenSignIn()
    assertEquals(1, reopened)
  }

  // Open again on an approval card (tafs cloud's asked call): the page given up is reported to no one, and the card's approval
  // runs again, asking tafs cloud once more; planque, holding the sign-in, answers signed_in, and that is what's reported.
  @Test fun openAgainOnAnApprovalCardReportsOnlyTheApprovalThatRanAgain() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnect())
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    transport.answer(approve, 200, """{"status":"signed_in","confirm":"c0de"}""")
    transport.answer(confirm, 200, grant("g1", "connected"))
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    var waiting = kotlinx.coroutines.CompletableDeferred<String>()
    val signIn = object : bot.tafs.app.kiff.VendorSignIn {
      override suspend fun signIn(url: String): String { waiting = kotlinx.coroutines.CompletableDeferred(); return waiting.await() }
      override fun replace() { waiting.completeExceptionally(bot.tafs.app.kiff.VendorSignInReplaced()) }
    }
    val m = model(signIn, scope = backgroundScope)
    coachWithCard(m)
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[]}""")
    m.startApproval(approvalComponent(), digest, null)
    runCurrent()
    assertEquals(1, transport.requestsTo(approve).size)
    assertTrue(transport.requestsTo(reportRoute).isEmpty())
    m.reopenSignIn()
    repeat(20) { advanceTimeBy(100); runCurrent() }
    assertEquals(2, transport.requestsTo(askRoute).size)
    assertEquals(2, transport.requestsTo(approve).size)
    assertEquals("c0de", bodyOf(transport.requestsTo(confirm).single()).getValue("confirm").jsonPrimitive.content)
    assertEquals("connected", bodyOf(transport.requestsTo(reportRoute).single()).getValue("result").jsonPrimitive.content)
    assertNull(m.state.value.coachNotes["a1"])
    assertNull(m.state.value.connecting)
  }

  @Test fun whatTafsCloudAnsweredItselfIsOnlyShownAndNothingIsSigned() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant(status = "connected")}]}""")
    transport.answer(askRoute, 200, """{"outcome":"answered","answer":"already approved: Stripe is connected and its Card is confirmed","note":"Already approved","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3")
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts/dr_1/confirm").isEmpty())
    assertTrue(transport.requestsTo(answerRoute).isEmpty())
    // The card's line is tafs cloud's, as sent.
    assertEquals("Already approved", m.state.value.coachNotes["a1"])
    assertEquals("dr_1", bodyOf(transport.requestsTo(askRoute).single()).getValue("draft").jsonPrimitive.content)
    assertEquals("v3", bodyOf(transport.requestsTo(askRoute).single()).getValue("shown_draft").jsonPrimitive.content)
  }

  @Test fun aFailureTafsCloudDecidedIsShownInItsWords() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant(status = "connected")}]}""")
    transport.answer(askRoute, 200, """{"outcome":"answered","answer":"failed: mcp.stripe.com is already connected; nothing new to approve","note":"Nothing new to approve.","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    m.approveCoach(approvalComponent(), digest, null)
    assertTrue(auth.asked.isEmpty())
    assertEquals("Nothing new to approve.", m.state.value.coachNotes["a1"])
    assertTrue(transport.requestsTo(answerRoute).isEmpty())
  }

  @Test fun anOutOfDateCardIsReadAgainAndNothingIsSignedOrTold() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, """{"outcome":"read_again","note":"What you're asked to approve changed since it was shown. Read it again, then approve."}""")
    val m = model()
    coachWithCard(m)
    val before = transport.requestsTo(grants).size
    m.approveCoach(approvalComponent(), "old", null)
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(transport.requestsTo(answerRoute).isEmpty())
    assertEquals("What you're asked to approve changed since it was shown. Read it again, then approve.", m.state.value.coachNotes["a1"])
    assertTrue("the grants are read again", transport.requestsTo(grants).size > before)
  }

  @Test fun aSignatureNotConfirmedReportsNothing() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnect())
    val m = model()
    coachWithCard(m)
    auth.confirms = false
    m.approveCoach(approvalComponent(), digest, null)
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(transport.requestsTo(reportRoute).isEmpty())
    assertTrue(transport.requestsTo(answerRoute).isEmpty())
    assertEquals("Not done: it wasn't confirmed.", m.state.value.coachNotes["a1"])
    assertNull(m.state.value.connecting)
  }

  @Test fun aClosedSignInIsReportedAsThatAndTheCardShowsTafsCloudsNote() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnect())
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"failed: The sign-in was closed. Nothing was connected.","note":"The sign-in was closed. Nothing was connected.","session":"s1","run":"r1"}""")
    val m = model(FakeSignIn(back = null))
    coachWithCard(m)
    m.approveCoach(approvalComponent(), digest, null)
    assertEquals("sign_in_closed", bodyOf(transport.requestsTo(reportRoute).single()).getValue("result").jsonPrimitive.content)
    assertEquals("The sign-in was closed. Nothing was connected.", m.state.value.coachNotes["a1"])
    assertTrue(transport.requestsTo(answerRoute).isEmpty())
  }

  @Test fun aHeldSignInIsConfirmedBeforeTheReportAndASignInNotConfirmedYetShowsTafsCloudsLine() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnect())
    transport.answer(approve, 200, """{"status":"signed_in","confirm":"code_once","confirm_by":"2026-10-28T09:15:00Z"}""")
    transport.answer(confirm, 200, grant("g1", "listed"))
    // tafs cloud still reads it as not confirmed: its own line, never "Your answer didn't reach Coach".
    transport.answer(reportRoute, 409, """{"error":"Confirm the sign-in on this phone first.","code":"sign_in_not_confirmed"}""")
    val vendor = FakeSignIn()
    val m = model(vendor)
    coachWithCard(m)
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[]}""")
    m.approveCoach(approvalComponent(), digest, null)
    assertNull("no second sign-in page", vendor.opened)
    // Confirmed with planque's code before anything was reported.
    assertEquals("code_once", bodyOf(transport.requestsTo(confirm).single()).getValue("confirm").jsonPrimitive.content)
    assertEquals("listed", bodyOf(transport.requestsTo(reportRoute).single()).getValue("result").jsonPrimitive.content)
    assertEquals("Confirm the sign-in on this phone first.", m.state.value.coachNotes["a1"])
  }

  @Test fun planqueRefusingTheApproveIsReportedWithItsReasonNeverDecidedHere() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnect())
    transport.answer(approve, 409, """{"error":"already approved"}""")
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"failed: Not connected: already approved","note":"Not connected: already approved","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    m.approveCoach(approvalComponent(), digest, null)
    val report = bodyOf(transport.requestsTo(reportRoute).single())
    assertEquals("failed", report.getValue("result").jsonPrimitive.content)
    assertTrue(report.getValue("why").jsonPrimitive.content.contains("already approved"))
    assertEquals("Not connected: already approved", m.state.value.coachNotes["a1"])
  }

  @Test fun theCardsStepConfirmsKiffsDraftExactlyAsAsked() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant(status = "connected")}]}""")
    transport.answer(askRoute, 200, """{"outcome":"sign","ask":{"id":"ask_1","step":"cards","message":"tafs.cards.v1|t_01|dr_1|v3","reason":"Give refunds-1 its Card","kiff":{"draft":"dr_1","version":"v3"}}}""")
    transport.answer("POST /v1/me/agent-drafts/dr_1/confirm", 200, draft.replace("\"draft\"", "\"confirmed\""))
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3")
    assertEquals(listOf("Give refunds-1 its Card"), auth.asked)
    val confirmed = transport.requestsTo("POST /v1/me/agent-drafts/dr_1/confirm").single()
    assertEquals("v3", bodyOf(confirmed).getValue("version").jsonPrimitive.content)
    assertTrue(confirmed.headers.containsKey("KIFF-Device-Signature"))
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertEquals("confirmed", bodyOf(transport.requestsTo(reportRoute).single()).getValue("result").jsonPrimitive.content)
    assertTrue(transport.requestsTo(answerRoute).isEmpty())
  }

  /** A taf with no app's card (docs/chat.md): KIFF's draft and no grant, marked by tafs cloud as signing the Card, or not. */
  /** KIFF's draft for a no-app card, read into the model as the thread's read does: unsigned, no Card, at [version]. */
  private suspend fun readNoAppDraft(m: AppModel, version: String = "v3", cards: String = "[]") {
    transport.answer("GET /v1/me/agent-drafts/dr_1", 200, """{"id":"dr_1","agent_id":"mail-echo","status":"draft","version":"$version","cards":$cards}""")
    m.loadDraft("dr_1")
  }

  private fun noAppCard(signs: String?, words: Boolean = true) = approvalComponent().copy(
    grant = null, draft = "dr_1",
    signsRead = signs?.let { KiffClient.json.parseToJsonElement(it) },
    // tafs cloud's checked words, given with its mark: what the card draws and Approve signs under (docs/api.md).
    title = if (words) "Set up Mail echo" else null,
    text = if (words) "No app is connected and it has no Card, so it can't act in any app or move money. Approve to set it up." else null,
    draftVersion = if (words) "v3" else null,
  )

  /**
   * A taf with no app is approved on its draft alone: the ask names the draft and the version shown and carries no grant key at
   * all, the fingerprint signs only the Cards step for that draft, and KIFF's draft is confirmed. planque is never asked to approve.
   */
  @Test fun aNoAppCardSignsItsDraftAloneAndSendsNoGrant() = runTest {
    reads()
    // planque answers, holding no grant for this taf: there's no app to connect.
    transport.answer(grants, 200, """{"grants":[]}""")
    transport.answer(askRoute, 200, """{"outcome":"sign","ask":{"id":"ask_1","step":"cards","message":"tafs.cards.v1|t_01|dr_1|v3","reason":"Set up Mail echo to work only from its door, with no app or Card","kiff":{"draft":"dr_1","version":"v3"}}}""")
    transport.answer("POST /v1/me/agent-drafts/dr_1/confirm", 200, """{"id":"dr_1","agent_id":"mail-echo","status":"confirmed","version":"v3","cards":[]}""")
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    readNoAppDraft(m)
    m.approveCoach(noAppCard("""{"card":true,"takes":"fingerprint"}"""), null, "v3")
    val ask = bodyOf(transport.requestsTo(askRoute).single())
    assertFalse("no grant key, not even null", ask.containsKey("grant"))
    assertEquals("dr_1", ask.getValue("draft").jsonPrimitive.content)
    assertEquals("v3", ask.getValue("shown_draft").jsonPrimitive.content)
    assertFalse("nothing else is asked for", ask.containsKey("can"))
    assertEquals(listOf("Set up Mail echo to work only from its door, with no app or Card"), auth.asked)
    assertEquals("v3", bodyOf(transport.requestsTo("POST /v1/me/agent-drafts/dr_1/confirm").single()).getValue("version").jsonPrimitive.content)
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertEquals("confirmed", bodyOf(transport.requestsTo(reportRoute).single()).getValue("result").jsonPrimitive.content)
    assertNull(m.state.value.connecting)
  }

  /**
   * A fingerprint that didn't happen is never an answer: closed (Cancel, back, the app sent behind, the system closing it) or timed
   * out inside the Card's confirm, nothing is reported to tafs cloud and no answer is sent, so Coach never hears "failed" and
   * never tells it as a refusal. The card says so and waits; Approve again asks for a fresh fingerprint and goes on.
   */
  @Test fun aFingerprintThatDidntHappenReportsNothingAndApproveAgainSignsAnew() = runTest {
    for (didnt in listOf<Exception>(bot.tafs.app.signing.PromptClosed(), bot.tafs.app.signing.ConfirmationTimedOut())) {
      transport.reset()
      auth.asked.clear()
      reads()
      transport.answer(grants, 200, """{"grants":[]}""")
      transport.answer(askRoute, 200, """{"outcome":"sign","ask":{"id":"ask_1","step":"cards","message":"tafs.cards.v1|t_01|dr_1|v3","reason":"Set up Mail echo to work only from its door, with no app or Card","kiff":{"draft":"dr_1","version":"v3"}}}""")
      transport.answer("POST /v1/me/agent-drafts/dr_1/confirm", 200, """{"id":"dr_1","agent_id":"mail-echo","status":"confirmed","version":"v3","cards":[]}""")
      transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
      val m = model()
      coachWithCard(m)
      readNoAppDraft(m)
      auth.fails = didnt
      m.approveCoach(noAppCard("""{"card":true,"takes":"fingerprint"}"""), null, "v3")
      val name = didnt::class.simpleName
      assertEquals("$name: the fingerprint was asked", 1, auth.asked.size)
      assertTrue("$name: nothing confirmed at KIFF", transport.requestsTo("POST /v1/me/agent-drafts/dr_1/confirm").isEmpty())
      assertTrue("$name: no report, so no failed", transport.requestsTo(reportRoute).isEmpty())
      assertTrue("$name: no answer, so no declined", transport.requestsTo(answerRoute).isEmpty())
      assertEquals("$name: the card says why", didnt.message, m.state.value.coachNotes["a1"])
      assertNull(m.state.value.connecting)
      // Approve again: a fresh fingerprint, then the confirm and its report.
      auth.fails = null
      m.approveCoach(noAppCard("""{"card":true,"takes":"fingerprint"}"""), null, "v3")
      assertEquals("$name: asked anew", 2, auth.asked.size)
      assertEquals("confirmed", bodyOf(transport.requestsTo(reportRoute).single()).getValue("result").jsonPrimitive.content)
    }
  }

  /** Without tafs cloud's mark that it signs the Card, a card that only lacks a grant is never approved: nothing is asked or signed. */
  @Test fun aNoAppCardWithoutTheMarkAsksNothing() = runTest {
    for (signs in listOf(null, """{"card":false,"takes":"none"}""", """{"card":false}""")) {
      reads()
      val m = model()
      coachWithCard(m)
      m.approveCoach(noAppCard(signs), null, "v3")
      assertTrue("$signs", transport.requestsTo(askRoute).isEmpty())
      assertTrue("$signs", auth.asked.isEmpty())
      assertEquals("$signs", bot.tafs.app.model.VersionWords.OUT_OF_DATE_CARD, m.state.value.coachNotes["a1"])
    }
  }

  /** A no-app card signs its draft's Cards step and nothing else: a connection or tools step asked of it is refused before any prompt. */
  @Test fun aNoAppCardRefusesAnyStepButItsCards() = runTest {
    reads()
    // planque answers, holding no grant for this taf: there's no app to connect.
    transport.answer(grants, 200, """{"grants":[]}""")
    transport.answer(askRoute, 200, """{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"tafs.connect.v1|t_01|g1|$digest","reason":"Connect Stripe","planque":{"grant":"g1","body":{"digest":"$digest"}}}}""")
    val m = model()
    coachWithCard(m)
    readNoAppDraft(m)
    m.approveCoach(noAppCard("""{"card":true,"takes":"fingerprint"}"""), null, "v3")
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(transport.requestsTo(reportRoute).isEmpty())
    assertEquals(bot.tafs.app.model.CoachWords.ASK_NOT_THIS_CARDS, m.state.value.coachNotes["a1"])
  }

  /**
   * A no-app card waits on no planque grant once tafs cloud gave it its words, and is offered only under them: its mark, a title,
   * a text and the draft version they were read at. Without them it's read again like any card, and offers nothing to sign.
   */
  @Test fun aNoAppCardIsOfferedOnlyUnderTafsCloudsCheckedWords() {
    val marked = noAppCard("""{"card":true,"takes":"fingerprint"}""")
    val shown = { c: bot.tafs.app.kiff.SetupComponent -> bot.tafs.app.kiff.ShownComponent(java.time.Instant.EPOCH, "s1", "r1", c) }
    assertTrue(AppModel.cardsWaiting(listOf(shown(marked)), emptyList()).isEmpty())
    assertEquals(setOf("a1"), AppModel.cardsWaiting(listOf(shown(noAppCard("""{"card":true,"takes":"fingerprint"}""", words = false))), emptyList()))
    // KIFF's draft as this phone read it: unsigned, no Card, at the words' version.
    val read = KiffClient.json.decodeFromString<bot.tafs.app.kiff.AgentDraft>("""{"id":"dr_1","agent_id":"mail-echo","status":"draft","version":"v3","cards":[]}""")
    val words = bot.tafs.app.views.noAppOffered(marked, read)!!
    assertEquals("Set up Mail echo", words.title)
    assertEquals("v3", words.draftVersion)
    assertNull("no mark", bot.tafs.app.views.noAppOffered(noAppCard(null), read))
    assertNull("marked false", bot.tafs.app.views.noAppOffered(noAppCard("""{"card":false}"""), read))
    assertNull("nothing to sign", bot.tafs.app.views.noAppOffered(noAppCard("""{"card":true,"takes":"none"}"""), read))
    assertNull("no words", bot.tafs.app.views.noAppOffered(noAppCard("""{"card":true,"takes":"fingerprint"}""", words = false), read))
    assertNull("no text", bot.tafs.app.views.noAppOffered(marked.copy(text = " "), read))
    assertNull("no version", bot.tafs.app.views.noAppOffered(marked.copy(draftVersion = ""), read))
    assertNull("a grant: not a no-app card", bot.tafs.app.views.noAppOffered(marked.copy(grant = "g1"), read))
    // The phone's own read of KIFF's draft, which the words alone never replace.
    assertNull("draft not read", bot.tafs.app.views.noAppOffered(marked, null))
    assertNull("Cards unread", bot.tafs.app.views.noAppOffered(marked, read.copy(cards = null)))
    assertNull("a Card in the draft", bot.tafs.app.views.noAppOffered(marked, KiffClient.json.decodeFromString(draft)))
    assertNull("already confirmed", bot.tafs.app.views.noAppOffered(marked, read.copy(status = "confirmed")))
    assertNull("another version", bot.tafs.app.views.noAppOffered(marked, read.copy(version = "v4")))
    // A direction mark in the words is drawn without it.
    assertEquals("Set up Mail echo", bot.tafs.app.views.noAppOffered(marked.copy(title = "Set up Mail \u202Eecho"), read)!!.title)
  }

  /** Without tafs cloud's checked words (the card customer zero met on 163), Approve asks nothing and signs nothing. */
  @Test fun aNoAppCardWithoutItsWordsAsksNothing() = runTest {
    reads()
    val m = model()
    coachWithCard(m)
    m.approveCoach(noAppCard("""{"card":true,"takes":"fingerprint"}""", words = false), null, "v3")
    assertTrue(transport.requestsTo(askRoute).isEmpty())
    assertTrue(auth.asked.isEmpty())
    assertEquals(bot.tafs.app.model.VersionWords.OUT_OF_DATE_CARD, m.state.value.coachNotes["a1"])
  }

  /** The words alone never sign: KIFF's draft as this phone read it must agree, or nothing is asked or signed. */
  @Test fun aNoAppCardWhoseDraftDisagreesAsksNothing() = runTest {
    for ((version, cards) in listOf("v4" to "[]", "v3" to """[{"grants":[{"action":"create_refund_repg","title":"Refund a payment"}]}]""")) {
      reads()
      val m = model()
      coachWithCard(m)
      readNoAppDraft(m, version, cards)
      m.approveCoach(noAppCard("""{"card":true,"takes":"fingerprint"}"""), null, "v3")
      assertTrue("$version $cards", transport.requestsTo(askRoute).isEmpty())
      assertTrue("$version $cards", auth.asked.isEmpty())
      assertEquals(bot.tafs.app.model.VersionWords.OUT_OF_DATE_CARD, m.state.value.coachNotes["a1"])
    }
  }

  /** Nor before KIFF's draft is read at all. */
  @Test fun aNoAppCardWithItsDraftUnreadAsksNothing() = runTest {
    reads()
    val m = model()
    coachWithCard(m)
    m.approveCoach(noAppCard("""{"card":true,"takes":"fingerprint"}"""), null, "v3")
    assertTrue(transport.requestsTo(askRoute).isEmpty())
    assertTrue(auth.asked.isEmpty())
  }

  /** Approve sends the version tafs cloud read the words at, whatever version the screen passed. */
  @Test fun aNoAppCardApprovesAtTheVersionItsWordsWereReadAt() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[]}""")
    transport.answer(askRoute, 500, """{"error":"stop here"}""")
    val m = model()
    coachWithCard(m)
    readNoAppDraft(m)
    m.approveCoach(noAppCard("""{"card":true,"takes":"fingerprint"}"""), null, "v1")
    assertEquals("v3", bodyOf(transport.requestsTo(askRoute).single()).getValue("shown_draft").jsonPrimitive.content)
  }

  @Test fun aMessageThatIsntThisCardsIsRefusedBeforeAnyPrompt() = runTest {
    // tafs cloud names the message; the phone rebuilds it from what it holds and refuses any other: another grant, another
    // account, another draft, or a message of another kind behind a plausible prompt.
    val asks = listOf(
      """{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"tafs.connect.v1|t_01|g2|$digest","reason":"Connect Stripe to Refunds","planque":{"grant":"g2","body":{"digest":"$digest"}}}}""",
      """{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"tafs.connect.v1|t_02|g1|$digest","reason":"Connect Stripe to Refunds","planque":{"grant":"g1","body":{"digest":"$digest"}}}}""",
      """{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"tafs.resume.v1|t_01|g1|$digest","reason":"Connect Stripe to Refunds","planque":{"grant":"g1","body":{"digest":"$digest"}}}}""",
      // The body and the message agree on a digest, but not the one the person was shown.
      """{"outcome":"sign","ask":{"id":"ask_1","step":"connect","message":"tafs.connect.v1|t_01|g1|${"0".repeat(64)}","reason":"Connect Stripe to Refunds","planque":{"grant":"g1","body":{"digest":"${"0".repeat(64)}"}}}}""",
      """{"outcome":"sign","ask":{"id":"ask_1","step":"cards","message":"tafs.cards.v1|t_01|dr_9|v3","reason":"Give refunds-1 its Card","kiff":{"draft":"dr_9","version":"v3"}}}""",
      """{"outcome":"sign","ask":{"id":"ask_1","step":"cards","message":"tafs.cards.v1|t_01|dr_1|v3","reason":"Give refunds-1 its Card","kiff":{"draft":"dr_1","version":"v3"}}}""",
    )
    // A Cards ask at a version other than the one shown (v3), on a card that names the draft.
    val otherVersion = """{"outcome":"sign","ask":{"id":"ask_1","step":"cards","message":"tafs.cards.v1|t_01|dr_1|v4","reason":"Give refunds-1 its Card","kiff":{"draft":"dr_1","version":"v4"}}}"""
    reads()
    transport.answer(grants, 200, """{"grants":[${grant(status = "connected")}]}""")
    transport.answer(askRoute, 200, otherVersion)
    model().also { coachWithCard(it); it.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3") }.let { m ->
      assertTrue(auth.asked.isEmpty())
      assertTrue(transport.requestsTo("POST /v1/me/agent-drafts/dr_1/confirm").isEmpty())
      assertTrue(transport.requestsTo(reportRoute).isEmpty())
      assertEquals(bot.tafs.app.model.CoachWords.ASK_NOT_THIS_CARDS, m.state.value.coachNotes["a1"])
    }
    for (ask in asks) {
      reads()
      transport.answer(grants, 200, """{"grants":[${grant()}]}""")
      transport.answer(askRoute, 200, ask)
      val m = model()
      coachWithCard(m)
      // The last ask is a Cards step for a card that names no draft.
      m.approveCoach(approvalComponent(), digest, null)
      assertTrue(ask, auth.asked.isEmpty())
      assertTrue(ask, transport.requestsTo(approve).isEmpty())
      assertTrue(ask, transport.requestsTo("POST /v1/me/agent-drafts/dr_9/confirm").isEmpty())
      assertTrue(ask, transport.requestsTo(reportRoute).isEmpty())
      assertEquals(bot.tafs.app.model.CoachWords.ASK_NOT_THIS_CARDS, m.state.value.coachNotes["a1"])
      assertNull(m.state.value.connecting)
    }
  }

  @Test fun theExpectedMessageIsRebuiltFromTheCardAndTheAccount() {
    val connect = bot.tafs.app.kiff.ApprovalAsk("ask_1", "connect", "x", "r", planque = bot.tafs.app.kiff.PlanqueAsk("g1", KiffClient.json.parseToJsonElement("""{"digest":"d1"}""")))
    assertEquals("tafs.connect.v1|t_01|g1|d1", AppModel.expectedApprovalMessage(connect, approvalComponent(), "t_01", "d1", null))
    // The digest is the one shown, never the ask's; nothing shown, nothing signed.
    assertNull(AppModel.expectedApprovalMessage(connect, approvalComponent(), "t_01", "d2", null))
    assertNull(AppModel.expectedApprovalMessage(connect, approvalComponent(), "t_01", null, null))
    val cards = bot.tafs.app.kiff.ApprovalAsk("ask_1", "cards", "x", "r", kiff = bot.tafs.app.kiff.KiffAsk("dr_1", "v3"))
    assertEquals("tafs.cards.v1|t_01|dr_1|v3", AppModel.expectedApprovalMessage(cards, approvalComponent().copy(draft = "dr_1"), "t_01", null, "v3"))
    assertNull(AppModel.expectedApprovalMessage(cards, approvalComponent().copy(draft = "dr_1"), "t_01", null, "v2"))
    assertNull(AppModel.expectedApprovalMessage(cards, approvalComponent().copy(draft = "dr_1"), "t_01", null, null))
    assertNull(AppModel.expectedApprovalMessage(cards, approvalComponent(), "t_01", null, "v3"))
    assertNull(AppModel.expectedApprovalMessage(connect.copy(step = "resume"), approvalComponent(), "t_01", "d1", null))
    // built_cards: no message from tafs cloud, and its one request is KIFF's draft route, for a card with a draft. Anything else, none.
    val req = bot.tafs.app.kiff.BuiltRequest("draft", "POST", "/v1/me/agent-drafts", KiffClient.json.parseToJsonElement("{}").jsonObject)
    val built = bot.tafs.app.kiff.ApprovalAsk("ask_1", "built_cards", "", "r", scheme = "kiff.request.v1", request = req)
    val withDraft = approvalComponent().copy(draft = "dr_1")
    assertEquals("", AppModel.expectedApprovalMessage(built, withDraft, "t_01", null, null))
    assertNull(AppModel.expectedApprovalMessage(built, approvalComponent(), "t_01", null, null))
    assertNull(AppModel.expectedApprovalMessage(built.copy(message = "tafs.cards.v1|t_01|dr_1|v3"), withDraft, "t_01", null, null))
    assertNull(AppModel.expectedApprovalMessage(built.copy(scheme = "kiff.requests.v1"), withDraft, "t_01", null, null))
    assertNull(AppModel.expectedApprovalMessage(built.copy(request = null), withDraft, "t_01", null, null))
    for (other in listOf(req.copy(path = "/v1/me/agent-drafts/dr_1/confirm"), req.copy(method = "PUT"), req.copy(id = "connect"), req.copy(path = "/v1/connections/batch"))) {
      assertNull(other.toString(), AppModel.expectedApprovalMessage(built.copy(request = other), withDraft, "t_01", null, null))
    }
    // A combined step's Card half (built_combined): Coach's draft at the version shown, or the built set on KIFF's draft route. Never
    // both, never neither, and never another route.
    val tools = bot.tafs.app.kiff.PlanqueAsk("g1", KiffClient.json.parseToJsonElement("""{"digest":"d1"}"""))
    for (step in listOf("tools_and_cards", "key_and_cards")) {
      val combined = bot.tafs.app.kiff.ApprovalAsk("ask_1", step, "", "r", planque = tools, scheme = "kiff.requests.v1", request = req)
      assertEquals(step, "", AppModel.expectedApprovalMessage(combined, withDraft, "t_01", "d1", null))
      assertNull(step, AppModel.expectedApprovalMessage(combined, approvalComponent(), "t_01", "d1", null))
      assertNull(step, AppModel.expectedApprovalMessage(combined.copy(kiff = bot.tafs.app.kiff.KiffAsk("dr_1", "v3")), withDraft, "t_01", "d1", "v3"))
      assertNull(step, AppModel.expectedApprovalMessage(combined.copy(request = null), withDraft, "t_01", "d1", null))
      assertNull(step, AppModel.expectedApprovalMessage(combined, withDraft, "t_01", "d2", null))
      assertEquals(step, "", AppModel.expectedApprovalMessage(combined.copy(request = null, kiff = bot.tafs.app.kiff.KiffAsk("dr_1", "v3")), withDraft, "t_01", "d1", "v3"))
      for (other in listOf(req.copy(path = "/v1/me/agent-drafts/dr_1/confirm"), req.copy(method = "PUT"), req.copy(id = "connect"))) {
        assertNull("$step $other", AppModel.expectedApprovalMessage(combined.copy(request = other), withDraft, "t_01", "d1", null))
      }
    }
  }

  @Test fun theConnectStepsBodyMustBeTheOneTheCardShowedWithKiffsProfileWords() {
    fun ask(body: String) = bot.tafs.app.kiff.ApprovalAsk("ask_1", "connect", "x", "r", planque = bot.tafs.app.kiff.PlanqueAsk("g1", KiffClient.json.parseToJsonElement(body)))
    val shown = KiffClient.json.parseToJsonElement("""{"profile_sha256":"p1","words_sha256":"w1"}""").jsonObject
    fun expected(body: String, profile: JsonObject? = shown) = AppModel.expectedApprovalMessage(ask(body), approvalComponent(), "t_01", "d1", null, profile)
    // The body the card implies: the digest shown, and the digests of KIFF's words as shown.
    assertEquals("tafs.connect.v1|t_01|g1|d1", expected("""{"digest":"d1","kiff_profile":{"profile_sha256":"p1","words_sha256":"w1"}}"""))
    // Another profile, other words, the words left out, a field added: nothing is signed.
    assertNull(expected("""{"digest":"d1","kiff_profile":{"profile_sha256":"p2","words_sha256":"w1"}}"""))
    assertNull(expected("""{"digest":"d1","kiff_profile":{"profile_sha256":"p1","words_sha256":"w2"}}"""))
    assertNull(expected("""{"digest":"d1"}"""))
    assertNull(expected("""{"digest":"d1","kiff_profile":{"profile_sha256":"p1","words_sha256":"w1"},"tools":["send"]}"""))
    // No words shown: the body carries none, and one that carries some isn't signed.
    assertEquals("tafs.connect.v1|t_01|g1|d1", expected("""{"digest":"d1"}""", profile = null))
    assertNull(expected("""{"digest":"d1","kiff_profile":{"profile_sha256":"p1","words_sha256":"w1"}}""", profile = null))
  }

  @Test fun tafsCloudUnreachableLeavesTheCardWithAWordAndNothingSigned() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 503, """{"error":"Connect this phone to read its connected apps"}""")
    val m = model()
    coachWithCard(m)
    m.approveCoach(approvalComponent(), digest, null)
    assertTrue(auth.asked.isEmpty())
    assertTrue(m.state.value.coachNotes["a1"]!!.startsWith("Your answer didn't reach Setup."))
    assertNull(m.state.value.connecting)
  }

  private fun approvalComponent() = KiffClient.json.decodeFromString<SetupComponent>(approvalCard)

  /** The same card, marked by tafs cloud as a tap inside the approval window (`signs.takes`). */
  private fun tapComponent() = KiffClient.json.decodeFromString<SetupComponent>(approvalCard.replace("}", ""","signs":{"card":false,"takes":"tap"}}"""))

  // MARK: Coach's card for an app connected with a key: the key goes in on the card, then the card is answered

  private val keyRequest = """{"kind":"api_key","server":"api.example-bank.test","agent":"invoicing-1","tools":[{"tool":"list_invoices","read_only":true}]}"""
  private fun keyGrant(status: String = "pending") =
    """{"id":"g1","status":"$status","text":"Connect the bank: list invoices.","digest":"${digestOf(keyRequest)}","request":$keyRequest}"""

  @Test fun coachsCardForAKeyAppGivesTheKeyThenAnswersTheCard() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${keyGrant()}]}""")
    transport.answer(key, 200, keyGrant("connected"))
    transport.answer(askRoute, 200, """{"outcome":"answered","answer":"already approved: the bank is connected","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    assertTrue("planque's api_key: the card takes the key", m.state.value.grants.single().takesKey)
    assertTrue(m.approveCoachWithKey(approvalComponent(), digestOf(keyRequest), null, "  test-key-1  "))
    // The key went to planque, signed and confirmed, in its header alone: never planque's plain approve, which it refuses.
    assertEquals("test-key-1", transport.requestsTo(key).single().headers[PlanqueClient.VENDOR_KEY])
    assertTrue(transport.requestsTo(approve).isEmpty())
    // Then the card is answered as any approval: tafs cloud finds it connected, and Coach goes on.
    val ask = transport.requestsTo(askRoute).single()
    assertEquals("g1", bodyOf(ask).getValue("grant").jsonPrimitive.content)
    assertFalse("the key is in no request to tafs cloud", String(ask.body!!).contains("test-key-1"))
    assertFalse("kept nowhere in the app's state", m.state.value.toString().contains("test-key-1"))
  }

  @Test fun coachsCardOpensTheKeySheetAndTheKeyGivenThereAnswersTheCard() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${keyGrant()}]}""")
    transport.answer(key, 200, keyGrant("connected"))
    transport.answer(askRoute, 200, """{"outcome":"answered","answer":"already approved: the bank is connected","session":"s1","run":"r1"}""")
    val m = model(scope = backgroundScope)
    coachWithCard(m)
    // The card opens the Connect sheet's key screen, outside the chat; nothing is given or answered yet.
    m.openCardKeySheet(approvalComponent(), null)
    assertEquals("g1", m.state.value.listApproval)
    assertTrue(m.state.value.listApprovalNeedsKey)
    assertTrue(transport.requestsTo(key).isEmpty())
    // Given on that sheet: the key to planque, then the card's answer, and the sheet closes.
    assertTrue(m.giveKeyOnSheet("g1", digestOf(keyRequest), "test-key-1"))
    assertEquals(1, transport.requestsTo(key).size)
    assertEquals(1, transport.requestsTo(askRoute).size)
    assertNull(m.state.value.listApproval)
    assertNull(m.state.value.keyForCard)
  }

  // MARK: One fingerprint for the key and its Card (kiff.requests.v1, docs/secure-connection.md)

  private val confirmRoute = "POST /v1/me/agent-drafts/dr_1/confirm"
  private val keyAndCards =
    """{"outcome":"sign","ask":{"id":"ask_1","step":"key_and_cards","scheme":"kiff.requests.v1","message":"","reason":"Connect the bank to Invoices","key":"critical",
       "planque":{"grant":"g1","body":{"digest":"DIGEST"}},"kiff":{"draft":"dr_1","version":"v3"}}}"""

  /** A signature header's fields: t, v3, with, d. */
  private fun fields(header: String) = header.split(",").associate { it.substringBefore("=") to it.substringAfter("=") }

  @Test fun oneFingerprintGivesTheKeyAndConfirmsItsCardEachRequestCheckedByItsOwnService() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${keyGrant()}]}""")
    transport.answer(askRoute, 200, keyAndCards.replace("DIGEST", digestOf(keyRequest)))
    transport.answer(key, 200, keyGrant("connected"))
    transport.answer(confirmRoute, 200, draft.replace("\"draft\"", "\"confirmed\""))
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    transport.answer(grants, 200, """{"grants":[${keyGrant("connected")}]}""")
    assertTrue(m.approveCoachWithKey(approvalComponent().copy(draft = "dr_1"), digestOf(keyRequest), "v3", "  test-key-0001\n"))

    // The phone said it can sign the step; one fingerprint, for both.
    val ask = bodyOf(transport.requestsTo(askRoute).single())
    assertEquals("a card with no mark never says it draws it", """["key_and_cards","built_combined"]""", ask.getValue("can").toString())
    assertEquals(listOf("Connect the bank to Invoices"), auth.asked)

    // Each request carries the one signature and the other's message hash, at the same time.
    val keyed = transport.requestsTo(key).single()
    val confirmed = transport.requestsTo(confirmRoute).single()
    val toPlanque = fields(keyed.headers.getValue("Planque-Device-Signature"))
    val toKiff = fields(confirmed.headers.getValue("KIFF-Device-Signature"))
    assertEquals(toPlanque.getValue("t"), toKiff.getValue("t"))
    assertEquals(toPlanque.getValue("v3"), toKiff.getValue("v3"))
    assertEquals("dev_1", toPlanque["d"])
    assertNull("never a v1 beside it", toPlanque["v1"] ?: toKiff["v1"])
    assertEquals("the trimmed key, in its header alone", "test-key-0001", keyed.headers[PlanqueClient.VENDOR_KEY])
    assertFalse(String(keyed.body!!).contains("test-key-0001"))

    // Each service rebuilds its own message: the other's hash is what the phone sent beside it.
    val at = toKiff.getValue("t")
    val planqueBase = keyed.url.substringBefore("/v1/accounts")
    val keyHash = KiffClient.messageHash(PlanqueClient.message(planqueBase, "t_01", "POST", "/v1/accounts/t_01/grants/g1/key", keyed.body!!, at))
    val confirmHash = KiffClient.messageHash(KiffClient.requestMessage("t_01", "POST", "/v1/me/agent-drafts/dr_1/confirm", confirmed.body!!, at))
    assertEquals("sha256:$confirmHash", toPlanque.getValue("with"))
    assertEquals("sha256:$keyHash", toKiff.getValue("with"))
    assertEquals("v3", bodyOf(confirmed).getValue("version").jsonPrimitive.content)

    // The approval key signed kiff.requests.v1 over both hashes, sorted.
    val verify = Signature.getInstance("SHA256withECDSA")
    verify.initVerify(KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(signer.approvalPublicKeyDER)))
    verify.update(KiffClient.requestsMessage("t_01", at, confirmHash, keyHash))
    assertTrue(verify.verify(Base64.getDecoder().decode(toKiff.getValue("v3"))))
    assertTrue(String(KiffClient.requestsMessage("t_01", at, "b", "a")).endsWith("\na\nb"))

    // Then the report, as for any step: tafs cloud reads both services before Coach hears "approved".
    assertEquals("confirmed", bodyOf(transport.requestsTo(reportRoute).single()).getValue("result").jsonPrimitive.content)
    assertFalse("the key is kept nowhere in the app's state", m.state.value.toString().contains("test-key-0001"))
  }

  // MARK: One fingerprint for a connection's tools and its Card (tools_and_cards)

  private val toolsAndCards =
    """{"outcome":"sign","ask":{"id":"ask_1","step":"tools_and_cards","scheme":"kiff.requests.v1","message":"","reason":"Connect Stripe to Refunds","key":"critical",
       "planque":{"grant":"g1","body":{"digest":"DIGEST"}},"kiff":{"draft":"dr_1","version":"v3"}}}"""

  @Test fun oneFingerprintApprovesTheToolsAndConfirmsTheirCardEachRequestCheckedByItsOwnService() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, toolsAndCards.replace("DIGEST", digest))
    transport.answer(approve, 200, """{"status":"connected"}""")
    transport.answer(confirmRoute, 200, draft.replace("\"draft\"", "\"confirmed\""))
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    m.approveCoach(approvalComponent().copy(draft = "dr_1", signsRead = KiffClient.json.parseToJsonElement("""{"card":true}""")), digest, "v3")

    // The phone said it can sign the step, and that the card drew what it signs; one fingerprint, for both.
    assertEquals("""["tools_and_cards","built_cards","built_combined","signs"]""", bodyOf(transport.requestsTo(askRoute).single()).getValue("can").toString())
    assertEquals(listOf("Connect Stripe to Refunds"), auth.asked)

    // planque's approve goes with the body tafs cloud built, and each request carries the one signature and the other's hash.
    val approved = transport.requestsTo(approve).single()
    val confirmed = transport.requestsTo(confirmRoute).single()
    assertEquals(digest, bodyOf(approved).getValue("digest").jsonPrimitive.content)
    val toPlanque = fields(approved.headers.getValue("Planque-Device-Signature"))
    val toKiff = fields(confirmed.headers.getValue("KIFF-Device-Signature"))
    assertEquals(toPlanque.getValue("t"), toKiff.getValue("t"))
    assertEquals(toPlanque.getValue("v3"), toKiff.getValue("v3"))
    assertNull("never a v1 beside it", toPlanque["v1"] ?: toKiff["v1"])
    val at = toKiff.getValue("t")
    val planqueBase = approved.url.substringBefore("/v1/accounts")
    val approveHash = KiffClient.messageHash(PlanqueClient.message(planqueBase, "t_01", "POST", "/v1/accounts/t_01/grants/g1/approve", approved.body!!, at))
    val confirmHash = KiffClient.messageHash(KiffClient.requestMessage("t_01", "POST", "/v1/me/agent-drafts/dr_1/confirm", confirmed.body!!, at))
    assertEquals("sha256:$confirmHash", toPlanque.getValue("with"))
    assertEquals("sha256:$approveHash", toKiff.getValue("with"))

    // The approval key signed kiff.requests.v1 over both hashes.
    val verify = Signature.getInstance("SHA256withECDSA")
    verify.initVerify(KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(signer.approvalPublicKeyDER)))
    verify.update(KiffClient.requestsMessage("t_01", at, approveHash, confirmHash))
    assertTrue(verify.verify(Base64.getDecoder().decode(toKiff.getValue("v3"))))

    // Then the report, as for any step: tafs cloud reads both services before Coach hears "approved".
    assertEquals("confirmed", bodyOf(transport.requestsTo(reportRoute).single()).getValue("result").jsonPrimitive.content)
  }

  @Test fun toolsThatDidntConnectNeverHaveTheirCardConfirmed() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, toolsAndCards.replace("DIGEST", digest))
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"failed: Stripe is not connected","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3")
    assertTrue("no confirm for tools that aren't connected", transport.requestsTo(confirmRoute).isEmpty())
    assertEquals("not_connected", bodyOf(transport.requestsTo(reportRoute).single()).getValue("result").jsonPrimitive.content)
  }

  @Test fun aToolsAndCardsAskForAnotherDigestIsNeverSigned() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    // The tools moved since the card was shown: the ask names a digest the person never read.
    transport.answer(askRoute, 200, toolsAndCards.replace("DIGEST", "f".repeat(64)))
    val m = model()
    coachWithCard(m)
    m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3")
    assertTrue("nothing signed", auth.asked.isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(transport.requestsTo(confirmRoute).isEmpty())
  }

  @Test fun aToolsAndCardsBodyWithAnythingThePersonDidntReadIsNeverSigned() = runTest {
    // The phone builds the approve body from what was shown: an extra field, or a profile never read, isn't signed.
    for (body in listOf(""""digest":"$digest","scope":"all"""", """"digest":"$digest","kiff_profile":{"profile_sha256":"${"ab".repeat(32)}","words_sha256":"${"cd".repeat(32)}"}""")) {
      reads()
      transport.answer(grants, 200, """{"grants":[${grant()}]}""")
      transport.answer(askRoute, 200, toolsAndCards.replace(""""digest":"DIGEST"""", body))
      val m = model()
      coachWithCard(m)
      m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3")
      assertTrue(body, auth.asked.isEmpty())
      assertTrue(transport.requestsTo(approve).isEmpty())
      assertTrue(transport.requestsTo(confirmRoute).isEmpty())
    }
  }

  @Test fun aCardWithNoMarkNeverSaysItDrawsWhatItSigns() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, """{"outcome":"refused","error":"not now"}""")
    val m = model()
    coachWithCard(m)
    m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3")
    assertEquals("""["tools_and_cards","built_cards","built_combined"]""", bodyOf(transport.requestsTo(askRoute).single()).getValue("can").toString())
    assertTrue(auth.asked.isEmpty())
  }

  // MARK: The combined steps with tafs cloud's built set (built_combined, 3.2 step 4)

  /** tools_and_cards carrying tafs cloud's built set in place of Coach's draft: planque's part, KIFF's draft route, no `kiff`. */
  private val toolsAndBuilt =
    """{"outcome":"sign","ask":{"id":"ask_1","step":"tools_and_cards","scheme":"kiff.requests.v1","message":"","reason":"Connect Stripe to Refunds","key":"critical",
       "planque":{"grant":"g1","body":{"digest":"DIGEST"}},
       "request":{"id":"draft","method":"POST","path":"/v1/me/agent-drafts","body":BODY},"preview":{"card_title":"Not KIFF's","cards":[]}}}"""

  private fun toolsAndBuiltReads(
    approved: String = """{"status":"connected"}""",
    preview: String = builtPreview,
    ask: String = toolsAndBuilt.replace("DIGEST", digest).replace("BODY", builtBody),
  ) {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, ask)
    transport.answer("GET /v1/me/agent-drafts/dr_1", 200, draft)
    transport.answer("POST /v1/me/agent-drafts/preview", 200, preview)
    transport.answer(approve, 200, approved)
    transport.answer("POST /v1/me/agent-drafts", 200, """{"id":"dr_built","agent_id":"refunds-1","status":"confirmed"}""")
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
  }

  /**
   * One fingerprint for the tools and the Cards tafs cloud built: KIFF's words for exactly the built bytes on their own screen first
   * (never tafs cloud's relayed preview), then the approval key signs `kiff.requests.v1` over planque's approve and KIFF's draft
   * request; each goes with the one signature and the other's hash, the tools first, and the report names the draft KIFF made.
   * Fails when the built set is signed before its screen's Approve, sent under its own v1 signature, or reported without KIFF's draft.
   */
  @Test fun oneFingerprintApprovesTheToolsAndSendsTheBuiltCardsEachCheckedByItsOwnService() = runTest {
    toolsAndBuiltReads()
    val m = model()
    coachWithCard(m)
    val run = async { m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3") }
    runCurrent()
    assertEquals("""["tools_and_cards","built_cards","built_combined"]""", bodyOf(transport.requestsTo(askRoute).single()).getValue("can").toString())
    // KIFF's own title and lines, from this phone's preview: tafs cloud's relayed one is never read.
    assertEquals("Refunds", m.builtCardsShown.value?.title)
    assertTrue("nothing signed before the screen's Approve", auth.asked.isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
    m.answerBuiltCards(true)
    run.await()
    assertEquals(listOf("Connect Stripe to Refunds"), auth.asked)

    val approved = transport.requestsTo(approve).single()
    val sent = transport.requestsTo("POST /v1/me/agent-drafts").single()
    assertTrue("Coach's draft is never confirmed", transport.requestsTo(confirmRoute).isEmpty())
    assertEquals(builtBody, String(sent.body!!))
    val toPlanque = fields(approved.headers.getValue("Planque-Device-Signature"))
    val toKiff = fields(sent.headers.getValue("KIFF-Device-Signature"))
    assertEquals(toPlanque.getValue("t"), toKiff.getValue("t"))
    assertEquals(toPlanque.getValue("v3"), toKiff.getValue("v3"))
    assertNull("never a v1 beside it", toPlanque["v1"] ?: toKiff["v1"])
    val at = toKiff.getValue("t")
    val planqueBase = approved.url.substringBefore("/v1/accounts")
    val approveHash = KiffClient.messageHash(PlanqueClient.message(planqueBase, "t_01", "POST", "/v1/accounts/t_01/grants/g1/approve", approved.body!!, at))
    val draftHash = KiffClient.messageHash(KiffClient.requestMessage("t_01", "POST", "/v1/me/agent-drafts", sent.body!!, at))
    assertEquals("sha256:$draftHash", toPlanque.getValue("with"))
    assertEquals("sha256:$approveHash", toKiff.getValue("with"))
    val verify = Signature.getInstance("SHA256withECDSA")
    verify.initVerify(KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(signer.approvalPublicKeyDER)))
    verify.update(KiffClient.requestsMessage("t_01", at, approveHash, draftHash))
    assertTrue(verify.verify(Base64.getDecoder().decode(toKiff.getValue("v3"))))

    val report = bodyOf(transport.requestsTo(reportRoute).single())
    assertEquals("confirmed", report.getValue("result").jsonPrimitive.content)
    assertEquals("dr_built", report.getValue("draft").jsonPrimitive.content)
  }

  /** Tools that didn't connect never have the built Cards sent. Fails when KIFF's draft request goes before planque says connected. */
  @Test fun toolsThatDidntConnectNeverHaveTheBuiltCardsSent() = runTest {
    toolsAndBuiltReads("""{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    val m = model()
    coachWithCard(m)
    val run = async { m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3") }
    runCurrent()
    m.answerBuiltCards(true)
    run.await()
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
    assertEquals("not_connected", bodyOf(transport.requestsTo(reportRoute).single()).getValue("result").jsonPrimitive.content)
  }

  /** Cancel on the built Cards' screen signs nothing and sends nothing to either service. Fails when Cancel is read as Approve. */
  @Test fun cancellingTheBuiltCardsOfACombinedStepSignsNothing() = runTest {
    toolsAndBuiltReads()
    val m = model()
    coachWithCard(m)
    val run = async { m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3") }
    runCurrent()
    m.answerBuiltCards(false)
    run.await()
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
    assertTrue(transport.requestsTo(reportRoute).isEmpty())
  }

  /**
   * The built set of a combined step is held to KIFF's own preview as `built_cards` is: one for other bytes shows nothing and signs
   * nothing on either side. Fails when the combined path skips [bot.tafs.app.kiff.SignCheck.draft].
   */
  @Test fun aCombinedStepsBuiltSetKiffDoesntWordIsNeverShownOrSigned() = runTest {
    toolsAndBuiltReads(preview = builtPreview.replace("od1", "od2"))
    val m = model()
    coachWithCard(m)
    m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3")
    assertNull(m.builtCardsShown.value)
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
    assertEquals(bot.tafs.app.model.CoachWords.ASK_NOT_THIS_CARDS, m.state.value.coachNotes["a1"])
  }

  /** A combined step naming both Coach's draft and a built set is neither: nothing is shown or signed. */
  @Test fun aCombinedStepWithBothCardHalvesIsNeverSigned() = runTest {
    toolsAndBuiltReads(
      ask = toolsAndBuilt.replace("DIGEST", digest).replace("BODY", builtBody)
        .replace(""""preview":""", """"kiff":{"draft":"dr_1","version":"v3"},"preview":"""),
    )
    val m = model()
    coachWithCard(m)
    m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3")
    assertNull(m.builtCardsShown.value)
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(transport.requestsTo(confirmRoute).isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
  }

  /** key_and_cards with the built set: the key and the built Cards under one fingerprint, the key first, KIFF's draft reported. */
  @Test fun oneFingerprintGivesTheKeyAndSendsTheBuiltCards() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${keyGrant()}]}""")
    transport.answer(askRoute, 200, keyAndCards.replace("DIGEST", digestOf(keyRequest))
      .replace(""""kiff":{"draft":"dr_1","version":"v3"}""", """"request":{"id":"draft","method":"POST","path":"/v1/me/agent-drafts","body":$builtBody}"""))
    transport.answer(key, 200, keyGrant("connected"))
    transport.answer("GET /v1/me/agent-drafts/dr_1", 200, draft)
    transport.answer("POST /v1/me/agent-drafts/preview", 200, builtPreview)
    transport.answer("POST /v1/me/agent-drafts", 200, """{"id":"dr_built","agent_id":"refunds-1","status":"confirmed"}""")
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    transport.answer(grants, 200, """{"grants":[${keyGrant("connected")}]}""")
    val run = async { m.approveCoachWithKey(approvalComponent().copy(draft = "dr_1"), digestOf(keyRequest), "v3", "  test-key-0001\n") }
    runCurrent()
    assertEquals("Refunds", m.builtCardsShown.value?.title)
    assertTrue(auth.asked.isEmpty())
    m.answerBuiltCards(true)
    assertTrue(run.await())
    val keyed = transport.requestsTo(key).single()
    val sent = transport.requestsTo("POST /v1/me/agent-drafts").single()
    val toPlanque = fields(keyed.headers.getValue("Planque-Device-Signature"))
    val toKiff = fields(sent.headers.getValue("KIFF-Device-Signature"))
    val at = toKiff.getValue("t")
    val planqueBase = keyed.url.substringBefore("/v1/accounts")
    val keyHash = KiffClient.messageHash(PlanqueClient.message(planqueBase, "t_01", "POST", "/v1/accounts/t_01/grants/g1/key", keyed.body!!, at))
    val draftHash = KiffClient.messageHash(KiffClient.requestMessage("t_01", "POST", "/v1/me/agent-drafts", sent.body!!, at))
    assertEquals("sha256:$draftHash", toPlanque.getValue("with"))
    assertEquals("sha256:$keyHash", toKiff.getValue("with"))
    assertTrue(transport.requestsTo(confirmRoute).isEmpty())
    assertEquals("dr_built", bodyOf(transport.requestsTo(reportRoute).single()).getValue("draft").jsonPrimitive.content)
  }

  // MARK: The Cards tafs cloud built from the agreed rules (built_cards, 3.2 step 4)

  /** tafs cloud's built draft, as it serves it: already its own canonical JSON here, every Card the card's draft's agent's. */
  private val builtBody = """{"agent_id":"refunds-1","cards":[{"grants":[{"action":"create_refund_repg"}],"id":"c-refund","subject":"refunds-1"}],"label":"Refunds","openings_digest":"od1"}"""

  private val builtAsk =
    """{"outcome":"sign","ask":{"id":"ask_1","step":"built_cards","scheme":"kiff.request.v1","message":"","reason":"Set up Refunds","key":"critical",
       "request":{"id":"draft","method":"POST","path":"/v1/me/agent-drafts","body":BODY}}}"""

  /** KIFF's own preview of exactly those bytes, asked for by this phone. */
  private val builtPreview = """{"openings_digest":"od1","card_title":"Refunds","cards":[{"id":"c-refund","lines":["May refund up to 5.00 EUR a call","Past that it's refused"]}]}"""

  private fun builtReads(preview: String = builtPreview, body: String = builtBody, draftRead: Pair<Int, String> = 200 to draft, held: String = grant()) {
    reads()
    transport.answer(grants, 200, """{"grants":[$held]}""")
    transport.answer(askRoute, 200, builtAsk.replace("BODY", body))
    transport.answer("GET /v1/me/agent-drafts/dr_1", draftRead.first, draftRead.second)
    transport.answer("POST /v1/me/agent-drafts/preview", 200, preview)
    transport.answer("POST /v1/me/agent-drafts", 200, """{"id":"dr_built","agent_id":"refunds-1","status":"confirmed"}""")
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
  }

  /**
   * The built Cards are shown in KIFF's words for exactly the bytes signed, on their own screen after the card's Approve; only that
   * screen's Approve signs, with the approval key, `kiff.request.v1` over KIFF's draft route and those bytes; the report names the
   * draft KIFF made. Fails when they're signed on the card's tap (plant: skip [AppModel.askBuiltCards]), or the report leaves out
   * KIFF's draft id.
   */
  @Test fun theBuiltCardsAreShownInKiffsWordsThenSignedByTheApprovalKeyAndReportedByKiffsDraft() = runTest {
    builtReads()
    val m = model()
    coachWithCard(m)
    val run = async { m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3") }
    runCurrent()
    // Shown, and nothing signed yet: KIFF's title and its lines for the one Card.
    val shown = m.builtCardsShown.value
    assertEquals("Refunds", shown?.title)
    assertEquals(listOf(listOf("May refund up to 5.00 EUR a call", "Past that it's refused")), shown?.lines)
    assertTrue("nothing signed before the screen's Approve", auth.asked.isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
    m.answerBuiltCards(true)
    run.await()
    assertNull(m.builtCardsShown.value)
    assertEquals(listOf("Set up Refunds"), auth.asked)
    val sent = transport.requestsTo("POST /v1/me/agent-drafts").single()
    assertEquals(builtBody, String(sent.body!!))
    val sig = fields(sent.headers.getValue("KIFF-Device-Signature"))
    val verify = Signature.getInstance("SHA256withECDSA")
    verify.initVerify(KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(signer.approvalPublicKeyDER)))
    verify.update(KiffClient.requestMessage("t_01", "POST", "/v1/me/agent-drafts", sent.body!!, sig.getValue("t")))
    assertTrue(verify.verify(Base64.getDecoder().decode(sig.getValue("v1"))))
    val report = bodyOf(transport.requestsTo(reportRoute).single())
    assertEquals("confirmed", report.getValue("result").jsonPrimitive.content)
    assertEquals("dr_built", report.getValue("draft").jsonPrimitive.content)
  }

  /** Cancel on the screen signs nothing, sends nothing to KIFF and reports nothing. Fails when Cancel is read as Approve. */
  @Test fun cancellingTheBuiltCardsSignsNothing() = runTest {
    builtReads()
    val m = model()
    coachWithCard(m)
    val run = async { m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3") }
    runCurrent()
    m.answerBuiltCards(false)
    run.await()
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
    assertTrue(transport.requestsTo(reportRoute).isEmpty())
  }

  /**
   * KIFF's own preview of the bytes is what's held: one with another digest, or a Card it left unworded, shows nothing and signs
   * nothing. Fails when tafs cloud's request is signed without the phone's own preview (plant: skip [SignCheck.draft]).
   */
  @Test fun builtCardsKiffDoesntWordForTheseBytesAreNeverShownOrSigned() = runTest {
    for (preview in listOf(builtPreview.replace("od1", "od2"), builtPreview.replace(""""lines":["May refund up to 5.00 EUR a call","Past that it's refused"]""", """"lines":[]"""))) {
      builtReads(preview)
      val m = model()
      coachWithCard(m)
      m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3")
      assertNull(preview, m.builtCardsShown.value)
      assertTrue(preview, auth.asked.isEmpty())
      assertTrue(preview, transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
      assertEquals(bot.tafs.app.model.CoachWords.ASK_NOT_THIS_CARDS, m.state.value.coachNotes["a1"])
    }
  }

  /**
   * Each of these is refused before anything is shown or signed, and the card says it isn't this card's: KIFF's preview with no
   * title of its own (the screen would be headed in tafs cloud's words), a draft for another agent at the top or on a Card, a key a
   * draft doesn't have, and the card's own draft unread from KIFF. Fails when any of these is shown (plant: drop that check).
   */
  @Test fun builtCardsThePhoneCantHoldToKiffAreNeverShownOrSigned() = runTest {
    val cases = listOf(
      "no title of KIFF's" to Triple(builtPreview.replace(""","card_title":"Refunds"""", ""), builtBody, 200 to draft),
      "another agent at the top" to Triple(builtPreview, builtBody.replace(""""agent_id":"refunds-1"""", """"agent_id":"other-1""""), 200 to draft),
      "another agent on a Card" to Triple(builtPreview, builtBody.replace(""""subject":"refunds-1"""", """"subject":"other-1""""), 200 to draft),
      "a key a draft doesn't have" to Triple(builtPreview, builtBody.replace(""""label":"Refunds"""", """"label":"Refunds","scope":"all""""), 200 to draft),
      "the card's draft unread" to Triple(builtPreview, builtBody, 500 to """{"error":"internal"}"""),
    )
    for ((name, c) in cases) {
      builtReads(c.first, c.second, c.third)
      val m = model()
      coachWithCard(m)
      m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3")
      assertNull(name, m.builtCardsShown.value)
      assertTrue(name, auth.asked.isEmpty())
      assertTrue(name, transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
      assertTrue(name, m.state.value.coachNotes["a1"] != null)
    }
  }

  /**
   * The phone never asks for `built_cards` for a grant in the owner's own Chrome, and tafs cloud answering it anyway signs nothing:
   * nothing drawn, no fingerprint, no draft sent, and the card says it isn't this card's. Fails when [AppModel]'s `builtCards`
   * drops its own-Chrome check (plant: remove `ownChrome(grantId)` there).
   */
  @Test fun builtCardsForAGrantInTheOwnersChromeAreNeverShownOrSigned() = runTest {
    request = request.dropLast(1) + ""","browser":{"driver":"extension","chrome":"chr_01HZX5","sites":["shop.example"]}}"""
    builtReads()
    val m = model()
    coachWithCard(m)
    m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3")
    assertNull(m.builtCardsShown.value)
    assertTrue("no fingerprint", auth.asked.isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts/preview").isEmpty())
    assertEquals(bot.tafs.app.model.CoachWords.ASK_NOT_THIS_CARDS, m.state.value.coachNotes["a1"])
  }

  /**
   * A grant this phone doesn't hold yet (not in planque's list) says nothing about its browser, so the built set is never asked
   * for it, and tafs cloud answering `built_cards` anyway signs nothing. Fails when an unheld grant reads as not own Chrome
   * (plant: `builtOffered` back to `!ownChrome`).
   */
  @Test fun builtCardsForAGrantThePhoneDoesntHoldAreNeverAskedOrSigned() = runTest {
    builtReads(held = "")
    val m = model()
    coachWithCard(m)
    m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3")
    val can = bodyOf(transport.requestsTo(askRoute).single())["can"].toString()
    assertFalse(can, can.contains("built_cards") || can.contains("built_combined"))
    assertNull(m.builtCardsShown.value)
    assertTrue("no fingerprint", auth.asked.isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts/preview").isEmpty())
  }

  // MARK: The built set is offered only to the shared bar, failing closed

  /**
   * Runs the card's Approve with [shown] as the digest the owner saw, and says whether the built set was asked for, drawn or sent.
   * A screen that comes up anyway is cancelled, so a broken check fails the row instead of hanging it.
   */
  private suspend fun kotlinx.coroutines.test.TestScope.builtAskedDrawnOrSent(shown: String? = digest): Boolean {
    val m = model()
    coachWithCard(m)
    val run = async { m.approveCoach(approvalComponent().copy(draft = "dr_1"), shown, "v3") }
    runCurrent()
    val drawn = m.builtCardsShown.value != null
    if (drawn) m.answerBuiltCards(false)
    run.await()
    val asked = transport.requestsTo(askRoute).any { r -> bodyOf(r)["can"].toString().let { "built_cards" in it || "built_combined" in it } }
    return drawn || asked || transport.requestsTo("POST /v1/me/agent-drafts").isNotEmpty() ||
      transport.requestsTo("POST /v1/me/agent-drafts/preview").isNotEmpty()
  }

  /** The bar's two that offer: a grant in no browser, and one in planque's hosted browser (a browser with no driver). */
  @Test fun theBuiltSetIsOfferedForAGrantInNoBrowserOrTheHostedOne() = runTest {
    builtReads()
    assertTrue("no browser", builtAskedDrawnOrSent())
  }

  @Test fun theBuiltSetIsOfferedForAGrantInPlanquesHostedBrowser() = runTest {
    request = request.dropLast(1) + ""","browser":{"sites":["shop.example"]}}"""
    builtReads()
    assertTrue("hosted: a browser with no driver", builtAskedDrawnOrSent())
  }

  @Test fun theBuiltSetIsOfferedForADriverWrittenOutAsNull() = runTest {
    request = request.dropLast(1) + ""","browser":{"driver":null,"sites":["shop.example"]}}"""
    builtReads()
    assertTrue("a driver written out as null is none", builtAskedDrawnOrSent())
  }

  /**
   * A driver this app doesn't read as hosted is never offered: the owner's own Chrome written another way, "hosted" written out,
   * an empty one, or one it doesn't know. Fails when the browser check is a deny-list again (plant: `!request.usesOwnChrome`).
   */
  @Test fun theBuiltSetIsNeverOfferedForADriverOtherThanNone() = runTest {
    val base = request
    for (driver in listOf("Extension", "hosted", "", "selenium")) {
      request = base.dropLast(1) + ""","browser":{"driver":"$driver","sites":["shop.example"]}}"""
      builtReads()
      assertFalse("driver \"$driver\"", builtAskedDrawnOrSent())
    }
  }

  /** A browser that doesn't read drops the grant, so the built set is never offered for it. */
  @Test fun theBuiltSetIsNeverOfferedForABrowserThatDoesntRead() = runTest {
    val base = request
    for (browser in listOf("\"chrome\"", "[\"extension\"]", "7")) {
      request = base.dropLast(1) + ""","browser":$browser}"""
      builtReads()
      assertFalse("browser $browser", builtAskedDrawnOrSent())
    }
  }

  /**
   * A grant whose digest isn't the hash of the request this phone shows is never offered the built set, even when the owner was
   * shown that same digest. Fails without the `digestMatches` check (plant: drop it from `builtOffered`).
   */
  @Test fun theBuiltSetIsNeverOfferedForAGrantWhoseDigestDoesntMatch() = runTest {
    val wrong = "ab".repeat(32)
    builtReads(held = grant(digest = wrong))
    assertFalse(builtAskedDrawnOrSent(shown = wrong))
  }

  /**
   * The built set is offered only for the digest the owner was shown: another one, or none, never. Fails without the shown digest
   * check (plant: drop `it.digest == shownDigest` from `builtOffered`).
   */
  @Test fun theBuiltSetIsNeverOfferedForADigestTheOwnerWasntShown() = runTest {
    builtReads()
    assertFalse("another digest", builtAskedDrawnOrSent(shown = "cd".repeat(32)))
    assertFalse("none shown", builtAskedDrawnOrSent(shown = null))
    assertFalse("an empty one", builtAskedDrawnOrSent(shown = ""))
  }

  /**
   * A re-ask of Setup's reads is never offered the built set, and neither is a grant whose re-ask doesn't read (it's dropped).
   * Fails without the re-ask check (plant: drop `it.setupReadsAsk == null` from `builtOffered`).
   */
  @Test fun theBuiltSetIsNeverOfferedForAReaskOfSetupsReads() = runTest {
    builtReads(held = grant(extra = ""","setup_reads_ask":{"tools":["list_charges"],"digest":"${"ef".repeat(32)}"}"""))
    assertFalse("a re-ask", builtAskedDrawnOrSent())
  }

  /**
   * The built set is held to the digest the owner was shown on the card, apart from the digest a step before re-read: on the key
   * path, after planque took the key, the steps read the grant as planque holds it now, but a grant whose digest moved is never
   * offered the built set. Fails when the offer reads the re-read digest (plant: `builtOffered(grantId, shownDigest)`).
   */
  @Test fun theBuiltSetIsHeldToTheDigestShownNotOneReadAgain() = runTest {
    builtReads()
    val m = model()
    coachWithCard(m)
    val run = async { m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3", builtShown = "ab".repeat(32)) }
    runCurrent()
    if (m.builtCardsShown.value != null) m.answerBuiltCards(false)
    run.await()
    val can = bodyOf(transport.requestsTo(askRoute).single())["can"].toString()
    assertFalse("a digest the owner wasn't shown: $can", "built_cards" in can || "built_combined" in can)
    assertTrue("the tools step stays: $can", "tools_and_cards" in can)
    assertTrue(transport.requestsTo("POST /v1/me/agent-drafts").isEmpty())
  }

  /** The key path hands the card's shown digest on for the built set after planque takes the key, never the digest read again. */
  @Test fun theKeyPathHoldsTheBuiltSetToTheDigestGiveKeyChecked() {
    val model = java.io.File("src/main/kotlin/bot/tafs/app/app/AppModel.kt").readText()
    val at = model.indexOf("if (!giveKey(grantId, shownDigest, key)) return false")
    assertTrue(at > 0)
    val after = model.substring(at, model.indexOf("return true", at))
    assertTrue(after, "approveCoach(c, digest, shownDraft, builtShown = shownDigest)" in after)
  }

  @Test fun theBuiltSetIsNeverOfferedForAReaskThatDoesntRead() = runTest {
    builtReads(held = grant(extra = ""","setup_reads_ask":7"""))
    assertFalse(builtAskedDrawnOrSent())
  }

  /** A second Approve on the screen does nothing: one fingerprint, one draft sent. Fails when an answer can be taken twice. */
  @Test fun approvingTheBuiltCardsTwiceSignsOnce() = runTest {
    builtReads()
    val m = model()
    coachWithCard(m)
    val run = async { m.approveCoach(approvalComponent().copy(draft = "dr_1"), digest, "v3") }
    runCurrent()
    m.answerBuiltCards(true)
    m.answerBuiltCards(true)
    run.await()
    assertEquals(1, auth.asked.size)
    assertEquals(1, transport.requestsTo("POST /v1/me/agent-drafts").size)
  }

  /** A new screen answers the one before it with Cancel, so an older ask is never signed by a later Approve. */
  @Test fun aSecondBuiltCardsScreenCancelsTheFirst() = runTest {
    val m = model()
    val first = async { m.askBuiltCards(BuiltCardsAsk("One", listOf(listOf("a")))) }
    runCurrent()
    val second = async { m.askBuiltCards(BuiltCardsAsk("Two", listOf(listOf("b")))) }
    runCurrent()
    assertEquals(false, first.await())
    assertEquals("Two", m.builtCardsShown.value?.title)
    m.answerBuiltCards(true)
    assertEquals(true, second.await())
  }

  /** `built_cards` signs a Card: a card marked as drawing a Card takes it, one marked as not never does. */
  @Test fun builtCardsIsAStepThatSignsACard() {
    assertTrue(AppModel.stepMatchesMark(true, "built_cards"))
    assertFalse(AppModel.stepMatchesMark(false, "built_cards"))
    assertTrue(AppModel.stepMatchesMark(null, "built_cards"))
  }

  @Test fun aStepIsSignedOnlyWhenItMatchesWhatTheCardDrew() {
    assertTrue("no mark: any step", AppModel.stepMatchesMark(null, "tools_and_cards"))
    assertTrue(AppModel.stepMatchesMark(true, "tools_and_cards"))
    assertTrue(AppModel.stepMatchesMark(true, "cards"))
    assertFalse("drawn as signed, asked to connect alone", AppModel.stepMatchesMark(true, "connect"))
    assertTrue(AppModel.stepMatchesMark(false, "connect"))
    assertFalse("drawn as next, asked to sign it now", AppModel.stepMatchesMark(false, "tools_and_cards"))
    assertFalse(AppModel.stepMatchesMark(false, "cards"))
  }

  @Test fun aCardDrawnAsNextIsNeverSignedWhenTheAskWouldSignItNow() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, toolsAndCards.replace("DIGEST", digest))
    val m = model()
    coachWithCard(m)
    val next = approvalComponent().copy(draft = "dr_1", signsRead = KiffClient.json.parseToJsonElement("""{"card":false,"words":"Its Card: you approve it next"}"""))
    m.approveCoach(next, digest, "v3")
    assertTrue("nothing signed", auth.asked.isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
    assertTrue(transport.requestsTo(confirmRoute).isEmpty())
    assertEquals(bot.tafs.app.model.VersionWords.OUT_OF_DATE_CARD, m.state.value.coachNotes["a1"])
  }

  @Test fun aCardDrawnAsSigningItsCardIsNeverSignedForTheConnectionAlone() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnect())
    val m = model()
    coachWithCard(m)
    val signing = approvalComponent().copy(draft = "dr_1", signsRead = KiffClient.json.parseToJsonElement("""{"card":true}"""))
    m.approveCoach(signing, digest, "v3")
    assertTrue("nothing signed", auth.asked.isEmpty())
    assertTrue(transport.requestsTo(approve).isEmpty())
  }

  @Test fun aCardWithNoDraftAsksForTheOldSteps() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, """{"outcome":"answered","answer":"already approved","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    m.approveCoach(approvalComponent(), digest, null)
    assertNull("no draft, no tools_and_cards", bodyOf(transport.requestsTo(askRoute).single())["can"])
  }

  @Test fun aKeyThatDidntConnectNeverHasItsCardConfirmed() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${keyGrant()}]}""")
    transport.answer(askRoute, 200, keyAndCards.replace("DIGEST", digestOf(keyRequest)))
    transport.answer(key, 200, keyGrant("failed"))
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"failed: the bank is not connected","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    assertFalse(m.approveCoachWithKey(approvalComponent().copy(draft = "dr_1"), digestOf(keyRequest), "v3", "test-key-0001"))
    assertTrue("no confirm for a key that didn't connect", transport.requestsTo(confirmRoute).isEmpty())
    val report = bodyOf(transport.requestsTo(reportRoute).single())
    assertEquals("not_connected", report.getValue("result").jsonPrimitive.content)
    assertEquals("failed", report.getValue("status").jsonPrimitive.content)
  }

  @Test fun answeredWithTheTwoStepsNothingIsSignedForItAndTheKeyGoesAsBefore() = runTest {
    windowsOpen()
    // tafs cloud with the step off answers the connect step: the phone signs none of it, gives the key, then asks again.
    reads()
    transport.answer(grants, 200, """{"grants":[${keyGrant()}]}""")
    transport.answer(askRoute, 200, """{"outcome":"sign","ask":{"id":"ask_0","step":"connect","message":"tafs.connect.v1|t_01|g1|${digestOf(keyRequest)}","reason":"Connect the bank","planque":{"grant":"g1","body":{"digest":"${digestOf(keyRequest)}"}}}}""")
    transport.answer(askRoute, 200, """{"outcome":"answered","answer":"already approved: the bank is connected","session":"s1","run":"r1"}""")
    transport.answer(key, 200, keyGrant("connected"))
    val m = model()
    coachWithCard(m)
    assertTrue(m.approveCoachWithKey(approvalComponent().copy(draft = "dr_1"), digestOf(keyRequest), "v3", "test-key-0001"))
    val asks = transport.requestsTo(askRoute)
    assertEquals(2, asks.size)
    assertTrue("the first asked for one signature", bodyOf(asks[0]).containsKey("can"))
    assertFalse("the two-step ask doesn't ask for the key's step again", bodyOf(asks[1])["can"].toString().contains("key_and_cards"))
    // The key goes as `giveKey` does: in the window its one fingerprint opened (`key` is routine at planque).
    assertTrue("the key went in a window", fields(transport.requestsTo(key).single().headers.getValue("Planque-Device-Signature")).let { it.containsKey("v2") && it["w"] == win })
    assertEquals("one fingerprint, the key's own", 1, auth.asked.size)
    assertTrue(transport.requestsTo(confirmRoute).isEmpty())
  }

  @Test fun aKeyAndCardsAskForAnotherDraftVersionOrGrantIsNeverSigned() = runTest {
    val wrong = listOf(
      keyAndCards.replace("DIGEST", digestOf(keyRequest)).replace("\"v3\"", "\"v4\""),
      keyAndCards.replace("DIGEST", digestOf(keyRequest)).replace("\"dr_1\"", "\"dr_2\""),
      keyAndCards.replace("DIGEST", digestOf(keyRequest)).replace("\"grant\":\"g1\"", "\"grant\":\"g2\""),
      keyAndCards.replace("DIGEST", "0".repeat(64)),
      keyAndCards.replace("DIGEST", digestOf(keyRequest)).replace("kiff.requests.v1", "tafs.setup.v1"),
      keyAndCards.replace("DIGEST", digestOf(keyRequest)).replace("\"message\":\"\"", "\"message\":\"tafs.cards.v1|t_01|dr_1|v3\""),
    )
    for (answer in wrong) {
      transport.reset()
      auth.asked.clear()
      reads()
      transport.answer(grants, 200, """{"grants":[${keyGrant()}]}""")
      transport.answer(askRoute, 200, answer)
      val m = model()
      coachWithCard(m)
      assertFalse(answer, m.approveCoachWithKey(approvalComponent().copy(draft = "dr_1"), digestOf(keyRequest), "v3", "test-key-0001"))
      assertTrue(answer, auth.asked.isEmpty())
      assertTrue(answer, transport.requestsTo(key).isEmpty())
      assertTrue(answer, transport.requestsTo(confirmRoute).isEmpty())
    }
  }

  @Test fun aCardWithNoDraftNeverAsksForOneSignature() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${keyGrant()}]}""")
    transport.answer(key, 200, keyGrant("connected"))
    transport.answer(askRoute, 200, """{"outcome":"answered","answer":"already approved: the bank is connected","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    assertTrue(m.approveCoachWithKey(approvalComponent(), digestOf(keyRequest), null, "test-key-0001"))
    assertFalse(bodyOf(transport.requestsTo(askRoute).single()).containsKey("can"))
  }

  // MARK: The secure connection sheet (docs/secure-connection.md)

  private val sheetRoute = "GET /v1/connect/grants/g1/sheet"
  private val sheet = """{"vendor":{"name":"Qonto","host":"thirdparty.qonto.com"},"title":"Secure connection to Qonto",
    "lines":[{"kind":"reads_only","text":"Read only: it can't pay, send or change anything in Qonto"},
             {"kind":"sealed","text":"Your key is sealed"},{"kind":"disconnect","text":"You can disconnect it any time"}],
    "paste":{"button":"Paste the key","what":"Paste the API key you created in Qonto","pasted":"Key …{last4}","cleared":"Clipboard cleared"},
    "details":{"title":"Details","lines":[{"label":"Header","value":"Authorization"}]},
    "legal":{"text":"By connecting, you agree to the {terms} and the {privacy}.","terms":{"words":"Terms","url":"https://kiff.dev/terms"},
             "privacy":{"words":"Privacy Policy","url":"https://kiff.dev/privacy"}},
    "button":"Connect","receipt":{"text":"Qonto connected · key …{last4}","disconnect":"Disconnect"}}"""

  @Test fun theSecureSheetsWordsAreTafsCloudsReadOncePerGrant() = runTest {
    reads()
    transport.answer(sheetRoute, 200, sheet)
    val m = model()
    m.loadSecureSheet("g1")
    m.loadSecureSheet("g1")
    assertEquals("read once", 1, transport.requestsTo(sheetRoute).size)
    assertTrue("read as this phone", transport.requestsTo(sheetRoute).single().headers["Planque-Device-Signature"] != null)
    val words = m.state.value.secureSheets.getValue("g1")
    assertEquals("Secure connection to Qonto", words.title)
    assertEquals(listOf("reads_only", "sealed", "disconnect"), words.lines.map { it.kind })
    assertEquals("Paste the key", words.paste.button)
  }

  @Test fun aSheetThatCantBeReadSaysWhyAndTheSheetStaysAsBefore() = runTest {
    reads()
    transport.answer(sheetRoute, 404, """{"error":"not_found"}""")
    val m = model()
    m.loadSecureSheet("g1")
    assertNull(m.state.value.secureSheets["g1"])
    assertTrue(m.state.value.secureSheetErrors["g1"] != null)
  }

  @Test fun afterAPasteTheSheetSaysWhatToDoInTafsCloudsWordsAndConnectIsRightUnderTheKey() {
    val next = KiffClient.json.decodeFromString<bot.tafs.app.kiff.SecureSheet>(
      sheet.replace(""""cleared":"Clipboard cleared"}""", """"cleared":"Clipboard cleared","next":"Key pasted. Tap Connect."}"""),
    )
    assertEquals("Key pasted. Tap Connect.", next.paste.next)
    assertNull("a tafs cloud from before it sends none, and nothing is drawn", KiffClient.json.decodeFromString<bot.tafs.app.kiff.SecureSheet>(sheet).paste.next)
    // On the sheet, Connect comes right under the pasted key, with the legal line just above it, and Details after it.
    val view = java.io.File("src/main/kotlin/bot/tafs/app/views/SecureKeySheet.kt").readText()
    val connect = view.indexOf("{ actions.give(grant, key) }")
    assertTrue(connect > view.indexOf("sheet.paste.next"))
    assertTrue(view.indexOf("sheet.legal?.let") in view.indexOf("sheet.paste.next")..connect)
    assertTrue(connect < view.indexOf("sheet.details?.let"))
  }

  @Test fun onlyTheLast4OfAPastedKeyShowAndTheVendorIsTafsCloudsName() {
    val words = KiffClient.json.decodeFromString<bot.tafs.app.kiff.SecureSheet>(sheet)
    assertEquals("the outer whitespace a paste adds isn't the key's", "sk_live_abcd1234", bot.tafs.app.model.SecureSheetWords.cleaned("  sk_live_abcd1234\n"))
    assertEquals("Key …1234", bot.tafs.app.model.SecureSheetWords.pasted(words, "sk_live_abcd1234"))
    assertEquals("Qonto connected · key …1234", bot.tafs.app.model.SecureSheetWords.receipt(words, "1234"))
    assertEquals("a key under 12 characters shows none of itself", "Key …", bot.tafs.app.model.SecureSheetWords.pasted(words, "abcd-1234"))
  }

  @Test fun withTheSecureSheetOpenTheKeyEndsOnItsReceiptWithTheLast4Only() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${keyGrant()}]}""")
    transport.answer(key, 200, keyGrant("connected"))
    transport.answer(sheetRoute, 200, sheet)
    val m = model()
    m.loadConnectApps()
    m.openReplaceKey(m.state.value.grants.single())
    m.loadSecureSheet("g1")
    assertTrue(m.giveKeyOnSheet("g1", digestOf(keyRequest), "test-key-0001"))
    assertEquals("the sheet stays open on its receipt", "g1", m.state.value.listApproval)
    assertEquals(bot.tafs.app.app.KeyReceipt("g1", "0001"), m.state.value.keyReceipt)
    assertFalse("the key is kept nowhere in the app's state", m.state.value.toString().contains("test-key-0001"))
    m.closeListApproval()
    assertNull("nothing keeps the last 4 after the sheet closes", m.state.value.keyReceipt)
  }

  @Test fun readOnlyHoldsOnlyWhenTheGrantThisPhoneSignsListsReadsAlone() {
    val words = KiffClient.json.decodeFromString<bot.tafs.app.kiff.SecureSheet>(sheet)
    fun grant(tools: String) = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>(
      """{"id":"g1","status":"pending","digest":"d","request":{"kind":"api_key","server":"https://thirdparty.qonto.com","agent":"a","tools":[$tools]}}""",
    )
    assertTrue(bot.tafs.app.model.SecureSheetWords.firstLineHolds(words, grant("""{"tool":"list","read_only":true},{"tool":"get","read_only":true}""")))
    assertFalse("a write among them", bot.tafs.app.model.SecureSheetWords.firstLineHolds(words, grant("""{"tool":"list","read_only":true},{"tool":"pay","read_only":false}""")))
    assertFalse("a tool with no flag", bot.tafs.app.model.SecureSheetWords.firstLineHolds(words, grant("""{"tool":"list","read_only":true},{"tool":"pay"}""")))
    assertFalse("no tools at all", bot.tafs.app.model.SecureSheetWords.firstLineHolds(words, grant("")))
    val mayChange = words.copy(lines = words.lines.map { if (it.kind == "reads_only") it.copy(kind = "may_change") else it })
    assertTrue("a sheet that says it may change things claims nothing to check", bot.tafs.app.model.SecureSheetWords.firstLineHolds(mayChange, grant("")))
  }

  @Test fun theSheetHasNoTypingFieldAndClearsTheClipboardOnPaste() {
    val view = java.io.File("src/main/kotlin/bot/tafs/app/views/SecureKeySheet.kt").readText()
    assertFalse("never a typing field", view.contains("TextField"))
    assertTrue("the clipboard is cleared once read", view.contains("clearPrimaryClip()"))
    assertTrue("only the last 4 are drawn", view.contains("SecureSheetWords.pasted(sheet, key)"))
  }

  @Test fun anApprovalWhoseConnectionIsDoneShowsItsLineNotTheConnectionAgain() {
    val c = KiffClient.json.decodeFromString<SetupComponent>(
      """{"type":"approval","id":"a2","grant":"g1","draft":"dr_1","connection":{"done":true,"words":"Qonto is connected (read only)"}}""",
    )
    assertEquals("Qonto is connected (read only)", c.connection!!.words)
    val views = java.io.File("src/main/kotlin/bot/tafs/app/views/CoachViews.kt").readText().replace("\r", "")
    val card = views.substring(views.indexOf("private fun ApprovalCard("))
    assertTrue("planque's text only while not done", card.contains("if (done == null) {\n          Text(grant.text"))
  }

  /** The key sheet says the host the key is used with: the server's, never the vendor's name. */
  @Test fun theKeySheetNamesTheServersHostNotTheVendorsName() {
    fun grant(server: String) = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>(
      """{"id":"g1","status":"pending","vendor":"Qonto","digest":"d","request":{"kind":"api_key","server":"$server","agent":"a"}}""",
    )
    assertEquals("thirdparty.qonto.com", grant("https://thirdparty.qonto.com/v2").keyHost)
    assertEquals("api.example-bank.test", grant("api.example-bank.test").keyHost)
    assertEquals("Qonto", grant("https://thirdparty.qonto.com/v2").vendor)
  }

  /** The chat never takes a secret: Coach's approval card has no text field at all, so no key can be typed into it. */
  @Test fun coachsApprovalCardHasNoFieldForAKey() {
    val views = java.io.File("src/main/kotlin/bot/tafs/app/views/CoachViews.kt").readText()
    val start = views.indexOf("private fun ApprovalCard(")
    val end = views.indexOf("\nprivate fun ", start + 1).takeIf { it > 0 } ?: views.length
    val card = views.substring(start, end)
    assertTrue(start >= 0)
    assertFalse("no text field on Coach's card", card.contains("TextField("))
    assertFalse("nothing marked secret on Coach's card", card.contains(".secret()"))
    assertTrue("it opens the key sheet instead", card.contains("actions.openKeySheet("))
  }

  @Test fun aKeyNotConfirmedOnCoachsCardGivesNothingAndAnswersNothing() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${keyGrant()}]}""")
    val m = model()
    coachWithCard(m)
    auth.confirms = false
    assertFalse(m.approveCoachWithKey(approvalComponent(), digestOf(keyRequest), null, "test-key-1"))
    assertTrue(transport.requestsTo(key).isEmpty())
    assertTrue("the card isn't answered", transport.requestsTo(askRoute).isEmpty())
    assertEquals("Not done: it wasn't confirmed.", m.state.value.coachNotes[bot.tafs.app.model.ConnectWords.cardKey("g1")])
  }

  @Test fun disconnectingConfirmsThenDeletesThenReadsAgain() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant(status = "connected")}]}""")
    transport.answer("DELETE /v1/accounts/t_01/grants/g1", 200, grant("g1", "disconnected"))
    val m = model()
    m.refreshConnections()
    assertTrue(m.disconnect("g1"))
    assertEquals("no taf listed: the question names the vendor alone", listOf("Remove access to mcp.stripe.com?"), auth.asked)
    assertEquals(1, transport.requestsTo("DELETE /v1/accounts/t_01/grants/g1").size)
    assertTrue("read again", transport.requestsTo(grants).size >= 2)
    auth.confirms = false
    assertFalse(m.disconnect("g1"))
    assertEquals(1, transport.requestsTo("DELETE /v1/accounts/t_01/grants/g1").size)
  }

  // A live test (154): a removal planque made still showed "Connected" until the sheet was closed. When planque's answer is lost
  // (an error or a dropped connection), the grants are read again anyway, so the state says what planque has, not the old row.
  @Test fun aRemovalWhoseAnswerIsLostReadsTheGrantsAgain() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant(status = "connected")}]}""")
    val m = model()
    m.refreshConnections()
    val before = transport.requestsTo(grants).size
    transport.answer(grants, 200, """{"grants":[${grant(status = "disconnected")}]}""")
    transport.drop("DELETE /v1/accounts/t_01/grants/g1")
    assertFalse(m.disconnect("g1"))
    assertEquals(1, transport.requestsTo("DELETE /v1/accounts/t_01/grants/g1").size)
    assertTrue("read again after the lost answer", transport.requestsTo(grants).size > before)
    assertEquals("disconnected", m.state.value.grants.first { it.id == "g1" }.status)
  }

  // A live test: while a removal was on its way, Connect apps still said "Connected ✓". The removal is the state's, from the
  // fingerprint until the list was read again, so its app and its row say "Removing access…"; no second removal starts.
  @Test fun aRemovalOnItsWayIsTheStatesUntilTheListIsReadAgain() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant(status = "connected")}]}""")
    transport.answer("DELETE /v1/accounts/t_01/grants/g1", 200, grant("g1", "disconnected"))
    val m = model()
    m.refreshConnections()
    assertNull(m.state.value.disconnecting)
    transport.hold("DELETE /v1/accounts/t_01/grants/g1")
    val removal = async { m.disconnect("g1") }
    runCurrent()
    assertEquals("g1", m.state.value.disconnecting)
    assertFalse("one removal at a time", m.disconnect("g1"))
    transport.release("DELETE /v1/accounts/t_01/grants/g1")
    assertTrue(removal.await())
    assertNull(m.state.value.disconnecting)
    assertEquals(1, transport.requestsTo("DELETE /v1/accounts/t_01/grants/g1").size)
    // A fingerprint refused: no removal, and nothing left saying one is on its way.
    auth.confirms = false
    assertFalse(m.disconnect("g1"))
    assertNull(m.state.value.disconnecting)
  }

  // MARK: Plain words for ending access ("connection" and "disconnect" assume too much)

  @Test fun aRequestNotAnsweredIsCancelledAndASignInNeverBackTooElseAccessIsRemoved() {
    fun g(status: String, extra: String = "") = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>(grant("g1", status, extra = ",\"vendor\":\"Stripe\"$extra"))
    val words = bot.tafs.app.model.ConnectionWords
    val pending = g("pending")
    assertTrue(pending.cancellable)
    assertEquals("Cancel the request", words.endButton(pending))
    assertEquals("Cancel the request", words.cancelButton(pending))
    assertEquals("Cancel the request for Stripe?", words.cancelTitle(pending))
    val waiting = g("approved", ",\"signed_in\":false")
    assertTrue(waiting.waitingSignIn && waiting.cancellable)
    assertEquals("Cancel the sign-in to Stripe?", words.cancelTitle(waiting))
    val connected = g("connected")
    assertFalse(connected.cancellable)
    assertEquals("Remove access", words.endButton(connected))
    // Pending, but holding a sign-in already, or connected by this phone since: not a request to cancel (as iOS reads it).
    assertFalse(g("pending", ",\"signed_in\":true").pendingRequest)
    assertFalse(pending.copy(connectedNow = true).pendingRequest)
    listOf("approved", "failed", "disconnected", "listed").forEach { assertFalse(it, g(it).pendingRequest) }
  }

  @Test fun removingAKeysAccessSaysTheKeyIsDeletedFromTafsNeverRevokedAtTheVendor() {
    val words = bot.tafs.app.model.ConnectionWords
    val key = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>(keyGrant("connected"))
    assertTrue(key.takesKey)
    val body = words.disconnectBody(key, "Overdue invoices")
    // Deleted once no taf uses it: a key another taf's connection shares stays for that taf.
    assertTrue(body, body.contains("The key is deleted from tafs once no taf uses it."))
    assertFalse(body, body.contains("The key is deleted from tafs."))
    assertFalse(body, body.contains("revoked"))
    assertFalse(body, body.contains("leave KIFF"))
    // A sign-in, by contrast, is revoked at the vendor once no other taf uses the same account there.
    val signIn = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>(grant("g1", "connected", extra = ",\"vendor\":\"Stripe\""))
    assertTrue(words.disconnectBody(signIn, null).contains("the sign-in is revoked at Stripe"))
  }

  // MARK: A removed taf takes its connections with it (they once stayed connected and Coach offered them again)

  @Test fun theRemoveQuestionSaysWhatGoesWithItInTafsCloudsWordsBeforeTheFingerprint() = runTest {
    reads()
    transport.answer(
      "GET /v1/home", 200,
      """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"working","status":"active","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""",
    )
    transport.answer("GET /v1/tafs/taf_1/removal", 200, """{"taf":"taf_1","goes":["Qonto"],"stays":[{"app":"Stripe","used_by":["Chargebacks"]}],"words":"Qonto goes with it. Stripe stays: Chargebacks uses it."}""")
    val m = model()
    m.refresh()
    assertEquals("Qonto goes with it. Stripe stays: Chargebacks uses it.", m.removalWords("refunds-1"))
    assertTrue("read only: nothing is asked, ended or removed", auth.asked.isEmpty())
    assertTrue(transport.requests.none { it.method == "DELETE" || it.method == "POST" && it.url.contains("/v1/tafs/") })
    // A tafs cloud from before the route, or with nothing to say: the question says only that the taf goes.
    transport.answer("GET /v1/tafs/taf_1/removal", 404, """{"error":"not_found"}""")
    assertNull(m.removalWords("refunds-1"))
  }

  private val halfMade = """{"tafs":[],"others":[],"removing":[],"setting_up":[{"name":"Invoicing day test","kiff_agent":"inv-1","color":2,""" +
    """"discard":{"cards":["c9"],"words":{"button":"Discard","title":"Discard this setup?","text":"Its Card is revoked and the chat that set it up ends. Nothing runs.","yes":"Discard","no":"Keep it"}}}]}"""

  @Test fun discardingATafBeingSetUpRevokesItsCardsThenAsksTafsCloudSignedAndReadsHomeAgain() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, halfMade)
    transport.answer("POST /v1/me/mandates/c9/revoke", 200)
    transport.answer("POST /v1/home/setting-up/inv-1/discard", 200, """{"discarded":true,"kiff_agent":"inv-1"}""")
    val m = model()
    m.refresh()
    assertEquals("Discard", m.state.value.settingUp.single().discard?.words?.button)
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[],"setting_up":[]}""")
    assertTrue(m.discardSetup("inv-1"))
    // The fingerprint first, under tafs cloud's question; then the Card at KIFF; then tafs cloud, signed as a removal is.
    assertEquals(listOf("Discard this setup?"), auth.asked)
    val revoke = transport.requests.indexOfFirst { it.url.endsWith("/v1/me/mandates/c9/revoke") }
    val discard = transport.requests.indexOfFirst { it.url.endsWith("/v1/home/setting-up/inv-1/discard") }
    assertTrue("the Card is revoked before tafs cloud is asked", revoke in 0 until discard)
    assertTrue(transport.requests[discard].headers.getValue("KIFF-Device-Signature").contains(",v1="))
    assertTrue("Home is read again, and lists it no more", m.state.value.settingUp.isEmpty())
  }

  @Test fun aCardKiffDidntRevokeIsSaidWithTafsCloudsRefusal() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, halfMade)
    transport.answer("POST /v1/me/mandates/c9/revoke", 500, """{"error":"internal"}""")
    // tafs cloud checks KIFF itself and refuses while a Card is in force: it decides, and the phone says both.
    transport.answer("POST /v1/home/setting-up/inv-1/discard", 409, """{"error":"1 Card still in force on this agent: revoke it first","code":"cards_in_force","cards":["c9"]}""")
    val m = model()
    m.refresh()
    assertFalse(m.discardSetup("inv-1"))
    assertEquals(1, transport.requestsTo("POST /v1/home/setting-up/inv-1/discard").size)
    val said = m.state.value.lastError!!
    assertTrue(said, said.startsWith(Words.Taf.Remove.cardsLeft(count = 1)))
    assertEquals("still listed until tafs cloud drops it", 1, m.state.value.settingUp.size)
  }

  @Test fun aCardOnlyTafsCloudsRefusalNamesIsRevokedOnTheNextTry() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, halfMade)
    transport.answer("POST /v1/me/mandates/c9/revoke", 200)
    // A Card confirmed after Home was read: only the refusal names it.
    transport.answer("POST /v1/home/setting-up/inv-1/discard", 409, """{"error":"1 Card still in force on this agent: revoke it first","code":"cards_in_force","cards":["c10"]}""")
    val m = model()
    m.refresh()
    val homeReads = transport.requestsTo("GET /v1/home").size
    assertFalse(m.discardSetup("inv-1"))
    assertTrue("Home is read again after the refusal", transport.requestsTo("GET /v1/home").size > homeReads)
    assertTrue("no second ask on the same signature", transport.requestsTo("POST /v1/home/setting-up/inv-1/discard").size == 1)
    // The next tap revokes the Card the refusal named, then asks again with its own fingerprint.
    transport.answer("POST /v1/me/mandates/c10/revoke", 200)
    transport.answer("POST /v1/home/setting-up/inv-1/discard", 200, """{"discarded":true,"kiff_agent":"inv-1"}""")
    assertTrue(m.discardSetup("inv-1"))
    assertEquals(1, transport.requestsTo("POST /v1/me/mandates/c10/revoke").size)
    assertEquals(2, auth.asked.size)
  }

  @Test fun onceTafsCloudDropsItNoCardIsSaidLeftEvenIfARevokeFailed() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, halfMade)
    // Already revoked on an earlier try: KIFF refuses the revoke, and tafs cloud, which checks, drops it.
    transport.answer("POST /v1/me/mandates/c9/revoke", 409, """{"error":"already revoked"}""")
    transport.answer("POST /v1/home/setting-up/inv-1/discard", 200, """{"discarded":true,"kiff_agent":"inv-1"}""")
    val m = model()
    m.refresh()
    assertTrue(m.discardSetup("inv-1"))
    assertNull(m.state.value.lastError)
  }

  @Test fun aClosedPromptDiscardsNothingAndSaysSo() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, halfMade)
    val m = model()
    m.refresh()
    auth.fails = bot.tafs.app.signing.PromptClosed()
    assertFalse(m.discardSetup("inv-1"))
    assertEquals("Not discarded. Nothing changed.", m.state.value.lastError)
    assertTrue(transport.requests.none { it.method == "POST" && (it.url.contains("/discard") || it.url.contains("/revoke")) })
    assertEquals(1, m.state.value.settingUp.size)
  }

  @Test fun aFingerNotRecognizedDiscardsNothingAndSaysTryAgain() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, halfMade)
    val m = model()
    m.refresh()
    auth.confirms = false
    assertFalse(m.discardSetup("inv-1"))
    assertEquals(Words.Approval.notRecognized, m.state.value.lastError)
    assertTrue(transport.requests.none { it.method == "POST" && (it.url.contains("/discard") || it.url.contains("/revoke")) })
  }

  @Test fun withoutTafsCloudsDiscardNothingIsAskedOrSent() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[],"setting_up":[{"name":"Invoicing day test","kiff_agent":"inv-1","color":2}]}""")
    val m = model()
    m.refresh()
    assertNull(m.state.value.settingUp.single().discard)
    assertFalse(m.discardSetup("inv-1"))
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requests.none { it.method == "POST" && (it.url.contains("/discard") || it.url.contains("/revoke")) })
  }

  @Test fun removingATafLeavesItsConnectionsToTafsCloudUnderTheSameConfirmation() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"working","status":"active","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    transport.answer(grants, 200, """{"grants":[${grant("g1", "connected")}]}""")
    transport.answer("POST /v1/me/mandates/c1/revoke", 200)
    transport.answer("DELETE /v1/tafs/taf_1", 200, """{"done":true,"removed":["schedule","connections"],"failed":[]}""")
    val m = model()
    m.refresh()
    m.refreshConnections()
    val words = m.removeTaf("refunds-1")!!
    // One confirmation, the removal's. tafs cloud ends the connections; the phone sends none of its own.
    assertEquals(listOf("Remove Refunds for good"), auth.asked)
    assertTrue("no disconnect from the phone", transport.requests.none { it.method == "DELETE" && it.url.contains("/grants/") })
    assertEquals(1, transport.requestsTo("DELETE /v1/tafs/taf_1").size)
    assertTrue(words, words.startsWith("Its Cards are revoked in KIFF. Its access to apps is removed."))
  }

  @Test fun connectionsTafsCloudCouldntEndAreNamedAndTheRemovalTriesAgain() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"working","status":"active","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    transport.answer("POST /v1/me/mandates/c1/revoke", 200)
    transport.answer("DELETE /v1/tafs/taf_1", 200, """{"done":false,"removed":["schedule"],"failed":["connections"]}""")
    val m = model()
    m.refresh()
    val words = m.removeTaf("refunds-1")!!
    assertTrue(words, words.contains("Not finished: its access to apps couldn't be removed."))
    assertFalse(words, words.contains("Its access to apps is removed."))
  }

  @Test fun aRemovalThatEndedNoConnectionSaysNothingOfThem() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"working","status":"active","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    transport.answer("POST /v1/me/mandates/c1/revoke", 200)
    transport.answer("DELETE /v1/tafs/taf_1", 200, """{"done":true,"removed":["schedule"],"failed":[]}""")
    val m = model()
    m.refresh()
    val words = m.removeTaf("refunds-1")!!
    assertFalse(words, words.contains("access to apps"))
  }

  /** Refunds asked for g1; Chargebacks, when listed, draws on its refund tool through its own Card. */
  private fun sharedHome(withChargebacks: Boolean) =
    """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"working","status":"active","card":{"ids":["c1"],"active":true}}""" +
      (if (withChargebacks) "," + """{"id":"taf_2","name":"Chargebacks","kiff_agent":"chargebacks-1","color":2,"state":"working","status":"active",""" +
        """"card":{"ids":["c2"],"active":true,"rules":[{"action":"create_refund_repg","label":"Refund a payment","outside":"hold","window":"day"}]}}""" else "") +
      """],"others":[],"removing":[]}"""

  @Test fun aConnectedAppListsItsConnectionsEachWithItsTafOrNone() = runTest {
    reads()
    transport.answer(
      "GET /v1/home", 200,
      """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"working","status":"active","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""",
    )
    val gone = """{"server":"","agent":"invoice-reminders-x","tools":[]}"""
    transport.answer(
      grants, 200,
      """{"grants":[${grant("g1", "connected", extra = ",\"entry\":\"connector:composio:stripe\"")},{"id":"g4","status":"connected","text":"","digest":"","entry":"connector:composio:stripe","request":$gone,"events":[]},{"id":"g5","status":"disconnected","text":"","digest":"","entry":"connector:composio:stripe","request":$gone,"events":[]}]}""",
    )
    val m = model()
    m.refresh()
    m.refreshConnections()
    val app = bot.tafs.app.kiff.ConnectApps.App(entry = "connector:composio:stripe", title = "Stripe", state = "connected")
    val listed = bot.tafs.app.views.connectionsOf(m.state.value, app)
    // The live ones: Refunds', and one whose taf is gone (no taf uses it); a disconnected one isn't listed.
    assertEquals(listOf("g1", "g4"), listed.map { it.id })
    assertEquals("Refunds", m.state.value.tafs.firstOrNull { it.id == listed[0].request.agent }?.name)
    assertNull(m.state.value.tafs.firstOrNull { it.id == listed[1].request.agent })
  }

  /** Disconnect names the one taf it ends, says other tafs' connections stay, and the fingerprint prompt asks the same. */
  @Test fun disconnectNamesTheOneTafItEndsInTheConfirmAndThePrompt() = runTest {
    val g = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>(grant("g1", "connected", extra = ",\"vendor\":\"Stripe\""))
    assertEquals("Remove access to Stripe for Invoice reminders?", bot.tafs.app.model.ConnectionWords.disconnectTitle(g, "Invoice reminders"))
    assertEquals("Remove access to Stripe?", bot.tafs.app.model.ConnectionWords.disconnectTitle(g, null))
    val body = bot.tafs.app.model.ConnectionWords.disconnectBody(g, "Invoice reminders")
    assertTrue(body, body.startsWith("Invoice reminders' Stripe tools stop working.") && body.contains("Other tafs that use Stripe keep their access."))
    // Another taf whose Card draws on these tools stops too, and is named (tafs#546).
    assertEquals("Remove access to Stripe for Refunds? Chargebacks stops too.", bot.tafs.app.model.ConnectionWords.disconnectTitle(g, "Refunds", listOf("Chargebacks")))
    val shared = bot.tafs.app.model.ConnectionWords.disconnectBody(g, "Refunds", listOf("Chargebacks"))
    assertTrue(shared, shared.contains("Chargebacks' Card also uses these tools, so it stops too."))
    assertEquals("Coach's", bot.tafs.app.model.Words.possessive("Coach"))
    assertTrue(bot.tafs.app.model.ConnectionWords.disconnectBody(g, null).startsWith("No taf uses Stripe now."))
    // The fingerprint prompt: the taf the connection was set up for, by name.
    reads()
    transport.answer(
      "GET /v1/home", 200,
      """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"working","status":"active","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""",
    )
    transport.answer(grants, 200, """{"grants":[${grant("g1", "connected", extra = ",\"vendor\":\"Stripe\"")}]}""")
    transport.answer("DELETE /v1/accounts/t_01/grants/g1", 200, grant("g1", "disconnected"))
    val m = model()
    m.refresh()
    m.refreshConnections()
    assertTrue(m.disconnect("g1"))
    assertEquals(listOf("Remove access to Stripe for Refunds?"), auth.asked)
  }

  /** The fingerprint prompt names another taf whose Card draws on the connection's tools: it stops too. */
  @Test fun disconnectsPromptNamesAnotherTafWhoseCardUsesTheTools() = runTest {
    reads()
    transport.answer("GET /v1/home", 200, sharedHome(withChargebacks = true))
    transport.answer(grants, 200, """{"grants":[${grant("g1", "connected", extra = ",\"vendor\":\"Stripe\"")}]}""")
    transport.answer("DELETE /v1/accounts/t_01/grants/g1", 200, grant("g1", "disconnected"))
    val m = model()
    m.refresh()
    m.refreshConnections()
    assertTrue(m.disconnect("g1"))
    assertEquals(listOf("Remove access to Stripe for Refunds? Chargebacks stops too."), auth.asked)
  }

  @Test fun planquesOwnRefusalsSayWhatHappened() {
    assertNotNull(PlanqueError.NotSigning.message)
  }

  // MARK: An app's event on the dial: the owner approves its filters, planque subscribes them, tafs cloud records it

  private val knobRoute = "GET /v1/tafs/taf_1/knob"
  private val record = "POST /v1/tafs/taf_1/knob/subscriptions"
  private val eventTriggers = "POST /v1/accounts/t_01/grants/gs/triggers"
  private val filters = """{"pipeline":"sales","amount_over":500}"""
  private fun eventKnob(state: String = "needed", config: String = filters, subscription: String? = null) =
    """{"version":7,"wakes":[{"id":"trg_e","kind":"app_event","grant":"gs","label":"New deal","words":"A won deal in HubSpot starts a check.","ok":"approve",
        "approval":{"state":"$state","grant":"gs","event":"HUBSPOT_DEAL_WON","config":$config${subscription?.let { ""","subscription":"$it"""" } ?: ""}}}],"rim":{}}"""

  @Test fun anApprovedEventIsSubscribedAtPlanqueThenRecordedByTafsCloudForThatVersion() = runTest {
    windowsOpen()
    val m = slackModel()
    transport.answer(knobRoute, 200, eventKnob())
    transport.answer(knobRoute, 200, eventKnob())
    transport.answer(knobRoute, 200, eventKnob("approved", subscription = "sub_1"))
    transport.answer(eventTriggers, 201, """{"id":"sub_1"}""")
    transport.answer(record, 200, eventKnob("approved", subscription = "sub_1"))
    m.loadKnob("refunds-1")
    assertTrue(m.approveKnobEvent("refunds-1", "trg_e"))
    assertEquals("one confirmation, in tafs cloud's words for it", listOf("A won deal in HubSpot starts a check."), auth.asked)
    val sub = transport.requestsTo(eventTriggers).single()
    assertEquals(
      "the account, the event and its filters as tafs cloud gave them",
      KiffClient.json.parseToJsonElement("""{"account":"ca_1","slug":"HUBSPOT_DEAL_WON","config":$filters}"""),
      KiffClient.json.parseToJsonElement(String(sub.body!!)),
    )
    assertTrue("device-signed", sub.headers.containsKey("Planque-Device-Signature"))
    val recorded = transport.requestsTo(record).single()
    assertEquals(KiffClient.json.parseToJsonElement("""{"trigger":"trg_e","subscription":"sub_1","version":7}"""), KiffClient.json.parseToJsonElement(String(recorded.body!!)))
    assertTrue("planque first", transport.requests.indexOf(sub) < transport.requests.indexOf(recorded))
    assertEquals("the dial as tafs cloud has it", "approved", m.state.value.knobs.getValue("refunds-1").item("trg_e")!!.approval!!.state)
    assertTrue(m.state.value.approvingEvent.isEmpty())
  }

  @Test fun anEventWhoseFiltersChangedSinceTheyWereShownIsNeverApproved() = runTest {
    val m = slackModel()
    transport.answer(knobRoute, 200, eventKnob())
    transport.answer(knobRoute, 200, eventKnob(config = """{"pipeline":"all"}"""))
    m.loadKnob("refunds-1")
    assertFalse(m.approveKnobEvent("refunds-1", "trg_e"))
    assertTrue("nothing asked", auth.asked.isEmpty())
    assertTrue(transport.requestsTo(eventTriggers).isEmpty())
    assertEquals(bot.tafs.app.model.KnobWords.EVENT_CHANGED, m.state.value.knobErrors["refunds-1"])
  }

  @Test fun theSameFiltersInAnotherKeyOrderAreTheSameFilters() = runTest {
    val m = slackModel()
    transport.answer(knobRoute, 200, eventKnob())
    transport.answer(knobRoute, 200, eventKnob(config = """{"amount_over":500,"pipeline":"sales"}"""))
    transport.answer(eventTriggers, 201, """{"id":"sub_1"}""")
    transport.answer(record, 200, eventKnob("approved", subscription = "sub_1"))
    m.loadKnob("refunds-1")
    assertTrue(m.approveKnobEvent("refunds-1", "trg_e"))
  }

  @Test fun anOwnerWhoDoesNotConfirmApprovesNoEvent() = runTest {
    val m = slackModel()
    transport.answer(knobRoute, 200, eventKnob())
    m.loadKnob("refunds-1")
    auth.confirms = false
    assertFalse(m.approveKnobEvent("refunds-1", "trg_e"))
    assertTrue(transport.requestsTo(eventTriggers).isEmpty())
    assertTrue(transport.requestsTo(record).isEmpty())
  }

  @Test fun aSubscriptionTafsCloudDidntRecordIsRecordedAgainWithoutAskingOrSubscribingTwice() = runTest {
    windowsOpen()
    val m = slackModel()
    repeat(4) { transport.answer(knobRoute, 200, eventKnob()) }
    transport.answer(knobRoute, 200, eventKnob("approved", subscription = "sub_1"))
    transport.answer(eventTriggers, 201, """{"id":"sub_1"}""")
    transport.answer(record, 503, """{"error":"try again"}""")
    transport.answer(record, 200, eventKnob("approved", subscription = "sub_1"))
    m.loadKnob("refunds-1")
    assertFalse(m.approveKnobEvent("refunds-1", "trg_e"))
    assertEquals("still needed, as tafs cloud says", "needed", m.state.value.knobs.getValue("refunds-1").item("trg_e")!!.approval!!.state)
    assertTrue(m.approveKnobEvent("refunds-1", "trg_e"))
    assertEquals("asked once", 1, auth.asked.size)
    assertEquals("subscribed once", 1, transport.requestsTo(eventTriggers).size)
    assertEquals(listOf("sub_1", "sub_1"), transport.requestsTo(record).map { KiffClient.json.parseToJsonElement(String(it.body!!)).jsonObject.getValue("subscription").jsonPrimitive.content })
  }

  @Test fun aRefusalFromPlanqueIsSaidInPlainWordsNeverItsOwn() = runTest {
    val m = slackModel()
    transport.answer(knobRoute, 200, eventKnob())
    transport.answer(eventTriggers, 400, """{"error":"amount_over isn't a filter of this event"}""")
    m.loadKnob("refunds-1")
    assertFalse(m.approveKnobEvent("refunds-1", "trg_e"))
    val said = m.state.value.knobErrors.getValue("refunds-1")
    assertFalse("planque's raw reason never reaches the person", said.contains("amount_over"))
    assertTrue(said, said.contains(ErrorWords.OURS))
    assertTrue(transport.requestsTo(record).isEmpty())
  }

  // MARK: A Slack door: planque's subscription first, then tafs cloud's door

  private val slackBot =
    """{"id":"gs","status":"connected","account":"ca_1","entry":"connector:composio:slackbot","text":"Slack bot","digest":"","request":{"server":"","agent":"refunds-1","tools":[]}}"""
  private val slackApp = bot.tafs.app.kiff.DoorApp(id = "slack", label = "Slack", kind = "slack", proof = "proven")

  private suspend fun slackModel(bots: String = slackBot): AppModel {
    transport.answer("GET /v1/me", 200, me)
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"refunds-1":{"use":true,"oversee":true,"manage":true}}}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    transport.answer(grants, 200, """{"grants":[$bots,${grant("g1")}]}""")
    val m = model()
    m.refresh()
    m.refreshConnections()
    return m
  }

  @Test fun theTafsSlackBotIsKnownByItsEntryOrToolkitNeverItsName() = runTest {
    val m = slackModel()
    assertEquals(listOf("gs"), m.state.value.slackBots("refunds-1").map { it.id })
    val byToolkit = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>("""{"id":"g2","status":"connected","request":{"agent":"refunds-1","connector":{"provider":"composio","toolkit":"slackbot"}}}""")
    assertTrue(byToolkit.isSlackBot)
    val named = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>("""{"id":"g3","status":"connected","vendor":"Slack","request":{"agent":"refunds-1"}}""")
    assertFalse("a vendor name doesn't make a Slack bot", named.isSlackBot)
  }

  @Test fun aSlackDoorSubscribesAtPlanqueFirstThenAddsTheDoorWithItsTrigger() = runTest {
    windowsOpen()
    val m = slackModel()
    transport.answer("GET /v1/accounts/t_01/grants/gs/channels", 200, """{"channels":[{"id":"C0REFUNDS","name":"refunds","private":false}]}""")
    m.loadSlackChannels("gs")
    val channel = m.state.value.slackChannels.getValue("gs").single()
    transport.answer("POST /v1/accounts/t_01/grants/gs/triggers", 200, """{"id":"trg_9","slug":"SLACKBOT_CHANNEL_MESSAGE_RECEIVED"}""")
    transport.answer("POST /v1/tafs/taf_1/doors", 200, """{"door":{"id":"door_s","app":"slack","kind":"slack","label":"Slack","grant":"gs","channel":"C0REFUNDS","trigger":"trg_9"}}""")
    transport.answer("GET /v1/tafs/taf_1/doors", 200, """{"doors":[],"apps":[],"knocks":[]}""")
    val door = m.addSlackDoor("refunds-1", slackApp, m.state.value.slackBots("refunds-1").single(), channel)
    assertEquals("door_s", door?.id)
    assertEquals("one confirmation", listOf(bot.tafs.app.model.DoorWords.slackReason("Refunds", "refunds")), auth.asked)
    val sub = transport.requestsTo("POST /v1/accounts/t_01/grants/gs/triggers").single()
    assertEquals(
      "the account, the slug and the channel; no config",
      KiffClient.json.parseToJsonElement("""{"account":"ca_1","slug":"SLACKBOT_CHANNEL_MESSAGE_RECEIVED","channels":["C0REFUNDS"]}"""),
      KiffClient.json.parseToJsonElement(String(sub.body!!)),
    )
    assertTrue("device-signed", sub.headers.containsKey("Planque-Device-Signature"))
    val added = transport.requestsTo("POST /v1/tafs/taf_1/doors").single()
    val body = KiffClient.json.parseToJsonElement(String(added.body!!)).jsonObject
    assertEquals("slack", body.getValue("app").jsonPrimitive.content)
    assertEquals("trg_9", body.getValue("trigger").jsonPrimitive.content)
    assertTrue("planque first", transport.requests.indexOf(sub) < transport.requests.indexOf(added))
    // The door carries this phone's grants read, so tafs cloud can check through planque that it's the taf's own Slack bot.
    val proof = added.headers["Planque-Device-Signature"]
    assertTrue("the grants read proof on the door: $proof", proof != null && Regex("""^t=[^,]+,v1=[^,]+,d=dev_1$""").matches(proof))
  }

  @Test fun aDoorThatCantBeAddedTakesItsSubscriptionAway() = runTest {
    val m = slackModel()
    transport.answer("POST /v1/accounts/t_01/grants/gs/triggers", 200, """{"id":"trg_9"}""")
    transport.answer("POST /v1/tafs/taf_1/doors", 400, """{"error":"connect the Slack bot first"}""")
    transport.answer("DELETE /v1/accounts/t_01/grants/gs/triggers/trg_9", 200, "{}")
    assertNull(m.addSlackDoor("refunds-1", slackApp, m.state.value.slackBots("refunds-1").single(), bot.tafs.app.kiff.SlackChannel("C0REFUNDS", "refunds")))
    val del = transport.requestsTo("DELETE /v1/accounts/t_01/grants/gs/triggers/trg_9").single()
    assertEquals("ca_1", KiffClient.json.parseToJsonElement(String(del.body!!)).jsonObject.getValue("account").jsonPrimitive.content)
  }

  @Test fun removingASlackDoorRemovesItsSubscriptionFirst() = runTest {
    val m = slackModel()
    transport.answer("DELETE /v1/accounts/t_01/grants/gs/triggers/trg_9", 200, "{}")
    transport.answer("DELETE /v1/tafs/taf_1/doors/door_s", 200, "{}")
    m.removeDoor("refunds-1", bot.tafs.app.kiff.Door(id = "door_s", app = "slack", kind = "slack", label = "Slack", grant = "gs", channel = "C0REFUNDS", trigger = "trg_9"))
    val sub = transport.requestsTo("DELETE /v1/accounts/t_01/grants/gs/triggers/trg_9").single()
    val door = transport.requestsTo("DELETE /v1/tafs/taf_1/doors/door_s").single()
    assertTrue(transport.requests.indexOf(sub) < transport.requests.indexOf(door))
  }

  // MARK: A bot door (Telegram): the provider and every word are tafs cloud's; the bot's connection, as its door; nothing to subscribe

  private val telegramBot =
    """{"id":"gt","status":"connected","provider":"telegram","entry":"api:telegram","telegram":{"id":7001,"username":"refunds_desk_bot"},"text":"Telegram bot","digest":"","request":{"server":"","agent":"refunds-1","tools":[],"api":{"url":"https://core.telegram.org/bots/api"}}}"""
  /** The door's app as tafs cloud offers it: the provider to list and the step's words come with it. */
  private val telegramApp = KiffClient.json.decodeFromString<bot.tafs.app.kiff.DoorApp>(
    """{"id":"telegram","label":"Telegram","kind":"telegram","proof":"proven","how":"","bot":{"provider":"telegram","words":{"none":"Connect it first.","pick":"Which bot?"}}}""",
  )

  private suspend fun telegramModel(): AppModel {
    return slackModel("$telegramBot,$slackBot")
  }

  @Test fun aBotDoorListsTheConnectionsFromTheProviderTafsCloudNamesNeverByName() = runTest {
    val m = telegramModel()
    val provider = telegramApp.bot!!.provider
    assertEquals(listOf("gt"), m.state.value.bots("refunds-1", provider).map { it.id })
    assertEquals("@refunds_desk_bot", m.state.value.bots("refunds-1", provider).single().botName)
    assertTrue("another provider lists none of them", m.state.value.bots("refunds-1", "other").isEmpty())
    val noToken = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>("""{"id":"g2","status":"connected","provider":"telegram","request":{"agent":"refunds-1"}}""")
    assertNull("no token given yet: no bot to name", noToken.botName)
    val named = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>("""{"id":"g3","status":"connected","vendor":"Telegram","request":{"agent":"refunds-1"}}""")
    assertFalse("a vendor name isn't a provider", named.isFrom(provider))
  }

  @Test fun aBotDoorIsAddedOnTheBotsGrantWithNothingSubscribedOrSigned() = runTest {
    val m = telegramModel()
    transport.answer("POST /v1/tafs/taf_1/doors", 200, """{"door":{"id":"telegram","app":"telegram","kind":"telegram","label":"Telegram","proof":"proven","grant":"gt"}}""")
    val door = m.addBotDoor("refunds-1", telegramApp, m.state.value.bots("refunds-1", "telegram").single())
    assertEquals("telegram", door?.id)
    val body = KiffClient.json.parseToJsonElement(String(transport.requestsTo("POST /v1/tafs/taf_1/doors").single().body!!)).jsonObject
    assertEquals(KiffClient.json.parseToJsonElement("""{"grant":"gt","bot":"@refunds_desk_bot","app":"telegram"}"""), body)
    assertTrue("nothing asked", auth.asked.isEmpty())
    assertTrue("nothing subscribed at planque", transport.requests.none { it.url.contains("/triggers") })
    assertTrue(m.state.value.doors.getValue("refunds-1").doors.any { it.id == "telegram" })
  }

  @Test fun aBotDoorTafsCloudRefusesIsNotAdded() = runTest {
    val m = telegramModel()
    transport.answer("POST /v1/tafs/taf_1/doors", 400, """{"error":"connect the Telegram bot first"}""")
    assertNull(m.addBotDoor("refunds-1", telegramApp, m.state.value.bots("refunds-1", "telegram").single()))
    assertNotNull(m.state.value.doors.getValue("refunds-1").error)
    assertTrue(m.state.value.doors.getValue("refunds-1").doors.isEmpty())
  }

  @Test fun pairingWordsAreTafsClouds() {
    val door = KiffClient.json.decodeFromString<bot.tafs.app.kiff.Door>(
      """{"id":"telegram","app":"telegram","kind":"telegram","label":"Telegram","proof":"proven","words":{"pair_hint":"Their user id","pair_from_knock":"Ask them to write first."}}""",
    )
    assertEquals("Their user id", bot.tafs.app.model.DoorWords.pairHint(door))
    assertEquals("Ask them to write first.", door.words?.pairFromKnock)
  }

  // MARK: A browser connection's sign-in to a site: planque's live view, signed, opened as it comes (kiff/planque#86)

  private val signInRoute = "POST /v1/accounts/t_01/grants/gs/sign-in"

  @Test fun theSignInViewIsAskedForSignedAndOpenedAsPlanqueSendsIt() = runTest {
    windowsOpen()
    val m = slackModel()
    transport.answer(signInRoute, 200, """{"view":"https://planque.kiff.dev/browser/view/tok_1","expires":"2026-11-05T04:20:00Z","words":"Sign in, then tap Done."}""")
    m.openSiteSignIn("gs")
    val sent = transport.requestsTo(signInRoute).single()
    // Routine at planque (it opens a live view of a signed-in site): one fingerprint opens its window, and it goes in it.
    val header = sent.headers.getValue("Planque-Device-Signature")
    assertTrue(header, header.contains(",v2=") && header.contains(",w=$win,"))
    assertEquals(listOf(bot.tafs.app.model.Words.Connect.signInAgain), auth.fingerprints)
    assertEquals("https://planque.kiff.dev/browser/view/tok_1", m.state.value.siteSignIn?.view)
    assertEquals("Sign in, then tap Done.", m.state.value.siteSignIn?.words)
    assertNull(m.state.value.openingSiteSignIn)
    m.closeSiteSignIn()
    assertNull(m.state.value.siteSignIn)
  }

  @Test fun aViewOffPlanquesOwnAddressIsNeverOpened() = runTest {
    val m = slackModel()
    transport.answer(signInRoute, 200, """{"view":"https://elsewhere.example/browser/view/tok_1","words":"Sign in"}""")
    m.openSiteSignIn("gs")
    assertNull(m.state.value.siteSignIn)
    assertTrue(m.state.value.coachNotes.getValue("gs").contains("wasn't on the connection's own address"))
  }

  @Test fun planquesRefusalIsSaidOnTheConnectionInPlainWords() = runTest {
    val m = slackModel()
    transport.answer(signInRoute, 409, """{"error":"a sign-in view is open for this connection: finish it on the phone, or wait for it to lapse"}""")
    m.openSiteSignIn("gs")
    assertNull(m.state.value.siteSignIn)
    val said = m.state.value.coachNotes.getValue("gs")
    assertFalse("planque's raw reason never reaches the person", said.contains("sign-in view is open"))
    assertTrue(said, said.contains(ErrorWords.CHANGED))
  }

  @Test fun aBrowserConnectionCarriesTafsCloudsSignInAction() {
    val app = KiffClient.json.decodeFromString<bot.tafs.app.kiff.ConnectedApp>(
      """{"id":"gb","name":"Shop","status":"connected","site_sign_in":{"title":"Sign in to a site","words":"You sign in yourself."}}""",
    )
    assertEquals("Sign in to a site", app.siteSignIn?.title)
    assertNull(KiffClient.json.decodeFromString<bot.tafs.app.kiff.ConnectedApp>("""{"id":"g1","name":"Notion","status":"connected"}""").siteSignIn)
  }

  @Test fun aViewOnPlanquesHostButAnotherPortIsNeverOpened() = runTest {
    val m = slackModel()
    transport.answer(signInRoute, 200, """{"view":"https://planque.kiff.dev:8443/browser/view/tok_1","words":"Sign in"}""")
    m.openSiteSignIn("gs")
    assertNull(m.state.value.siteSignIn)
    assertTrue(bot.tafs.app.views.sameHttpsOrigin("https://planque.kiff.dev/browser/view/t", "https://planque.kiff.dev:443"))
    assertFalse(bot.tafs.app.views.sameHttpsOrigin("http://planque.kiff.dev/browser/view/t", "https://planque.kiff.dev"))
    assertFalse(bot.tafs.app.views.sameHttpsOrigin("https://planque.kiff.dev.example/x", "https://planque.kiff.dev"))
  }

  // MARK: The approval window (kiff/tafs#494)

  private val win = "win_abcdefghijklmnopqrstuvwxyz"
  private val windowOpened = """{"window":{"id":"$win","expires":"2026-10-28T09:05:00Z","open":true,"words":"No fingerprint for the next 5 minutes"}}"""

  /** tafs cloud's connection ask, with its hint that the call takes a window. */
  private fun signConnectInWindow() = signConnect().replace(""""reason":"Connect Stripe to Refunds",""", """"reason":"Connect Stripe to Refunds","key":"window",""")

  @Test fun aWindowAskOpensAWindowWithOneFingerprintAndTheConnectionGoesAsATap() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnectInWindow())
    transport.answer("POST /v1/me/window", 201, windowOpened)
    transport.answer(approve, 200, """{"status":"connected"}""")
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    transport.answer("GET /v1/me/window", 200, windowOpened.replace("5 minutes", "4 minutes"))
    val m = model()
    coachWithCard(m)
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[]}""")
    m.approveCoach(approvalComponent(), digest, null)
    // One fingerprint, the window's, in tafs cloud's words: the connection's own prompt isn't asked.
    assertEquals(listOf("Connect Stripe to Refunds"), auth.asked)
    val opening = transport.requestsTo("POST /v1/me/window").single()
    assertEquals("kiff.window.v1", bodyOf(opening).getValue("message").jsonPrimitive.content)
    // The window is the taf's whose step opened it: its grant's KIFF agent, so KIFF confirms no other taf's Card in it.
    assertEquals("refunds-1", bodyOf(opening).getValue("agent").jsonPrimitive.content)
    assertTrue(opening.headers.getValue("KIFF-Device-Signature").contains(",v1="))
    // planque's approve goes as a tap: the device key, with the window's id.
    val header = transport.requestsTo(approve).single().headers.getValue("Planque-Device-Signature")
    assertTrue(header, header.contains(",v2=") && header.contains(",w=$win,"))
    // The report is signed as it always was (v1), and KIFF's words for the next tap are read again.
    assertTrue(transport.requestsTo(reportRoute).single().headers.getValue("KIFF-Device-Signature").contains(",v1="))
    assertEquals("No fingerprint for the next 4 minutes", m.state.value.windowWords)
  }

  // MARK: planque's routine calls, each in a window or under the approval key (planque's PLANQUE_WINDOW_REQUIRED)

  /** KIFF opening the approval window a routine call takes, and closing it after (the fake repeats its last answer). */
  private fun windowsOpen() {
    transport.answer("POST /v1/me/window", 201, windowOpened)
    transport.answer("POST /v1/me/window/$win/close", 200, """{"window":{"id":"$win","open":false}}""")
  }

  private val turn = bot.tafs.app.kiff.YourTurn(grant = "g1", hand = "h1", words = bot.tafs.app.kiff.YourTurnWords(title = "Sign in to the shop", notNow = "Not now"))
  private val decline = "POST /v1/accounts/t_01/grants/g1/hands/h1/decline"

  /** A routine call with no window held: one fingerprint, in the step's words, opens one; the call goes in it; it's closed after. */
  @Test fun aRoutineCallOpensAWindowWithOneFingerprintGoesInItAndClosesIt() = runTest {
    reads()
    transport.answer("POST /v1/me/window", 201, windowOpened)
    transport.answer("POST /v1/me/window/$win/close", 200, """{"window":{"id":"$win","open":false}}""")
    transport.answer(decline, 200, "{}")
    val m = model()
    m.declineYourTurn(turn)
    assertEquals(listOf("Not now"), auth.fingerprints)
    val header = transport.requestsTo(decline).single().headers.getValue("Planque-Device-Signature")
    assertTrue(header, header.contains(",v2=") && header.contains(",w=$win,"))
    assertEquals(1, transport.requestsTo("POST /v1/me/window/$win/close").size)
  }

  /** A KIFF that opens no window (404): the approval key signs the one call, behind its own fingerprint. Never the device key. */
  @Test fun withNoWindowToOpenTheApprovalKeySignsTheRoutineCall() = runTest {
    reads()
    transport.answer("POST /v1/me/window", 404, """{"error":"not found"}""")
    transport.answer(decline, 200, "{}")
    val m = model()
    m.declineYourTurn(turn)
    val sent = transport.requestsTo(decline).single()
    val header = sent.headers.getValue("Planque-Device-Signature")
    assertTrue(header, header.contains(",v1=") && !header.contains(",w="))
    val at = header.substringAfter("t=").substringBefore(",")
    val message = PlanqueClient.message("https://planque.kiff.dev", "t_01", "POST", "/v1/accounts/t_01/grants/g1/hands/h1/decline", sent.body!!, at)
    assertTrue("the approval key signed it", verifies(signer.approvalPublicKeyDER, message, header.substringAfter("v1=").substringBefore(",")))
  }

  /** planque says the window ended before it read the call: one new window, one more fingerprint, the call once more. */
  @Test fun aWindowThatEndedGetsOneNewWindowAndTheCallOnceMore() = runTest {
    reads()
    transport.answer("POST /v1/me/window", 201, windowOpened)
    transport.answer("POST /v1/me/window/$win/close", 200, """{"window":{"id":"$win","open":false}}""")
    transport.answer(decline, 403, """{"error":"window closed","code":"window_required"}""")
    transport.answer(decline, 200, "{}")
    val m = model()
    m.declineYourTurn(turn)
    assertEquals(2, transport.requestsTo("POST /v1/me/window").size)
    assertEquals(listOf("Not now", "Not now"), auth.fingerprints)
    assertEquals(2, transport.requestsTo(decline).count { it.headers.getValue("Planque-Device-Signature").contains(",w=$win,") })
  }

  /**
   * A window another step holds (Coach's approval, still open) isn't Give a key's yes: its own prompt is asked, under the lock
   * with the call, and the key goes in that window.
   * Plant: the held branch's `ownYes` taken off fails it.
   */
  @Test fun aWindowAnotherStepHoldsStillAsksGiveAKeysOwnYes() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnectInWindow())
    transport.answer("POST /v1/me/window", 201, windowOpened)
    transport.answer(approve, 200, """{"status":"connected"}""")
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    transport.answer("GET /v1/me/window", 200, windowOpened)
    val m = model()
    coachWithCard(m)
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[]}""")
    m.approveCoach(approvalComponent(), digest, null)
    assertEquals(listOf("Connect Stripe to Refunds"), auth.asked)
    assertNotNull("Coach's window is still held", m.state.value.windowWords)
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(key, 200, grant("g1", "connected"))
    m.refreshConnections()
    assertTrue(m.giveKey("g1", digest, "sk_test_4eC39H"))
    assertEquals("the key's own yes, asked once", listOf("Connect Stripe to Refunds", "Give mcp.stripe.com its key"), auth.asked)
    assertEquals("no window of its own", 1, transport.requestsTo("POST /v1/me/window").size)
    val header = transport.requestsTo(key).single().headers.getValue("Planque-Device-Signature")
    assertTrue(header, header.contains(",v2=") && header.contains(",w=$win,"))
  }

  /**
   * A routine call under the approval key signs that one call: a planque call made beside it while it's in flight (Chromes' read)
   * is signed by the device key, as it would have been, never by the approval key behind the step's words.
   * Plant: the approval key set on `planque` for the call, rather than carried with it, fails it.
   */
  @Test fun aCallBesideARoutineCallUnderTheApprovalKeyIsSignedByTheDeviceKey() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer("POST /v1/me/window", 404, """{"error":"not found"}""")
    transport.answer(decline, 200, "{}")
    val chromesRead = "GET /v1/accounts/t_01/chromes"
    transport.answer(chromesRead, 200, """{"chromes":[]}""")
    val m = model()
    m.refreshConnections()
    val slow = transport.holdNext(decline)
    val declining = launch(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) { m.declineYourTurn(turn) }
    while (transport.holding.get() == 0) { testScheduler.runCurrent(); Thread.sleep(5) }
    val before = transport.requestsTo(chromesRead).size
    m.refreshChromes()
    val beside = transport.requestsTo(chromesRead).drop(before)
    assertTrue("read while the decline was in flight", beside.isNotEmpty())
    for (sent in beside) {
      val header = sent.headers.getValue("Planque-Device-Signature")
      assertTrue(header, header.contains(",v1=") && !header.contains(",w="))
      val at = header.substringAfter("t=").substringBefore(",")
      val message = PlanqueClient.message("https://planque.kiff.dev", "t_01", "GET", "/v1/accounts/t_01/chromes", ByteArray(0), at)
      val signature = header.substringAfter("v1=").substringBefore(",")
      assertTrue("the device key signed it", verifies(signer.publicKeyDER, message, signature))
      assertFalse("never the approval key", verifies(signer.approvalPublicKeyDER, message, signature))
    }
    assertEquals("the decline still in flight", 1, transport.holding.get())
    slow.complete(Unit)
    declining.join()
    // Every fingerprint is the decline's, in its words (the window KIFF opens none of, then the approval key): none for the read.
    assertTrue(auth.fingerprints.toString(), auth.fingerprints.isNotEmpty() && auth.fingerprints.all { it == "Not now" })
  }

  /**
   * Every routine planque route the app calls (planque's `routineRoutes`, window_every_route_test.go) is called inside
   * `routineInWindow`, or in a step that holds its own window or signs with the approval key (connect, Coach's approval, the
   * together-signed key and Cards, the confirm after the vendor, the picker). A call added bare fails here. The enrolment goes
   * through `enrolInWindowIfAsked`: as before, and once more in a window when planque asks (the second fingerprint comes only
   * once the window is required, and turning that on for Android is the owner's).
   * Plant: `routineInWindow` taken off any one call below fails it, and so does `enrolInWindowIfAsked` taken off an enrolment.
   */
  @Test fun everyRoutinePlanqueCallIsInAWindowOrUnderTheApprovalKey() {
    val routine = listOf(
      "openChromePairing", "claimChromePairing", "confirmChromePairing", "switchChrome", "connectFresh", "giveKey", "giveKeyTogether",
      "confirm", "confirmWithApprovalKey", "siteSignIn", "handView", "handDecline", "startRunWatch", "askPicking", "setPicked",
      "subscribe", "subscribeEvent", "eraseAccount", "approve", "approveAsAsked", "approveTogether", "approveReask", "enrol",
    )
    // Steps that hold their own window, or sign with the approval key, around their calls.
    // `enrolSteps` runs only as `enrolInWindowIfAsked { enrolSteps() }` (checked below): bare, then once in a window if planque asks.
    val windowedSteps = setOf("inWindow", "approveCoach", "makeAskedCall", "toolsAndCards", "keyAndCards", "confirmAfterVendor", "confirmPicked", "pickAgain", "approveReask", "enrolSteps")
    val bare = mutableListOf<String>()
    java.io.File("src/main/kotlin").walkTopDown().filter { it.extension == "kt" && it.name != "Planque.kt" }.forEach { f ->
      var fn = ""
      f.readLines().forEachIndexed { i, line ->
        Regex("""^\s*(?:(?:private|internal|override|public)\s+)*(?:suspend\s+)?fun\s+(?:<[^>]+>\s+)?(\w+)""").find(line)?.let { fn = it.groupValues[1] }
        routine.filter { Regex("""\bplanque\.$it\(""").containsMatchIn(line) }.forEach { call ->
          if (!line.contains("routineInWindow(") && !line.contains("enrolInWindowIfAsked {") && fn !in windowedSteps) bare += "${f.name}:${i + 1} $call in $fn"
        }
      }
    }
    assertTrue("bare routine calls: $bare", bare.isEmpty())
    val model = java.io.File("src/main/kotlin/bot/tafs/app/app/AppModel.kt").readText()
    assertEquals("enrolSteps runs only through enrolInWindowIfAsked", Regex("""(?<!fun )\benrolSteps\(\)""").findAll(model).count(), Regex("""enrolInWindowIfAsked \{ enrolSteps\(\) \}""").findAll(model).count())
  }

  /**
   * The vendor's page takes the screen, and the fingerprint session goes on: back with the code, the confirm is a tap in the window
   * the step rode, so connecting asks for one fingerprint, not two (the second was the Composio sign-in's). Fails when leaving the
   * app drops the window again (plant: `dropWindow()` back in `wentToBackground`).
   */
  @Test fun aConfirmAfterTheVendorsPageIsATapInTheSessionStillOpen() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnectInWindow())
    transport.answer("POST /v1/me/window", 201, windowOpened)
    transport.answer("GET /v1/me/window", 200, windowOpened)
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    transport.answer(confirm, 200, grant("g1", "connected"))
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    lateinit var m: AppModel
    val stripe = object : VendorSignIn {
      override suspend fun signIn(url: String): String {
        // The vendor's page in front: the app went to the background, and the session with it, still open.
        m.wentToBackground()
        m.cameToForeground()
        return "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"
      }
    }
    m = model(stripe)
    coachWithCard(m)
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[]}""")
    m.approveCoach(approvalComponent(), digest, null)
    val approved = transport.requestsTo(approve).single().headers.getValue("Planque-Device-Signature")
    assertTrue(approved, approved.contains(",w=$win,"))
    // One fingerprint, the window's, in the step's words; the confirm rides the same window.
    assertEquals(listOf("Connect Stripe to Refunds"), auth.fingerprints)
    val sent = transport.requestsTo(confirm).single()
    assertEquals("c0de", bodyOf(sent).getValue("confirm").jsonPrimitive.content)
    assertTrue(sent.headers.getValue("Planque-Device-Signature"), sent.headers.getValue("Planque-Device-Signature").contains(",w=$win,"))
    assertTrue("the session isn't closed on leaving", transport.requestsTo("POST /v1/me/window/$win/close").isEmpty())
    assertEquals("connected", bodyOf(transport.requestsTo(reportRoute).single()).getValue("result").jsonPrimitive.content)
  }

  /**
   * KIFF's idle clock ended the session while the vendor's page had the screen: planque refuses the confirm in it
   * (`window_required`, at the signature, before the code is read), so the confirm asks for its own fingerprint, in the step's words,
   * and the approval key signs it with the same code. No new sign-in starts.
   */
  @Test fun aSessionThatEndedOnTheVendorsPageAsksOnceMoreForTheConfirm() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnectInWindow())
    transport.answer("POST /v1/me/window", 201, windowOpened)
    transport.answer("GET /v1/me/window", 200, windowOpened)
    transport.answer(approve, 200, """{"status":"approved","sign_in_url":"https://mcp.stripe.com/oauth?x=1"}""")
    transport.answer(confirm, 403, """{"error":"the approval window this was signed in isn't open","code":"window_required"}""")
    transport.answer(confirm, 200, grant("g1", "connected"))
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    val stripe = object : VendorSignIn {
      override suspend fun signIn(url: String): String = "tafs://planque/signed-in?tenant=t_01&grant=g1&confirm=c0de"
    }
    val m = model(stripe)
    coachWithCard(m)
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[]}""")
    m.approveCoach(approvalComponent(), digest, null)
    // Two fingerprints, both in the step's words: the window's, then the confirm's own; one sign-in, one approve.
    assertEquals(listOf("Connect Stripe to Refunds", "Connect Stripe to Refunds"), auth.fingerprints)
    assertEquals(1, transport.requestsTo(approve).size)
    val (inWindow, own) = transport.requestsTo(confirm).also { assertEquals(2, it.size) }.let { it[0] to it[1] }
    assertTrue(inWindow.headers.getValue("Planque-Device-Signature").contains(",w=$win,"))
    assertEquals("c0de", bodyOf(own).getValue("confirm").jsonPrimitive.content)
    val header = own.headers.getValue("Planque-Device-Signature")
    assertTrue(header, header.contains(",v1=") && !header.contains(",w="))
    val at = header.substringAfter("t=").substringBefore(",")
    val message = PlanqueClient.message("https://planque.kiff.dev", "t_01", "POST", "/v1/accounts/t_01/grants/g1/confirm", own.body!!, at)
    assertTrue("the approval key signed it", verifies(signer.approvalPublicKeyDER, message, header.substringAfter("v1=").substringBefore(",")))
    assertNull("the ended session is forgotten", m.state.value.windowWords)
  }

  @Test fun aSecondWindowAskInsideTheWindowAsksNoFingerprint() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    repeat(2) {
      transport.answer(askRoute, 200, signConnectInWindow())
      transport.answer(approve, 200, """{"status":"connected"}""")
      transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
      transport.answer("GET /v1/me/window", 200, windowOpened)
    }
    transport.answer("POST /v1/me/window", 201, windowOpened)
    val m = model()
    coachWithCard(m)
    // The thread still lists the card, in the setup whose step opened the window: the window covers it.
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[{"at":"2026-10-28T08:00:00Z","session":"s1","run":"r1","component":$approvalCard}]}""")
    m.approveCoach(approvalComponent(), digest, null)
    // The second card is one tafs cloud marks a tap, so its button says "Approve" and it rides on the window.
    m.approveCoach(tapComponent(), digest, null)
    assertEquals(1, auth.asked.size)
    assertEquals(1, transport.requestsTo("POST /v1/me/window").size)
    assertEquals(2, transport.requestsTo(approve).count { it.headers.getValue("Planque-Device-Signature").contains(",w=$win,") })
  }

  // A window is one setup's (one taf's): a tap card from another setup closes it and opens its own, behind a fresh fingerprint.
  @Test fun anotherSetupsCardNeverRidesTheWindow() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    repeat(2) {
      transport.answer(askRoute, 200, signConnectInWindow())
      transport.answer(approve, 200, """{"status":"connected"}""")
      transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
      transport.answer("GET /v1/me/window", 200, windowOpened)
      transport.answer("POST /v1/me/window", 201, windowOpened)
    }
    transport.answer("POST /v1/me/window/$win/close", 200, """{"window":{"id":"$win","open":false}}""")
    val m = model()
    coachWithCard(m)
    // The thread now lists the card in another setup's session.
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[{"at":"2026-10-28T08:00:00Z","session":"s2","run":"r2","component":$approvalCard}]}""")
    m.approveCoach(approvalComponent(), digest, null)
    assertEquals("s1", m.state.value.windowSetup)
    m.approveCoach(tapComponent(), digest, null)
    // Two fingerprints, two windows: the first closed, the second the new setup's.
    assertEquals(2, auth.asked.size)
    assertEquals(1, transport.requestsTo("POST /v1/me/window/$win/close").size)
    assertEquals(2, transport.requestsTo("POST /v1/me/window").size)
    assertEquals("s2", m.state.value.windowSetup)
  }

  // What the button says is what happens. A card tafs cloud doesn't mark a tap says "Approve with your
  // fingerprint", so it asks for the fingerprint even while this phone holds a window, and its call doesn't ride on it.
  @Test fun aCardThatSaysFingerprintAsksForItEvenInsideAWindow() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    repeat(2) {
      transport.answer(askRoute, 200, signConnectInWindow())
      transport.answer(approve, 200, """{"status":"connected"}""")
      transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
      transport.answer("GET /v1/me/window", 200, windowOpened)
    }
    transport.answer("POST /v1/me/window", 201, windowOpened)
    val m = model()
    coachWithCard(m)
    // The thread still lists the card, in the setup whose step opened the window: the window covers it.
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[{"at":"2026-10-28T08:00:00Z","session":"s1","run":"r1","component":$approvalCard}]}""")
    m.approveCoach(approvalComponent(), digest, null)
    assertEquals("No fingerprint for the next 5 minutes", m.state.value.windowWords)
    m.approveCoach(approvalComponent(), digest, null)
    // Two fingerprints: the window's, then this card's own. One window opened, and only the first call rode on it.
    assertEquals(2, auth.asked.size)
    assertEquals(1, transport.requestsTo("POST /v1/me/window").size)
    assertEquals(1, transport.requestsTo(approve).count { it.headers.getValue("Planque-Device-Signature").contains(",w=$win,") })
  }

  @Test fun planqueSayingTheWindowEndedOpensANewOneAndTriesOnceMore() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnectInWindow())
    transport.answer("POST /v1/me/window", 201, windowOpened)
    transport.answer("POST /v1/me/window", 201, windowOpened)
    transport.answer(approve, 403, """{"error":"Your approval window has ended.","code":"window_required"}""")
    transport.answer(approve, 200, """{"status":"connected"}""")
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    transport.answer("GET /v1/me/window", 200, windowOpened)
    val m = model()
    coachWithCard(m)
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[]}""")
    m.approveCoach(approvalComponent(), digest, null)
    assertEquals(2, transport.requestsTo("POST /v1/me/window").size)
    assertEquals(2, auth.asked.size)
    assertEquals(2, transport.requestsTo(approve).size)
    assertEquals("connected", bodyOf(transport.requestsTo(reportRoute).single()).getValue("result").jsonPrimitive.content)
  }

  @Test fun aKiffWithoutWindowsLeavesTheStepAsItWas() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnectInWindow())
    transport.answer("POST /v1/me/window", 404, """{"error":"not_found"}""")
    transport.answer(approve, 200, """{"status":"connected"}""")
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[]}""")
    m.approveCoach(approvalComponent(), digest, null)
    val header = transport.requestsTo(approve).single().headers.getValue("Planque-Device-Signature")
    assertTrue(header, header.contains(",v1=") && !header.contains(",w="))
    assertNull(m.state.value.windowWords)
  }

  /**
   * KIFF refuses to open the window and sends no words of its own (a 400, or a 500): nothing goes to planque or tafs cloud, and the
   * card stays with "Nothing was approved…", true for any refusal, never "took too long" or "didn't understand each other".
   */
  @Test fun aWindowKiffRefusesWithoutWordsSendsNothingAndTheCardStays() = runTest {
    for (status in listOf(400, 500)) {
      transport.reset()
      reads()
      transport.answer(grants, 200, """{"grants":[${grant()}]}""")
      transport.answer(askRoute, 200, signConnectInWindow())
      transport.answer("POST /v1/me/window", status, "{}")
      transport.answer(approve, 200, """{"status":"connected"}""")
      transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
      val m = model()
      coachWithCard(m)
      transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[]}""")
      m.approveCoach(approvalComponent(), digest, null)
      assertEquals("$status: nothing to planque", 0, transport.requestsTo(approve).size)
      assertEquals("$status: nothing to tafs cloud", 0, transport.requestsTo(reportRoute).size)
      assertTrue("$status: ${m.state.value.coachNotes}", Words.Approval.nothingApprovedRequestKeptApprove in m.state.value.coachNotes.values)
    }
  }

  @Test fun anAskWithNoHintOpensNoWindow() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnect())
    transport.answer(approve, 200, """{"status":"connected"}""")
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    val m = model()
    coachWithCard(m)
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[]}""")
    m.approveCoach(approvalComponent(), digest, null)
    assertTrue(transport.requestsTo("POST /v1/me/window").isEmpty())
  }

  @Test fun theSessionGoesOnInTheBackgroundAndEndsWhenTheScreenTurnsOff() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    repeat(3) {
      transport.answer(askRoute, 200, signConnectInWindow())
      transport.answer("POST /v1/me/window", 201, windowOpened)
      transport.answer(approve, 200, """{"status":"connected"}""")
      transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
      transport.answer("GET /v1/me/window", 200, windowOpened)
      transport.answer("POST /v1/me/window/$win/close", 200, """{"window":{"id":"$win","open":false}}""")
    }
    val m = model(scope = backgroundScope)
    coachWithCard(m)
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[]}""")
    m.approveCoach(approvalComponent(), digest, null)
    // The app leaves the foreground, and comes back: the session goes on, nothing is closed, and its words stay.
    m.wentToBackground()
    testScheduler.runCurrent()
    assertTrue(transport.requestsTo("POST /v1/me/window/$win/close").isEmpty())
    m.cameToForeground()
    testScheduler.runCurrent()
    assertNotNull(m.state.value.windowWords)
    // The screen turns off: closed at once, device-signed, and its words gone.
    m.screenLocked()
    testScheduler.runCurrent()
    val closed = transport.requestsTo("POST /v1/me/window/$win/close").single()
    assertTrue(closed.headers.getValue("KIFF-Device-Signature").contains(",v1="))
    assertNull(m.state.value.windowWords)
    assertNull(m.state.value.windowSetup)
    // A new window, then the screen turns off again: closed at once.
    m.approveCoach(approvalComponent(), digest, null)
    m.screenLocked()
    testScheduler.runCurrent()
    assertEquals(2, transport.requestsTo("POST /v1/me/window/$win/close").size)
  }

  @Test fun aNewSignInForgetsTheLastSessionsWindow() = runTest {
    reads()
    transport.answer(grants, 200, """{"grants":[${grant()}]}""")
    transport.answer(askRoute, 200, signConnectInWindow())
    transport.answer("POST /v1/me/window", 201, windowOpened)
    transport.answer(approve, 200, """{"status":"connected"}""")
    transport.answer(reportRoute, 200, """{"outcome":"answered","answer":"approved","session":"s1","run":"r1"}""")
    transport.answer("GET /v1/me/window", 200, windowOpened)
    transport.answer("POST /v1/me/window/$win/close", 200, """{"window":{"id":"$win","open":false}}""")
    val m = model(scope = backgroundScope)
    coachWithCard(m)
    transport.answer("GET /v1/tafs/setup_1/conversation", 200, """{"messages":[],"components":[]}""")
    m.approveCoach(approvalComponent(), digest, null)
    assertEquals("No fingerprint for the next 5 minutes", m.state.value.windowWords)
    reads()
    runCatching { m.useSession("at_2", "t_02") }
    assertNull(m.state.value.windowWords)
    // Nothing of the last session's window is closed or signed in the new one.
    m.screenLocked()
    testScheduler.runCurrent()
    assertTrue(transport.requestsTo("POST /v1/me/window/$win/close").isEmpty())
  }

  @Test fun aSignInAgainOnAnotherAccountIsSaidInPlanquesWordsNeverAsChanged() = runTest {
    // The owner's loop: planque refused a sign-in to another account (409), and the app said "It changed in the meantime".
    val words = "You signed in as another Google account (a…@example.com). Sign in again as b…@example.com, the account this taf uses."
    transport.answer("POST /v1/accounts/t_01/grants/g1/confirm", 409, """{"error":"that sign-in is to another account","code":"other_account","words":"$words"}""")
    try {
      planque().confirm("g1", "c0de"); fail("refused")
    } catch (e: PlanqueError.Server) {
      assertEquals("the reason stays for the code", "that sign-in is to another account", e.message)
      assertEquals(words, bot.tafs.app.model.ErrorWords.of(e))
    }
    // Blank words, or words of another shape, are none: the line by status.
    for (odd in listOf(""""words":"  """", """"words":{"en":"x"}""", """"words":7""")) {
      transport.answer("POST /v1/accounts/t_01/grants/g1/confirm", 409, """{"error":"stale",$odd}""")
      try { planque().confirm("g1", "c0de"); fail("refused") } catch (e: PlanqueError.Server) {
        assertEquals(odd, bot.tafs.app.model.ErrorWords.CHANGED, bot.tafs.app.model.ErrorWords.of(e))
      }
    }
    // A real version race with no words is still the app's line.
    transport.answer("POST /v1/accounts/t_01/grants/g1/confirm", 409, """{"error":"stale"}""")
    try { planque().confirm("g1", "c0de"); fail("refused") } catch (e: PlanqueError.Server) {
      assertEquals(bot.tafs.app.model.ErrorWords.CHANGED, bot.tafs.app.model.ErrorWords.of(e))
    }
  }

  @Test fun aVendorThatRefusesPlanquesClientIsSaidInPlanquesWords() = runTest {
    val words = "mcp.vendor.example doesn't allow tafs to sign in yet, so nothing was connected. It isn't something you can change from here."
    transport.answer("GET /v1/accounts/t_01/grants", 502, """{"error":"$words","code":"vendor_refused_client"}""")
    try {
      planque().grants(); fail("refused")
    } catch (e: PlanqueError.Server) {
      assertEquals("vendor_refused_client", e.code)
      // planque's words, which say whose it is, not "it isn't working on our side".
      assertEquals(words, bot.tafs.app.model.ErrorWords.of(e))
    }
    // Any other 502 is still the app's line for a service that's down.
    transport.answer("GET /v1/accounts/t_01/grants", 502, """{"error":"upstream timeout"}""")
    try {
      planque().grants(); fail("refused")
    } catch (e: PlanqueError.Server) {
      assertEquals(null, e.code)
      assertEquals(bot.tafs.app.model.ErrorWords.DOWN, bot.tafs.app.model.ErrorWords.of(e))
    }
  }

  // The signed text in the person's language (docs/android-app.md › Connect apps): with digest_v 2 the digest covers
  // {"lang", "request", "text"}. The digests below were computed apart (SHA-256 of the JCS bytes), not by this app.
  private val v2Request =
    """{"agent":"books","asked_by":"setup-agent","created_at":"2026-11-11T16:00:00Z","grant":"g_02","server":"https://mcp.vendor.example/mcp","tenant":"t_01","tools":[{"read_only":true,"tool":"list_invoices"}],"v":"planque.grant.v1"}"""
  private val v2Text = "books pourra lire vos factures sur mcp.vendor.example"
  private val v1Digest = "8aff552abc7aa96bf12361f93dabacf39fd0f70a32d31ba3397e83b8642547b5"
  private val v2DigestFr = "b82a762ea92a268da2c458a10b797cc58e09c2b67238c04d0fb5b06e05adca64"

  private fun v2Grant(digest: String, lang: String? = "fr", version: String? = "2", text: String = v2Text) =
    """{"id":"g_02","status":"pending","text":"$text",""" + (lang?.let { "\"lang\":\"$it\"," } ?: "") +
      (version?.let { "\"digest_v\":$it," } ?: "") + """"digest":"$digest","request":$v2Request,"audience":"https://planque.kiff.dev/mcp/t_01/g_02","events":[]}"""

  private suspend fun readGrant(json: String): bot.tafs.app.kiff.Grant {
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[$json]}""")
    return planque().grants().single()
  }

  @Test fun aV2GrantsDigestCoversItsWordsAndTheirLanguage() = runTest {
    assertTrue(readGrant(v2Grant(v2DigestFr)).digestMatches)
    // One word changed, or the language relabelled: it no longer matches, so nothing is signed.
    assertFalse(readGrant(v2Grant(v2DigestFr, text = "books pourra payer vos factures sur mcp.vendor.example")).digestMatches)
    assertFalse(readGrant(v2Grant(v2DigestFr, lang = "en")).digestMatches)
    // The v2 digest of the same request alone isn't accepted as v2, nor v1's as v2.
    assertFalse(readGrant(v2Grant(v1Digest)).digestMatches)
  }

  @Test fun withoutDigestVTheRequestAloneAsBefore() = runTest {
    assertTrue(readGrant(v2Grant(v1Digest, lang = null, version = null)).digestMatches)
    // A grant with its words in a language but no digest_v is still v1: the words aren't what it covers.
    assertTrue(readGrant(v2Grant(v1Digest, lang = "fr", version = null)).digestMatches)
  }

  @Test fun anUnknownVersionOrAV2GrantWithoutItsLanguageMatchesNothing() = runTest {
    assertFalse(readGrant(v2Grant(v2DigestFr, version = "3")).digestMatches)
    assertFalse(readGrant(v2Grant(v1Digest, version = "3")).digestMatches)
    assertFalse(readGrant(v2Grant(v2DigestFr, lang = null)).digestMatches)
  }

  @Test fun everyRequestToPlanqueSaysThePersonsLanguage() = runTest {
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[]}""")
    planque().grants()
    assertEquals(bot.tafs.app.kiff.KiffClient.screenLanguage(), transport.requests.single().headers["Accept-Language"])
  }

  @Test fun everyRequestToPlanqueSaysThePersonsTimeZoneForTheTimesInItsWords() = runTest {
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[]}""")
    planque().grants()
    assertEquals(java.time.ZoneId.systemDefault().id, transport.requests.single().headers["X-Time-Zone"])
  }

  @Test fun theSharedVectorIsTheSameOnEveryApp() = runTest {
    // The vector planque and iOS pin (kiff/planque#132, kiff/tafs#709), byte for byte: the three agree on what's signed.
    val request = """{"agent":"books","asked_by":"setup-agent","created_at":"2026-11-11T16:00:00Z","grant":"g_02","server":"https://mcp.qonto.com/mcp","tenant":"t_01","tools":[{"read_only":true,"tool":"list_invoices"}],"v":"planque.grant.v1"}"""
    val grant = """{"id":"g_02","status":"pending","text":"books pourra lire vos factures sur mcp.qonto.com","lang":"fr","digest_v":2,""" +
      """"digest":"f1ca3ab371ecf97a82d134204e4931ef39ea474b7cd6a3e233b36f97499fbb32","request":$request,"audience":"https://planque.kiff.dev/mcp/t_01/g_02","events":[]}"""
    assertTrue(readGrant(grant).digestMatches)
  }

  // planque#329 answers a failed connect with 409 connect_failed and a reason written for Coach ("connector_…'s resource must be
  // a string in its schema"). The person reads that it isn't working on our side: never the reason, never "It changed in the
  // meantime", which a bare 409 reads as. planque's own words for the person, when sent, still come first.
  @Test fun aFailedConnectReadsAsOursNeverTheReasonForCoach() {
    val failed = PlanqueError.Server(409, "connector_5f26's resource must be a string in its schema", code = "connect_failed")
    assertEquals(bot.tafs.app.model.Words.Error.down, bot.tafs.app.model.ErrorWords.of(failed))
    assertEquals(bot.tafs.app.model.Words.Error.changed, bot.tafs.app.model.ErrorWords.of(PlanqueError.Server(409, "x")))
    assertEquals("Stripe said no.", bot.tafs.app.model.ErrorWords.of(PlanqueError.Server(409, "x", code = "connect_failed", words = "Stripe said no.")))
  }
  /**
   * A Cancel on the vendor's page in the middle of a step that holds an approval window: the device key alone signs it (`v1`),
   * never as a tap in the window (`v2`, `w=`), and the window stays for the step's other calls.
   */
  @Test fun aSignInCancelInsideAnApprovalWindowIsSignedByTheDeviceKeyAlone() = kotlinx.coroutines.test.runTest {
    val p = planque().also {
      it.signer = { "window-tap" }
      it.window = "win_abcdefghijklmnopqrstuvwxyz"
    }
    transport.answer("POST /v1/accounts/t_01/grants/g1/sign-in/cancel", 200, grant(status = "needs_reconnect"))
    p.cancelSignIn("g1") { "device-alone" }
    val sent = transport.requestsTo("POST /v1/accounts/t_01/grants/g1/sign-in/cancel").single()
    val header = sent.headers.getValue("Planque-Device-Signature")
    assertTrue(header, Regex("^t=[^,]+,v1=device-alone,d=dev_1$").matches(header))
    assertEquals("{}", String(sent.body!!))
    assertEquals("win_abcdefghijklmnopqrstuvwxyz", p.window)
  }
}
