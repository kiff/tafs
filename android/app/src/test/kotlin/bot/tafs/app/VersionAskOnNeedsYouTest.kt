package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.Ask
import bot.tafs.app.kiff.AskFrame
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.views.versionAskDrawable
import java.security.MessageDigest
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A computer's ask for a version, on Needs you: a yes signs the version's Card, so it's offered only where that Card is drawn whole.
 * One with no Card here, one that draws nothing, and one that takes away what KIFF's lines don't say are Decline alone, and never
 * sent. A yes a server refused takes the Approve away until the request itself is gone; one that never reached a server keeps it.
 */
class VersionAskOnNeedsYouTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val t0 = Instant.parse("2026-12-27T07:25:00Z")
  private val asksRead = "GET /v1/me/asks"
  private val versionsRead = "GET /v1/tafs/tf_1/versions"

  private fun sha(s: String) = MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }

  private fun ask(id: String, url: String, body: String = "{}") = Ask(id = id, status = "open", computer = "dev_pc", computerName = "Work PC", method = "POST", url = url, body = body, bodySha256 = sha(body))

  private fun asksJson(vararg asks: Ask) = asks.joinToString(",", """{"asks":[""", "]}") {
    """{"id":"${it.id}","status":"open","computer":"dev_pc","computer_name":"Work PC","method":"POST","url":"${it.url}","body":"${it.body.replace("\"", "\\\"")}","body_sha256":"${it.bodySha256}"}"""
  }

  private suspend fun model(): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also { it.restore() }
  }

  private val live4 = "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/4/live"
  private val versions = """{"versions":[
      {"n":1,"note":"As it was set up","created":"2026-12-26T09:00:00Z"},
      {"n":4,"note":"Adds Stripe","created":"2026-12-27T07:00:00Z","draft":"dr_4"}]}"""
  private val drawn = """{"id":"dr_4","status":"draft","cards":[{"lines":["Reads Stripe"]}],"category_lines":[{"group":"goes_ahead","category":"plain","words":"Reads Stripe"}]}"""

  private suspend fun loadWith(m: AppModel, vararg asks: Ask, draft: String? = drawn) {
    transport.answer(asksRead, 200, asksJson(*asks))
    transport.answer(versionsRead, 200, versions)
    if (draft != null) transport.answer("GET /v1/me/agent-drafts/dr_4", 200, draft)
    m.loadAsks()
  }

  /** The 27 December request: "Use version 1 …, As it was set up", with no Card line at all. Its note is no Card. */
  @Test fun aVersionWithNoCardHereIsDeclineAlone() = runTest {
    val m = model()
    val back = ask("ask_1", "https://cloud.tafs.kiff.dev/v1/tafs/tf_1/versions/1/switch")
    loadWith(m, back)
    val frame = m.askFrames.value["ask_1"] as AskFrame.Version
    assertNull(frame.draft)
    assertFalse(versionAskDrawable(frame))
    assertFalse(m.approveAsk(m.asks.value.single(), "x"))
    assertTrue(transport.requestsTo("POST /v1/tafs/tf_1/versions/1/switch").isEmpty())
  }

  /** A version whose Card retires another, with none of KIFF's lines to say what goes: nothing drawn says it, so no yes. */
  @Test fun aVersionThatTakesAwayUnsaidIsDeclineAlone() = runTest {
    val m = model()
    val unsaid = """{"id":"dr_4","status":"draft","cards":[{"lines":["Reads Stripe"]}],"retires":[{"id":"c_1"}]}"""
    loadWith(m, ask("ask_2", live4), draft = unsaid)
    // Refused as it's read (its draft isn't worded), so it has no frame at all: Decline alone.
    assertNull(m.askFrames.value["ask_2"])
    assertFalse(m.approveAsk(m.asks.value.single(), "x"))
    // And a frame holding such a draft, however it came, is no yes either.
    val draft = KiffClient.json.decodeFromString<bot.tafs.app.kiff.AgentDraft>(unsaid)
    assertTrue(draft.takesAwayUnsaid)
    assertFalse(versionAskDrawable(AskFrame.Version("Adds Stripe", draft)))
    assertTrue(transport.requestsTo("POST /v1/tafs/tf_1/versions/4/live").isEmpty())
  }

  /** Its Card drawn whole, in KIFF's own lines: the one way a version is approved here. */
  @Test fun aVersionWithItsCardDrawnIsApprovedAndSent() = runTest {
    val m = model()
    loadWith(m, ask("ask_3", live4))
    assertTrue(versionAskDrawable(m.askFrames.value["ask_3"] as AskFrame.Version))
    transport.answer("POST /v1/tafs/tf_1/versions/4/live", 200)
    transport.answer(asksRead, 200, """{"asks":[]}""")
    assertTrue(m.approveAsk(m.asks.value.single(), "Adds Stripe"))
    assertEquals(1, transport.requestsTo("POST /v1/tafs/tf_1/versions/4/live").size)
  }

  /** A yes the server refused takes the Approve away, and the next read of the same open request doesn't bring it back. */
  @Test fun aYesTheServerRefusedTakesItsApproveAway() = runTest {
    val m = model()
    val asked = ask("ask_4", live4)
    loadWith(m, asked)
    transport.answer("POST /v1/tafs/tf_1/versions/4/live", 409, """{"error":"KIFF couldn't prepare a Card for version 4"}""")
    assertFalse(m.approveAsk(m.asks.value.single(), "Adds Stripe"))
    assertNotNull(m.askError.value)
    assertNull(m.askFrames.value["ask_4"])
    loadWith(m, asked)
    assertEquals(listOf("ask_4"), m.asks.value.map { it.id })
    assertNull(m.askFrames.value["ask_4"])
    assertFalse(m.approveAsk(m.asks.value.single(), "Adds Stripe"))
    assertEquals(1, transport.requestsTo("POST /v1/tafs/tf_1/versions/4/live").size)
    // Once the request is gone, it's forgotten: a new one with its Card drawn has its yes.
    loadWith(m)
    loadWith(m, ask("ask_5", live4))
    assertTrue(versionAskDrawable(m.askFrames.value["ask_5"] as AskFrame.Version))
  }

  /** A yes that never reached a server (the network dropped) didn't happen: the Approve stays. */
  @Test fun aYesThatNeverReachedAServerKeepsItsApprove() = runTest {
    val m = model()
    loadWith(m, ask("ask_6", live4))
    transport.drop("POST /v1/tafs/tf_1/versions/4/live")
    assertFalse(m.approveAsk(m.asks.value.single(), "Adds Stripe"))
    assertNotNull(m.askFrames.value["ask_6"])
  }
}
