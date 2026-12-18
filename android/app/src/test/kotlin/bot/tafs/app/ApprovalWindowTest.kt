package bot.tafs.app

import bot.tafs.app.model.Words
import bot.tafs.app.kiff.ApprovalWindow
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.KiffError
import bot.tafs.app.kiff.PlanqueClient
import bot.tafs.app.kiff.PlanqueError
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Test

/**
 * The approval window (kiff/tafs#494): one fingerprint opens it at KIFF, then a routine approval is a tap, signed by the device key
 * with the window's id. KIFF and planque decide; the phone falls back to the approval key, or opens a new window, when told.
 */
class ApprovalWindowTest {
  private val transport = FakeTransport()
  private val window = "win_abcdefghijklmnopqrstuvwxyz"
  private fun client() = KiffClient(transport, token = "tok").also { it.tenant = "t_01" }
  /** The phone's clock: 11:00 unless a test moves it, as a slow touch does. */
  private var now = java.time.Instant.parse("2026-11-05T11:00:00Z")
  private val at: () -> java.time.Instant = { now }
  /** A window's body with its fresh nonce (32 hex characters, new each time) read as N. */
  private fun noNonce(body: String): String {
    val nonce = Regex(""""nonce":"([0-9a-f]{32})"""").find(body)?.groupValues?.get(1) ?: error("no 32-hex nonce in $body")
    return body.replace(nonce, "N")
  }

  /**
   * A fingerprint prompt left up five minutes (the 8 Dec Card at 17:24): the window's `expires` counts from the touch, so KIFF gets
   * one still five minutes ahead, never one already past.
   */
  @Test fun aSlowTouchStillOpensAWholeWindow() = runTest {
    val c = client().also {
      it.setupSigner = { "dev" }
      // The prompt comes up at 11:00; the person touches at 11:05:02, and only then is the body built.
      it.approvalSigner = { built -> now = java.time.Instant.parse("2026-11-05T11:05:02Z"); built(); "app" }
    }
    transport.answer("POST /v1/me/window", 201, """{"window":{"id":"$window","open":true}}""")
    c.openWindow(300, null, at, c.approvalSigner!!)
    val body = String(transport.requestsTo("POST /v1/me/window").single().body!!)
    assertTrue(body, body.contains(""""expires":"2026-11-05T11:10:02Z""""))
  }

  /** Each opening draws its own nonce, inside the signer's builder: two opens never send the same one, so KIFF can't take one for a replay. */
  @Test fun eachOpeningDrawsItsOwnNonce() = runTest {
    val c = client().also { it.setupSigner = { "dev" }; it.approvalSigner = { built -> built(); "app" } }
    transport.answer("POST /v1/me/window", 201, """{"window":{"id":"$window","open":true}}""")
    c.openWindow(300, null, at, c.approvalSigner!!)
    c.openWindow(300, null, at, c.approvalSigner!!)
    val nonces = transport.requestsTo("POST /v1/me/window").map {
      KiffClient.json.parseToJsonElement(String(it.body!!)).jsonObject.getValue("nonce").jsonPrimitive.content
    }
    assertEquals(2, nonces.size)
    assertEquals(32, nonces[0].length)
    assertTrue(nonces.toString(), nonces[0] != nonces[1])
  }

  /**
   * KIFF no longer takes this phone's approval key: the window's opening (sent as signed, like a request sent together) tells the
   * app, as every other request does, so the person is asked to sign in again, never told their touch was too slow.
   */
  @Test fun aWindowRefusedForALostApprovalKeyTellsTheApp() = runTest {
    for (body in listOf("""{"error":"approval_key_required"}""", """{"error":"forbidden","reason":"approval_key_required"}""")) {
      transport.reset()
      var told = 0
      val c = client().also { it.setupSigner = { "dev" }; it.approvalSigner = { built -> built(); "app" }; it.approvalKeyRequired = { told++ } }
      transport.answer("POST /v1/me/window", 403, body)
      try {
        c.openWindow(300, null, at, c.approvalSigner!!)
        fail("opened")
      } catch (e: KiffError.ApprovalKeyRequired) {
      }
      assertEquals(body, 1, told)
      assertNull(c.window)
    }
  }

  @Test fun theWindowMessageIsKiffsRequestWithTheWindowLast() {
    val message = String(KiffClient.requestMessageWindow("t_01", "POST", "/v1/me/mandates", "{}".toByteArray(), "2026-11-05T11:00:00Z", window))
    assertEquals(
      listOf("kiff.request.v2", "t_01", "POST", "/v1/me/mandates", "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a", "2026-11-05T11:00:00Z", window),
      message.split("\n"),
    )
  }

  @Test fun planquesWindowMessageIsItsRequestWithTheWindowLastAndNoneWithoutOne() {
    val body = "{}".toByteArray()
    val v2 = String(PlanqueClient.messageWindow("https://planque.example/", "t_01", "POST", "/v1/accounts/t_01/grants/g1/approve", body, "2026-11-05T11:00:00Z", window))
    assertEquals(listOf("planque.request.v2", "https://planque.example", "t_01", "POST", "/v1/accounts/t_01/grants/g1/approve"), v2.split("\n").take(5))
    assertEquals(window, v2.split("\n").last())
    val v1 = PlanqueClient.messageWindow("https://planque.example", "t_01", "POST", "/v1/accounts/t_01/grants/g1/approve", body, "2026-11-05T11:00:00Z", null)
    assertTrue(v1.contentEquals(PlanqueClient.message("https://planque.example", "t_01", "POST", "/v1/accounts/t_01/grants/g1/approve", body, "2026-11-05T11:00:00Z")))
  }

  /** The taf whose step opens the window goes in the opening, signed with the rest; a blank one is left out. */
  @Test fun theOpeningNamesTheTafWhoseStepOpensIt() = runTest {
    val c = client().also {
      it.setupSigner = { "dev" }
      // The approval key signs what the builder makes once the person approved, as the phone's signer does.
      it.approvalSigner = { built -> built(); "app" }
    }
    transport.answer("POST /v1/me/window", 201, """{"window":{"id":"$window","open":true}}""")
    transport.answer("POST /v1/me/window", 201, """{"window":{"id":"$window","open":true}}""")
    c.openWindow(300, "refunds-1", at, c.approvalSigner!!)
    c.openWindow(300, " ", at, c.approvalSigner!!)
    val (named, blank) = transport.requestsTo("POST /v1/me/window").map { noNonce(String(it.body!!)) }
    assertEquals("""{"message":"kiff.window.v1","expires":"2026-11-05T11:05:00Z","nonce":"N","agent":"refunds-1"}""", named)
    assertEquals("""{"message":"kiff.window.v1","expires":"2026-11-05T11:05:00Z","nonce":"N"}""", blank)
  }

  @Test fun openingIsSignedByTheApprovalKeyWithKiffsMessageAndHoldsTheWindow() = runTest {
    val signed = mutableListOf<String>()
    val c = client().also {
      it.setupSigner = { "dev" }
      it.approvalSigner = { built -> signed += String(built()).lines()[3]; "app" }
    }
    transport.answer("POST /v1/me/window", 201, """{"window":{"id":"$window","expires":"2026-11-05T11:05:00Z","open":true,"words":"No fingerprint for the next 4 minutes"}}""")
    val opened = c.openWindow(300, null, at, c.approvalSigner!!)
    assertEquals(listOf("/v1/me/window"), signed)
    val request = transport.requestsTo("POST /v1/me/window").single()
    assertTrue(request.headers["KIFF-Device-Signature"]!!.contains(",v1=app"))
    assertEquals("""{"message":"kiff.window.v1","expires":"2026-11-05T11:05:00Z","nonce":"N"}""", noNonce(String(request.body!!)))
    assertEquals(window, opened.id)
    assertEquals(window, c.window?.id)
  }

  @Test fun insideAWindowWhatTheApprovalKeyWouldSignIsATapByTheDeviceKey() = runTest {
    val signed = mutableListOf<String>()
    val c = client().also {
      it.setupSigner = { m -> signed += "device:" + String(m).lines().first(); "dev" }
      it.approvalSigner = { built -> signed += "approval:" + String(built()).lines().first(); "app" }
      it.window = ApprovalWindow(window, open = true)
      it.signsInWindow = true
    }
    transport.answer("POST /v1/agents/a1/resume", 200)
    transport.answer("POST /v1/me/time-zone", 200)
    c.send("POST", "/v1/agents/a1/resume")
    c.send("POST", "/v1/me/time-zone", mapOf("time_zone" to "UTC"))
    assertEquals(listOf("device:kiff.request.v2", "device:kiff.request.v1"), signed)
    val header = transport.requestsTo("POST /v1/agents/a1/resume").single().headers["KIFF-Device-Signature"]!!
    assertTrue(header, Regex("^t=[^,]+,v2=dev,w=$window$").matches(header))
    // What grants nothing is signed as before, never with the window.
    assertTrue(transport.requestsTo("POST /v1/me/time-zone").single().headers["KIFF-Device-Signature"]!!.contains(",v1=dev"))
  }

  /** Inside the call that said "Approve", a Card's confirm for the same setup is a tap too: the window signs it. */
  @Test fun aCardsConfirmInTheTappedCallIsSignedInTheWindow() = runTest {
    val signed = mutableListOf<String>()
    val c = client().also {
      it.setupSigner = { m -> signed += "device:" + String(m).lines().first(); "dev" }
      it.approvalSigner = { built -> signed += "approval:" + String(built()).lines().first(); "app" }
      it.window = ApprovalWindow(window, open = true)
      it.signsInWindow = true
    }
    transport.answer("POST /v1/me/agent-drafts/d1/confirm", 200)
    c.send("POST", "/v1/me/agent-drafts/d1/confirm")
    assertEquals(listOf("device:kiff.request.v2"), signed)
    val header = transport.requestsTo("POST /v1/me/agent-drafts/d1/confirm").single().headers["KIFF-Device-Signature"]!!
    assertTrue(header, Regex("^t=[^,]+,v2=dev,w=$window$").matches(header))
  }

  /**
   * A window held from an earlier approval signs nothing on its own: outside the call whose button said "Approve", a draft's
   * confirm asks for the fingerprint (the approval key), even while the window is open.
   */
  @Test fun aHeldWindowSignsNothingOutsideTheCallThatSaidApprove() = runTest {
    val signed = mutableListOf<String>()
    val c = client().also {
      it.setupSigner = { m -> signed += "device:" + String(m).lines().first(); "dev" }
      it.approvalSigner = { built -> signed += "approval:" + String(built()).lines().first(); "app" }
      it.window = ApprovalWindow(window, open = true)
    }
    transport.answer("POST /v1/me/agent-drafts/d1/confirm", 200)
    c.send("POST", "/v1/me/agent-drafts/d1/confirm")
    assertEquals(listOf("approval:kiff.request.v1"), signed)
    val header = transport.requestsTo("POST /v1/me/agent-drafts/d1/confirm").single().headers["KIFF-Device-Signature"]!!
    assertTrue(header, Regex("^t=[^,]+,v1=app$").matches(header))
    assertEquals("the window stays held for a later tap", window, c.window?.id)
  }

  /** Adding someone to a group is the approval key's even inside a held window: never a tap, and the window stays for the rest. */
  @Test fun addingSomeoneToAGroupIsNeverATapInTheWindow() = runTest {
    val signed = mutableListOf<String>()
    val c = client().also {
      it.setupSigner = { m -> signed += "device:" + String(m).lines().first(); "dev" }
      it.approvalSigner = { built -> signed += "approval:" + String(built()).lines().first(); "app" }
      it.window = ApprovalWindow(window, open = true)
      it.signsInWindow = true
    }
    transport.answer("PUT /v1/groups/g1/members/s1", 200)
    transport.answer("DELETE /v1/groups/g1/members/s1", 200)
    transport.answer("POST /v1/agents/a1/resume", 200)
    c.send("PUT", "/v1/groups/g1/members/s1", mapOf("role" to "member"))
    c.send("DELETE", "/v1/groups/g1/members/s1")
    c.send("POST", "/v1/agents/a1/resume")
    assertEquals(listOf("approval:kiff.request.v1", "device:kiff.request.v1", "device:kiff.request.v2"), signed)
    val add = transport.requestsTo("PUT /v1/groups/g1/members/s1").single().headers["KIFF-Device-Signature"]!!
    assertTrue(add, Regex("^t=[^,]+,v1=app$").matches(add))
    // Taking someone out takes authority away: the current key, as before, never the window.
    val removal = transport.requestsTo("DELETE /v1/groups/g1/members/s1").single().headers["KIFF-Device-Signature"]!!
    assertTrue(removal, Regex("^t=[^,]+,v1=dev$").matches(removal))
    assertEquals("the window stays for the next tap", window, c.window?.id)
  }

  @Test fun anActThatTakesTheFingerprintEveryTimeIsSignedAgainByTheApprovalKeyAndTheWindowStays() = runTest {
    val signed = mutableListOf<String>()
    val c = client().also {
      it.setupSigner = { m -> signed += "device:" + String(m).lines().first(); "dev" }
      it.approvalSigner = { built -> signed += "approval:" + String(built()).lines().first(); "app" }
      it.window = ApprovalWindow(window, open = true)
      it.signsInWindow = true
    }
    transport.answer("POST /v1/me/did-this-happen/p1", 403, """{"error":"critical_key_required","detail":"No takes your fingerprint"}""")
    transport.answer("POST /v1/me/did-this-happen/p1", 200)
    c.answerDidThisHappen("p1", false)
    assertEquals(listOf("device:kiff.request.v2", "approval:kiff.request.v1"), signed)
    assertEquals(window, c.window?.id)
  }

  @Test fun aWindowThatEndedIsForgottenAndTheApprovalKeySignsAgainOnce() = runTest {
    val signed = mutableListOf<String>()
    val c = client().also {
      it.setupSigner = { m -> signed += "device:" + String(m).lines().first(); "dev" }
      it.approvalSigner = { built -> signed += "approval:" + String(built()).lines().first(); "app" }
      it.window = ApprovalWindow(window, open = true)
      it.signsInWindow = true
    }
    transport.answer("POST /v1/agents/a1/resume", 403, """{"error":"window_required"}""")
    transport.answer("POST /v1/agents/a1/resume", 403, """{"error":"window_required"}""")
    try {
      c.send("POST", "/v1/agents/a1/resume")
      fail("a second refusal is the service's")
    } catch (e: KiffError.Server) {
      assertEquals(403, e.status)
    }
    assertEquals(listOf("device:kiff.request.v2", "approval:kiff.request.v1"), signed)
    assertNull(c.window)
  }

  /**
   * A Card that widens something (a new Card's first money or delete, one beside the holder's own) takes the fingerprint even in a
   * window: KIFF answers a window-signed confirm `critical_key_required`, and the approval key signs it again, behind its
   * fingerprint. The confirm goes through; it's never left failed, which tafs cloud would tell Coach as a refusal.
   */
  @Test fun aCardThatWidensIsSignedAgainByTheApprovalKeyEvenInAWindow() = runTest {
    val signed = mutableListOf<String>()
    val c = client().also {
      it.setupSigner = { m -> signed += "device:" + String(m).lines().first(); "dev" }
      it.approvalSigner = { built -> signed += "approval:" + String(built()).lines().first(); "app" }
      it.window = ApprovalWindow(window, open = true)
      it.signsInWindow = true
    }
    transport.answer("POST /v1/me/agent-drafts/d1/confirm", 403, """{"error":"critical_key_required","detail":"A new Card's first refund takes your fingerprint"}""")
    transport.answer("POST /v1/me/agent-drafts/d1/confirm", 200, """{"id":"d1","status":"confirmed","version":"v1"}""")
    c.confirmDraft("d1", "v1")
    assertEquals(listOf("device:kiff.request.v2", "approval:kiff.request.v1"), signed)
    val second = transport.requestsTo("POST /v1/me/agent-drafts/d1/confirm").last().headers["KIFF-Device-Signature"]!!
    assertTrue(second, Regex("^t=[^,]+,v1=app$").matches(second))
    assertEquals("the window stays for a Card that widens nothing", window, c.window?.id)
  }

  /** KIFF refuses a window opened for another taf (`window_scope`): the approval key signs it once more, and the window stays. */
  @Test fun anotherTafsWindowIsRefusedAndTheApprovalKeySignsAgain() = runTest {
    val signed = mutableListOf<String>()
    val c = client().also {
      it.setupSigner = { m -> signed += "device:" + String(m).lines().first(); "dev" }
      it.approvalSigner = { built -> signed += "approval:" + String(built()).lines().first(); "app" }
      it.window = ApprovalWindow(window, open = true)
      it.signsInWindow = true
    }
    transport.answer("POST /v1/me/agent-drafts/d1/confirm", 403, """{"error":"window_scope"}""")
    transport.answer("POST /v1/me/agent-drafts/d1/confirm", 200)
    c.send("POST", "/v1/me/agent-drafts/d1/confirm")
    assertEquals(listOf("device:kiff.request.v2", "approval:kiff.request.v1"), signed)
    val second = transport.requestsTo("POST /v1/me/agent-drafts/d1/confirm").last().headers["KIFF-Device-Signature"]!!
    assertTrue(second, Regex("^t=[^,]+,v1=app$").matches(second))
    assertEquals(window, c.window?.id)
  }

  @Test fun withNoApprovalKeyARefusalInTheWindowKeepsKiffsCodeAndSaysItInTheAppsWords() = runTest {
    val c = client().also {
      it.setupSigner = { "dev" }
      it.window = ApprovalWindow(window, open = true)
      it.signsInWindow = true
    }
    transport.answer("POST /v1/agents/a1/resume", 403, """{"error":"critical_key_required","detail":"Resuming takes your fingerprint"}""")
    try {
      c.send("POST", "/v1/agents/a1/resume")
      fail("refused")
    } catch (e: KiffError.WindowRefused) {
      assertEquals("critical_key_required", e.code)
      // KIFF's `detail` is for the log: the person reads the app's own line.
      assertEquals(Words.Error.needsConfirmationFirst, e.message)
    }
  }

  /** Renewing by use: device-signed, an empty body, and KIFF's answer is the window held, slid five minutes from now. */
  @Test fun renewingIsDeviceSignedAndHoldsTheWindowKiffAnswers() = runTest {
    val c = client().also { it.window = ApprovalWindow(window, open = true, expires = "2026-11-05T11:05:00Z") }
    transport.answer("POST /v1/me/window/$window/renew", 200, """{"window":{"id":"$window","expires":"2026-11-05T11:09:30Z","open":true}}""")
    val slid = c.renewWindow { "dev" }
    assertEquals("2026-11-05T11:09:30Z", slid?.expires)
    assertEquals("2026-11-05T11:09:30Z", c.window?.expires)
    val sent = transport.requestsTo("POST /v1/me/window/$window/renew").single()
    assertTrue(sent.headers["KIFF-Device-Signature"]!!, sent.headers["KIFF-Device-Signature"]!!.contains(",v1=dev"))
    assertEquals("{}", String(sent.body!!))
  }

  /** A window KIFF no longer holds open for this session (409, 404) is forgotten; a 503 keeps it and throws. */
  @Test fun aRenewalKiffRefusesForgetsTheWindowAndOneUnreachedKeepsIt() = runTest {
    for (status in listOf(409, 404)) {
      val c = client().also { it.window = ApprovalWindow(window, open = true) }
      transport.answer("POST /v1/me/window/$window/renew", status, """{"error":"window_required"}""")
      assertNull("$status", c.renewWindow { "dev" })
      assertNull("$status: forgotten", c.window)
    }
    val c = client().also { it.window = ApprovalWindow(window, open = true) }
    transport.answer("POST /v1/me/window/$window/renew", 503, """{"error":"window_unavailable"}""")
    assertTrue(runCatching { c.renewWindow { "dev" } }.isFailure)
    assertEquals(window, c.window?.id)
  }

  @Test fun closingIsDeviceSignedAndForgetsTheWindowWhateverKiffAnswers() = runTest {
    val c = client().also { it.window = ApprovalWindow(window, open = true)
      it.signsInWindow = true }
    transport.answer("POST /v1/me/window/$window/close", 503)
    runCatching { c.closeWindow { "dev" } }
    assertNull(c.window)
    val header = transport.requestsTo("POST /v1/me/window/$window/close").single().headers["KIFF-Device-Signature"]!!
    assertTrue(header, header.contains(",v1=dev"))
  }

  /**
   * A confirm after the vendor's page is signed by the approval key behind its own fingerprint, never in the window the step rode:
   * that window ended when the vendor's page took the screen (1 Dec, a Stripe confirm refused four times as "device key short of
   * the route"). `v1`, no `w=`, the signature over planque's message for exactly this request, timed when the person approved.
   */
  @Test fun aConfirmWithTheApprovalKeyIsSignedOutsideAnyWindow() = runTest {
    val planque = PlanqueClient(transport, "https://planque.example").also {
      it.tenant = "t_01"
      it.deviceId = "dev_phone"
      it.signer = { "dev" }
      it.window = window
    }
    transport.answer("POST /v1/accounts/t_01/grants/g1/confirm", 200, """{"id":"g1","status":"connected","vendor":"Stripe"}""")
    var built: ByteArray? = null
    planque.confirmWithApprovalKey("g1", "c0de") { build -> built = build(); "approval" }
    val sent = transport.requestsTo("POST /v1/accounts/t_01/grants/g1/confirm").single()
    val header = sent.headers["Planque-Device-Signature"]!!
    assertTrue(header, Regex("^t=[^,]+,v1=approval,d=dev_phone$").matches(header))
    val at = header.substringAfter("t=").substringBefore(",")
    val expected = PlanqueClient.messageWindow("https://planque.example", "t_01", "POST", "/v1/accounts/t_01/grants/g1/confirm", sent.body!!, at, null)
    assertTrue("signed over this request's own message", expected.contentEquals(built))
    assertEquals("the window the step rode is left as it was for the step's own calls", window, planque.window)
  }

  @Test fun aConfirmWhoseSignerNeverBuiltTheMessageSendsNothing() = runTest {
    val planque = PlanqueClient(transport, "https://planque.example").also {
      it.tenant = "t_01"
      it.deviceId = "dev_phone"
    }
    try {
      planque.confirmWithApprovalKey("g1", "c0de") { "approval" }
      fail("refused")
    } catch (e: PlanqueError.NotSigning) {
      // nothing signed over this request
    }
    assertTrue(transport.requestsTo("POST /v1/accounts/t_01/grants/g1/confirm").isEmpty())
  }

  @Test fun planqueSignsInTheWindowItIsGivenAndSaysWhenItEnded() = runTest {
    val planque = PlanqueClient(transport, "https://planque.example").also {
      it.tenant = "t_01"
      it.deviceId = "dev_phone"
      it.signer = { "dev" }
      it.window = window
    }
    transport.answer("POST /v1/accounts/t_01/grants/g1/approve", 403, """{"error":"Your approval window has ended.","code":"window_required"}""")
    try {
      planque.approveAsAsked("g1", kotlinx.serialization.json.JsonObject(emptyMap()))
      fail("refused")
    } catch (e: PlanqueError.WindowRequired) {
      // planque's `error` is for the log: the person reads the app's own line.
      assertEquals(Words.Error.approvalWindowEnded, e.message)
    }
    val header = transport.requestsTo("POST /v1/accounts/t_01/grants/g1/approve").single().headers["Planque-Device-Signature"]!!
    assertTrue(header, Regex("^t=[^,]+,v2=dev,w=$window,d=dev_phone$").matches(header))
    assertNull(planque.window)
  }
}
