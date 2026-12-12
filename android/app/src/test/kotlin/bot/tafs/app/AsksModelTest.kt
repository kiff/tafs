package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.Ask
import bot.tafs.app.kiff.AskAct
import bot.tafs.app.kiff.Asks
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Words
import bot.tafs.app.views.askTitle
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
 * A computer's asks on the phone (design/add-this-mac.md): read with Needs you and again on a `computer_ask` push, approved by
 * sending the stored request behind the fingerprint, declined signed, and never sent when the phone has no screen for the act.
 */
class AsksModelTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val t0 = Instant.parse("2026-12-12T21:00:00Z")
  private val asksRead = "GET /v1/me/asks"

  private fun sha(s: String) = MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }

  private fun ask(id: String, url: String, body: String) = Ask(id = id, status = "open", computer = "dev_mac", computerName = "Work Mac", method = "POST", url = url, body = body, bodySha256 = sha(body))

  private fun asksJson(vararg asks: Ask) = asks.joinToString(",", """{"asks":[""", "]}") {
    """{"id":"${it.id}","status":"open","computer":"dev_mac","computer_name":"Work Mac","method":"POST","url":"${it.url}","body":${quoted(it.body)},"body_sha256":"${it.bodySha256}"}"""
  }

  private fun quoted(s: String) = "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""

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

  @Test fun aComputerAskPushReadsTheAsksAgain() = runTest {
    val m = model()
    val room = ask("ask_1", "https://api.kiff.dev/v1/me/mandates/c_9/extra-room", """{"units":3}""")
    transport.answer(asksRead, 200, asksJson(room))
    m.readChange(bot.tafs.app.push.AlertPayload.COMPUTER_ASK, null)
    assertEquals(listOf("ask_1"), m.asks.value.map { it.id })
    assertEquals(AskAct.ExtraRoom("c_9"), m.askAct(m.asks.value.single()))
  }

  @Test fun approvingSendsTheStoredRequestNamingTheAskThenReadsAgain() = runTest {
    val m = model()
    val body = """{ "units":3 }"""
    val room = ask("ask_1", "https://api.kiff.dev/v1/me/mandates/c_9/extra-room", body)
    transport.answer(asksRead, 200, asksJson(room))
    transport.answer("POST /v1/me/mandates/c_9/extra-room", 200)
    m.loadAsks()
    transport.answer(asksRead, 200, """{"asks":[]}""")
    assertTrue(m.approveAsk(m.asks.value.single(), "Extra room"))
    val sent = transport.requestsTo("POST /v1/me/mandates/c_9/extra-room").single()
    assertArrayEquals(body.toByteArray(), sent.body)
    assertEquals("ask_1", sent.headers[Asks.HEADER])
    assertTrue(sent.headers["KIFF-Device-Signature"]!!.startsWith("t="))
    assertTrue(m.asks.value.isEmpty())
    assertNull(m.askError.value)
  }

  /** An act the phone has no screen for is never sent, whatever is pressed. */
  @Test fun anAskThePhoneCantDrawIsNeverSent() = runTest {
    val m = model()
    val pair = ask("ask_2", "https://api.kiff.dev/v1/me/pairings", """{"device":"x"}""")
    transport.answer(asksRead, 200, asksJson(pair))
    m.loadAsks()
    assertNull(m.askAct(m.asks.value.single()))
    assertFalse(m.approveAsk(m.asks.value.single(), "x"))
    assertTrue(transport.requestsTo("POST /v1/me/pairings").isEmpty())
  }

  @Test fun decliningIsSignedAndReadsAgain() = runTest {
    val m = model()
    val room = ask("ask_1", "https://api.kiff.dev/v1/me/mandates/c_9/extra-room", """{"units":3}""")
    transport.answer(asksRead, 200, asksJson(room))
    transport.answer("POST /v1/me/asks/ask_1/decline", 200)
    m.loadAsks()
    transport.answer(asksRead, 200, """{"asks":[]}""")
    assertTrue(m.declineAsk(m.asks.value.single(), Words.Coach.Approval.decline))
    assertTrue(transport.requestsTo("POST /v1/me/asks/ask_1/decline").single().headers["KIFF-Device-Signature"]!!.startsWith("t="))
    assertTrue(m.asks.value.isEmpty())
  }

  @Test fun eachActIsTitledInTheWordsThePhoneAlreadyShows() {
    val names = mapOf("tf_1" to "Inbox")
    assertEquals(Words.Version.newCard, askTitle(AskAct.NewCard, names::get))
    assertEquals(Words.Version.newCard, askTitle(AskAct.ConfirmDraft("d_1"), names::get))
    assertEquals(Words.NeedsYou.extraRoom, askTitle(AskAct.ExtraRoom("c_9"), names::get))
    assertEquals(Words.Version.Prompt.use(n = "3", taf = "Inbox"), askTitle(AskAct.Switch("tf_1", 3), names::get))
    // A taf this phone doesn't know: drawn as one a phone can't approve.
    assertNull(askTitle(AskAct.Live("tf_unknown", 2), names::get))
  }
}
