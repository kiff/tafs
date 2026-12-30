package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.app.heldAskable
import bot.tafs.app.kiff.Ask
import bot.tafs.app.kiff.AskAct
import bot.tafs.app.kiff.AskFrame
import bot.tafs.app.kiff.Asks
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import java.security.MessageDigest
import java.time.Instant
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A computer that can't sign asks its phone to approve a held call once (design/2026-12-15-computer-asks-phone.md, the owner's
 * P1): the ask carries no body; the phone draws the held call from its own read of KIFF's record, and its fingerprint signs
 * Needs you's own answer, naming the ask. The computer's words are never drawn or signed.
 */
class AskApproveOnceTest {
  private val kiff = "https://api.kiff.dev"
  private val tafs = "https://cloud.tafs.kiff.dev"
  private fun sha(s: String) = MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }
  private fun ask(url: String, body: String = "", method: String = "POST") =
    Ask(id = "ask_1", status = "open", computer = "dev_mac", computerName = "Studio Mac", method = method, url = url, body = body, bodySha256 = sha(body))

  @Test fun approveOnceWithNoBodyIsTheAct() {
    assertEquals(AskAct.ApproveOnce("ce_1"), Asks.act(ask("$kiff/v1/me/card-exceptions/ce_1/approve-once"), kiff, tafs))
  }

  @Test fun anyBodyAtAllIsNoSuchAsk() {
    for (body in listOf("{}", "null", " ", "\n", """{"note":"x"}""")) {
      assertNull(body, Asks.act(ask("$kiff/v1/me/card-exceptions/ce_1/approve-once", body), kiff, tafs))
    }
  }

  @Test fun onlyApproveOnceOnKiffsHostIsAsked() {
    for (url in listOf(
      "$kiff/v1/me/card-exceptions/ce_1/reject",
      "$kiff/v1/me/card-exceptions/ce_1/change-card",
      "$kiff/v1/me/card-exceptions/ce_1/allow-draft",
      "$kiff/v1/me/card-exceptions/ce_1",
      "$kiff/v1/me/card-exceptions//approve-once",
      "$kiff/v1/me/card-exceptions/../approve-once",
      "$tafs/v1/me/card-exceptions/ce_1/approve-once",
      "$kiff/v2/me/card-exceptions/ce_1/approve-once",
    )) assertNull(url, Asks.act(ask(url), kiff, tafs))
    assertNull(Asks.act(ask("$kiff/v1/me/card-exceptions/ce_1/approve-once", method = "GET"), kiff, tafs))
  }

  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val t0 = Instant.parse("2026-12-15T16:00:00Z")
  private val approveOnce = "POST /v1/me/card-exceptions/ce_1/approve-once"

  private fun held(id: String = "ce_1") =
    """{"id":"$id","subject":"taf_1","action":"send_reply","title":"Send a reply","status":"held","reason_text":"A reply to a customer",""" +
      """"created_at":"2026-12-15T15:59:00Z","expires_at":"2026-12-15T17:00:00Z","accounting_version":"3","arguments":{"id":"r_1"}}"""

  private fun asksJson(url: String, body: String = "") =
    """{"asks":[{"id":"ask_1","status":"open","computer":"dev_mac","computer_name":"Studio Mac","method":"POST","url":"$url","body":"$body","body_sha256":"${sha(body)}"}]}"""

  private suspend fun model(exceptions: String): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["holds.answer"]}""")
    // The call's taf, listed: one this phone can't name is Refuse alone.
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"cid_1","name":"Replies","kiff_agent":"taf_1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[$exceptions]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also {
      it.restore()
      it.refresh()
    }
  }

  @Test fun thePhoneDrawsTheHeldCallItReadAndSignsNeedsYousAnswerNamingTheAsk() = runTest {
    val m = model(held())
    val call = m.state.value.held.single()
    transport.answer("GET /v1/me/asks", 200, asksJson("$kiff/v1/me/card-exceptions/ce_1/approve-once"))
    m.loadAsks()
    assertEquals(AskFrame.Held("ce_1"), m.askFrames.value["ask_1"])
    assertEquals(call, m.state.value.heldAskable("ce_1", t0))
    transport.answer(approveOnce, 200)
    transport.answer("GET /v1/me/asks", 200, """{"asks":[]}""")
    assertTrue(m.approveAsk(m.asks.value.single(), "Send a reply"))
    val sent = transport.requestsTo(approveOnce).single()
    assertEquals("ask_1", sent.headers[Asks.HEADER])
    // Needs you's own answer: this phone's signature over KIFF's record, never a body the computer wrote.
    val body = KiffClient.json.parseToJsonElement(String(sent.body!!)).jsonObject
    assertTrue(body.keys.toString(), body.keys.isNotEmpty())
    assertTrue("one fingerprint", auth.fingerprints.isNotEmpty())
    assertTrue(m.asks.value.isEmpty())
  }

  @Test fun aHoldThePhoneDoesntHoldIsNeverDrawnOrSent() = runTest {
    val m = model(held("ce_other"))
    transport.answer("GET /v1/me/asks", 200, asksJson("$kiff/v1/me/card-exceptions/ce_1/approve-once"))
    m.loadAsks()
    // Named, but not a call this phone holds: drawn with Decline only (no held call to draw), and Approve sends nothing.
    assertNull(m.state.value.heldAskable("ce_1", t0))
    assertFalse(m.approveAsk(m.asks.value.single(), "x"))
    assertTrue(transport.requestsTo(approveOnce).isEmpty())
    assertTrue(auth.fingerprints.isEmpty())
  }

  @Test fun anAskWithABodyIsNeverDrawnOrSent() = runTest {
    val m = model(held())
    transport.answer("GET /v1/me/asks", 200, asksJson("$kiff/v1/me/card-exceptions/ce_1/approve-once", "{}"))
    m.loadAsks()
    assertNull(m.askAct(m.asks.value.single()))
    assertNull(m.askFrames.value["ask_1"])
    assertFalse(m.approveAsk(m.asks.value.single(), "x"))
    assertTrue(transport.requestsTo(approveOnce).isEmpty())
  }

  @Test fun needsYousOwnApproveNamesNoAsk() = runTest {
    val m = model(held())
    transport.answer(approveOnce, 200)
    assertTrue(m.answer(m.state.value.held.single(), bot.tafs.app.model.Answer.ApproveOnce))
    assertNull(transport.requestsTo(approveOnce).single().headers[Asks.HEADER])
  }
}

/**
 * The computer's ask as a visible alert on the phone (design §3, frame A1): tafs cloud's fixed words, which name no item, opening
 * Needs you where the ask is drawn first, tagged by the ask so the push that ends it clears that alert and no other.
 */
class ComputerAskAlertTest {
  private val words = "Your computer asks you to approve. Open to see what."

  @Test fun theAlertShowsTafsCloudsWordsAndOpensNeedsYouTaggedByTheAsk() {
    val alert = bot.tafs.app.push.AlertPayload.parse(mapOf("kind" to "alert", "open" to "needs-you", "title" to "tafs", "body" to words, "computer_ask" to "ask_1"))
    alert as bot.tafs.app.push.Alert.Show
    assertEquals(words, alert.body)
    assertEquals(bot.tafs.app.push.AlertPayload.NEEDS_YOU, alert.open)
    assertEquals("ask:ask_1", alert.tag)
  }

  @Test fun theAsksEndClearsThatAlertOnly() {
    assertEquals(bot.tafs.app.push.Alert.Clear("ask:ask_1"), bot.tafs.app.push.AlertPayload.parse(mapOf("kind" to "answered", "computer_ask" to "ask_1")))
    assertNull(bot.tafs.app.push.AlertPayload.parse(mapOf("kind" to "answered", "computer_ask" to " ")))
  }

  @Test fun aWatchAskIsStillAWatchAsk() {
    assertEquals(bot.tafs.app.push.Alert.WatchAsk("a_1"), bot.tafs.app.push.AlertPayload.parse(mapOf("kind" to "background", "change" to "watch_ask", "ask_id" to "a_1")))
  }
}

/**
 * Which held calls a computer's Approve once may draw and sign (`heldAskable`): only one still held here, approvable once, read
 * whole, not expired and answerable, and never a purchase, a sealed fill or Coach's install, which are approved only from their
 * own card. Each refusal leaves the ask with Decline only, and nothing is sent.
 */
class HeldAskableTest {
  private val now = java.time.Instant.parse("2026-12-15T17:00:00Z")
  private fun call(change: (bot.tafs.app.model.HeldCall) -> bot.tafs.app.model.HeldCall = { it }) = change(
    bot.tafs.app.model.HeldCall(
      id = "h1", tafId = "taf_1", proposed = bot.tafs.app.model.ProposedAction(action = "send_reply", summary = "Send a reply"),
      reason = "A reply to a customer", heldAt = now.minusSeconds(60), expiresAt = now.plusSeconds(3600), kiffId = "ce_1", accountingVersion = 3,
    ),
  )
  private fun state(c: bot.tafs.app.model.HeldCall, keyLost: Boolean = false, keyed: Boolean = true) =
    bot.tafs.app.app.AppState(mode = bot.tafs.app.app.Mode.kiff, sessionHasKey = keyed, approvalKeyLost = keyLost, held = listOf(c))

  @Test fun aPlainHeldCallIsDrawn() {
    assertEquals("h1", state(call()).heldAskable("ce_1", now)?.id)
    assertNull("another hold", state(call()).heldAskable("ce_2", now))
  }

  @Test fun eachRefusalDrawsDeclineOnly() {
    val refused = mapOf(
      "a purchase" to state(call { it.copy(isPurchase = true) }),
      "a sealed fill" to state(call { it.copy(needsRelease = true) }),
      "Coach's install" to state(call { it.copy(install = bot.tafs.app.model.VersionInstall("taf_1", 2)) }),
      "expired" to state(call { it.copy(expiresAt = now.minusSeconds(1)) }),
      "not approvable once" to state(call { it.copy(approvableOnce = false) }),
      "read in part" to state(call { it.copy(unreadable = true) }),
      "no accounting version (can't be answered here)" to state(call { it.copy(accountingVersion = null) }),
      "a session with no key" to state(call(), keyed = false),
      "the approval key lost" to state(call(), keyLost = true),
    )
    for ((why, s) in refused) assertNull(why, s.heldAskable("ce_1", now))
  }

  @Test fun theComputersNameIsCleanedAndCapped() {
    fun ask(name: String) = bot.tafs.app.kiff.Ask(id = "a", computer = "dev_mac", computerName = name)
    assertEquals("Studio Mac", bot.tafs.app.views.askComputer(ask("\u202EStudio\u0007Mac\u202C")))
    assertEquals("Studio Mac", bot.tafs.app.views.askComputer(ask("  Studio Mac\u200F ")))
    assertEquals(64, bot.tafs.app.views.askComputer(ask("M".repeat(200))).length)
    // No name from the Devices list: the device's id stands in.
    assertEquals("dev_mac", bot.tafs.app.views.askComputer(ask("")))
  }
}
