package bot.tafs.app

import bot.tafs.app.kiff.Ask
import bot.tafs.app.kiff.AskAct
import bot.tafs.app.kiff.Asks
import bot.tafs.app.kiff.KiffClient
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A computer's ask (design/add-this-mac.md): the phone draws and signs only the acts it has an approval screen for, by the rules
 * every phone shares (vectors/asks-act.json).
 */
class AsksTest {
  private object MessageDigestHex {
    fun sha256(b: ByteArray) = java.security.MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it) }
  }

  private val kiff = "https://api.kiff.dev"
  private val tafs = "https://cloud.tafs.kiff.dev"


  private val vector = KiffClient.json.parseToJsonElement(java.io.File("../../vectors/asks-act.json").readText()).jsonObject
  private fun ask(c: JsonObject) = Ask(
    id = "ask_1", status = "open", computerName = "Mac", method = c.s("method"), url = c.s("url"), body = c.s("body"), bodySha256 = c.s("body_sha256"),
  )
  private fun JsonObject.s(key: String) = this[key]!!.jsonPrimitive.content

  /** The act the shared file names, as this app's [AskAct]. */
  private fun act(a: JsonObject): AskAct = when (a.s("kind")) {
    "confirm_draft" -> AskAct.ConfirmDraft(a.s("draft"))
    "new_card" -> AskAct.NewCard
    "extra_room" -> AskAct.ExtraRoom(a.s("card"))
    "switch" -> AskAct.Switch(a.s("taf"), a.s("version").toInt())
    "go_back" -> AskAct.GoBack(a.s("taf"), a.s("version").toInt())
    "live" -> AskAct.Live(a.s("taf"), a.s("version").toInt())
    "trial_install" -> AskAct.TrialInstall(a.s("taf"))
    else -> error("an act kind this app doesn't know: ${a.s("kind")}")
  }

  /** Each askable act on its own service's host, as the shared file has it (vectors/asks-act.json, which the iPhone reads too). */
  @Test fun eachDrawnCaseIsTheFilesAct() {
    val drawn = vector["drawn"]!!.jsonArray.map { it.jsonObject }
    assertTrue(drawn.isNotEmpty())
    for (c in drawn) assertEquals("${c.s("method")} ${c.s("url")}", act(c["act"]!!.jsonObject), Asks.act(ask(c), vector.s("kiff"), vector.s("tafs")))
    // Every kind the file lists is one this app draws.
    assertEquals(vector["act_kinds"]!!.jsonArray.map { it.jsonPrimitive.content }.toSet(), drawn.map { it["act"]!!.jsonObject.s("kind") }.toSet())
  }

  /** Never drawn, so never signed: each with the file's reason. */
  @Test fun eachNeverDrawnCaseIsNull() {
    val no = vector["never_drawn"]!!.jsonArray.map { it.jsonObject }
    assertTrue(no.isNotEmpty())
    for (c in no) assertNull("${c.s("why")}: ${c.s("method")} ${c.s("url")}", Asks.act(ask(c), vector.s("kiff"), vector.s("tafs")))
  }

  /** Declining is the phone's answer: signed, and by the approval key, as KIFF takes it. */
  @Test fun aDeclineIsSignedByTheApprovalKey() {
    val path = Asks.declinePath("ask_1")
    assertEquals("/v1/me/asks/ask_1/decline", path)
    assertTrue(KiffClient.signsSetup(path))
    assertTrue(KiffClient.grantsAuthority("POST", path))
    // A new Card and more room on one give authority: the approval key signs them, whoever asked. A Card's own read isn't signed.
    for (grant in listOf("/v1/me/mandates", "/v1/me/mandates/c_9/extra-room")) {
      assertTrue(grant, KiffClient.signsSetup(grant))
      assertTrue(grant, KiffClient.grantsAuthority("POST", grant))
    }
    for (other in listOf("/v1/me/mandates/c_9", "/v1/me/mandates//extra-room", "/v1/me/mandates/c_9/extra-room/x")) assertFalse(other, KiffClient.isCardGrant(other))
    assertFalse(Asks.isDecline("/v1/me/asks"))
    assertFalse(Asks.isDecline("/v1/me/asks//decline"))
  }

  /**
   * The phone answers an ask on KIFF's route with the stored request itself: its body byte for byte (never encoded again, or
   * KIFF's SHA-256 wouldn't match), signed by the approval key over that body, and naming the ask; KIFF's word on the ask comes
   * back, whatever the header's case.
   */
  @Test fun anAskIsAnsweredWithTheStoredBytesSignedAndNamed() = kotlinx.coroutines.test.runTest {
    val transport = FakeTransport()
    val signed = mutableListOf<ByteArray>()
    val c = KiffClient(transport, token = "tok").also {
      it.tenant = "t_01"
      it.setupSigner = { "cur" }
      it.approvalSigner = { built -> signed += built(); "app" }
    }
    val path = "/v1/me/mandates/c_9/extra-room"
    // Spacing and order a JSON encoder wouldn't keep: what goes out must be these bytes.
    val body = """{ "units":3,  "note":"for today" }""".toByteArray()
    transport.answer("POST $path", 200, headers = mapOf("kiff-ask-status" to "changed"))
    assertEquals("changed", c.answerAsk(path, body, "ask_1"))
    val sent = transport.requestsTo("POST $path").single()
    org.junit.Assert.assertArrayEquals(body, sent.body)
    assertEquals("ask_1", sent.headers[Asks.HEADER])
    assertEquals("t=", sent.headers["KIFF-Device-Signature"]!!.take(2))
    assertTrue(sent.headers["KIFF-Device-Signature"]!!.endsWith(",v1=app"))
    // The approval key signed this path and this body.
    val message = String(signed.single())
    assertTrue(message, message.contains(path))
    assertTrue(message.contains(MessageDigestHex.sha256(body)))
  }

  /** On tafs cloud's route the same: the stored bytes, the approval key's signature over them, and the ask named. */
  @Test fun anAskOnTafsCloudsRouteIsAnsweredTheSameWay() = kotlinx.coroutines.test.runTest {
    val transport = FakeTransport()
    val cloud = bot.tafs.app.kiff.TafsCloud(transport, token = "at_1")
    val path = "/v1/tafs/t_1/versions/3/switch"
    val body = """{ "card":"c_9" }""".toByteArray()
    transport.answer("POST $path", 200)
    var message = ""
    cloud.answerAsk(path, body, "ask_2", "t_01") { built -> message = String(built()); "app" }
    val sent = transport.requestsTo("POST $path").single()
    org.junit.Assert.assertArrayEquals(body, sent.body)
    assertEquals("ask_2", sent.headers[Asks.HEADER])
    assertTrue(sent.headers["KIFF-Device-Signature"]!!.endsWith(",v1=app"))
    assertTrue(message, message.contains(path) && message.contains(MessageDigestHex.sha256(body)) && message.contains("t_01"))
  }
}
