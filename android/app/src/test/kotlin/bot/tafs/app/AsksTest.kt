package bot.tafs.app

import bot.tafs.app.kiff.onPlanque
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

  private val gateway = "https://mcp.kiff.dev"
  private fun asked(url: String, body: String) = Ask(id = "ask_1", status = "open", computerName = "Mac", method = "POST", url = url, body = body,
    bodySha256 = MessageDigestHex.sha256(body.toByteArray()))
  private val controlBatch = """{"connections":[{"name":"kiff_control","control":true},{"name":"kiff_control_2","control":true}]}"""

  private val planque = "https://planque.kiff.dev"
  private val approve = "$planque/v1/accounts/t_01/grants/g_1/approve"
  private val hex = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  private val hex2 = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  private val hex3 = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

  /**
   * A connection's approve, asked by a computer (KIFF's `GrantApproveAskable`): drawn only on planque's host, which the caller
   * names, only on a grant's approve, and only with a body that is exactly its own JCS bytes, hashes only. As the iPhone's
   * `testAConnectionsApproveIsPlanquesRouteWithItsJCSHashesOnly`. Fails when the body check is dropped (plant:
   * `grantApproveAskable` always true).
   */
  /**
   * A new sign-in, asked by a computer (planque's `connect-fresh`): drawn only with the approve's JCS hashes and `with_sha256`,
   * the hash of the list it brings back as the computer drew it. One with no hash, an approve with one, or anything else in it, is
   * never drawn. Fails when the fresh body check is dropped (plant: `grantFreshAskable` always true).
   */
  @Test fun aNewSignInsAskCarriesTheListsHashAndNothingElse() {
    val fresh = "$planque/v1/accounts/t_01/grants/g_1/connect-fresh"
    val plain = """{"digest":"$hex","with_sha256":"$hex3"}"""
    val profiled = """{"digest":"$hex","kiff_profile":{"profile_sha256":"$hex2"},"with_sha256":"$hex3"}"""
    assertEquals(AskAct.PlanqueGrant("t_01", "g_1", fresh = true), Asks.act(asked(fresh, plain), kiff, tafs, gateway, planque))
    assertEquals(AskAct.PlanqueGrant("t_01", "g_1", fresh = true), Asks.act(asked(fresh, profiled), kiff, tafs, gateway, planque))
    assertTrue(Asks.act(asked(fresh, plain), kiff, tafs, gateway, planque)!!.onPlanque)
    val never = mapOf(
      "no hash of the list" to asked(fresh, """{"digest":"$hex"}"""),
      "an approve carrying one" to asked(approve, plain),
      "keys out of JCS order" to asked(fresh, """{"with_sha256":"$hex3","digest":"$hex"}"""),
      "an upper-case hash" to asked(fresh, """{"digest":"$hex","with_sha256":"${hex3.uppercase()}"}"""),
      "a short hash" to asked(fresh, """{"digest":"$hex","with_sha256":"${hex3.drop(1)}"}"""),
      "a list's names in it" to asked(fresh, """{"digest":"$hex","moves":["Mail"],"with_sha256":"$hex3"}"""),
      "a hash named twice" to asked(fresh, """{"digest":"$hex","with_sha256":"$hex3","with_sha256":"$hex3"}"""),
      "on KIFF's host" to asked("https://api.kiff.dev/v1/accounts/t_01/grants/g_1/connect-fresh", plain),
    )
    for ((why, ask) in never) assertNull(why, Asks.act(ask, kiff, tafs, gateway, planque))
  }

  /**
   * The yes over the account a new sign-in landed on, asked by a computer (planque's `connect-landed`): drawn only with the approve's
   * JCS hashes and `landed_sha256`. An account's name, a login or anything else in it, a fresh list's hash, or no hash, is never
   * drawn: the ask carries hashes only. Fails when the landed body check is dropped (plant: `grantLandedAskable` always true).
   */
  @Test fun aLandedAccountsAskCarriesItsHashAndNothingElse() {
    val landed = "$planque/v1/accounts/t_01/grants/g_1/connect-landed"
    val plain = """{"digest":"$hex","landed_sha256":"$hex3"}"""
    val profiled = """{"digest":"$hex","kiff_profile":{"profile_sha256":"$hex2"},"landed_sha256":"$hex3"}"""
    assertEquals(AskAct.PlanqueGrant("t_01", "g_1", landed = true), Asks.act(asked(landed, plain), kiff, tafs, gateway, planque))
    assertEquals(AskAct.PlanqueGrant("t_01", "g_1", landed = true), Asks.act(asked(landed, profiled), kiff, tafs, gateway, planque))
    val never = mapOf(
      "no hash" to asked(landed, """{"digest":"$hex"}"""),
      "a fresh list's hash in its place" to asked(landed, """{"digest":"$hex","with_sha256":"$hex3"}"""),
      "the account's name in it" to asked(landed, """{"account_name":"Demo Shop","digest":"$hex","landed_sha256":"$hex3"}"""),
      "the account's login in it" to asked(landed, """{"digest":"$hex","landed_sha256":"$hex3","vendor_account":"acct_1"}"""),
      "an upper-case hash" to asked(landed, """{"digest":"$hex","landed_sha256":"${hex3.uppercase()}"}"""),
      "keys out of JCS order" to asked(landed, """{"landed_sha256":"$hex3","digest":"$hex"}"""),
      "a hash named twice" to asked(landed, """{"digest":"$hex","landed_sha256":"$hex3","landed_sha256":"$hex3"}"""),
      "a new sign-in's route carrying it" to asked("$planque/v1/accounts/t_01/grants/g_1/connect-fresh", plain),
      "on KIFF's host" to asked("https://api.kiff.dev/v1/accounts/t_01/grants/g_1/connect-landed", plain),
    )
    for ((why, ask) in never) assertNull(why, Asks.act(ask, kiff, tafs, gateway, planque))
  }

  @Test fun aConnectionsApproveIsPlanquesRouteWithItsJcsHashesOnly() {
    val plain = """{"digest":"$hex"}"""
    // A profile is named by its own hash alone: KIFF's words for it are the phone's to read, in its own language, and sign.
    val profiled = """{"digest":"$hex","kiff_profile":{"profile_sha256":"$hex2"}}"""
    assertEquals(AskAct.PlanqueGrant("t_01", "g_1"), Asks.act(asked(approve, plain), kiff, tafs, gateway, planque))
    assertEquals(AskAct.PlanqueGrant("t_01", "g_1"), Asks.act(asked(approve, profiled), kiff, tafs, gateway, planque))
    assertTrue(Asks.act(asked(approve, plain), kiff, tafs, gateway, planque)!!.onPlanque)
    assertFalse(AskAct.CoachTools.onPlanque)
    val never = mapOf(
      "keys out of JCS order" to asked(approve, """{"kiff_profile":{"profile_sha256":"$hex2"},"digest":"$hex"}"""),
      "a space" to asked(approve, """{"digest": "$hex"}"""),
      "a line after it" to asked(approve, "$plain\n"),
      "another field" to asked(approve, """{"chrome_sites_sig":"x","digest":"$hex"}"""),
      "upper-case hex" to asked(approve, """{"digest":"${hex.uppercase()}"}"""),
      "a short digest" to asked(approve, """{"digest":"${hex.drop(1)}"}"""),
      "a digest that's a number" to asked(approve, """{"digest":1}"""),
      "a profile's words hash, which a computer can't know" to asked(approve, """{"digest":"$hex","kiff_profile":{"profile_sha256":"$hex2","words_sha256":"$hex3"}}"""),
      "a profile's words language" to asked(approve, """{"digest":"$hex","kiff_profile":{"profile_sha256":"$hex2","words_lang":"fr"}}"""),
      "a profile with a word in it" to asked(approve, """{"digest":"$hex","kiff_profile":{"profile_sha256":"$hex2","words":"x"}}"""),
      "a profile with no hash" to asked(approve, """{"digest":"$hex","kiff_profile":{}}"""),
      "an upper-case profile hash" to asked(approve, """{"digest":"$hex","kiff_profile":{"profile_sha256":"${hex2.uppercase()}"}}"""),
      "a key named twice" to asked(approve, """{"digest":"$hex","digest":"$hex"}"""),
      "not an object" to asked(approve, "[]"),
      "no body" to asked(approve, ""),
      "planque's connect-fresh" to asked("$planque/v1/accounts/t_01/grants/g_1/connect-fresh", plain),
      "planque's confirm" to asked("$planque/v1/accounts/t_01/grants/g_1/confirm", plain),
      "planque's grant delete" to asked("$planque/v1/accounts/t_01/grants/g_1", plain),
      "the approve on KIFF's host" to asked("$kiff/v1/accounts/t_01/grants/g_1/approve", plain),
      "the approve on tafs cloud's host" to asked("$tafs/v1/accounts/t_01/grants/g_1/approve", plain),
    )
    for ((why, ask) in never) assertNull(why, Asks.act(ask, kiff, tafs, gateway, planque))
    // A caller that names no planque draws none of its routes.
    assertNull(Asks.act(asked(approve, plain), kiff, tafs, gateway))
  }

  /**
   * Coach's tools step, asked by a computer (the gateway's batch, KIFF's `BatchAskable`): drawn only on the gateway's host, only
   * as the control server's tools. A draft's submit is never asked, on any host. Fails when the batch's check is dropped (plant:
   * `batchAskable` always true).
   */
  @Test fun coachsToolsStepIsDrawnOnlyAsTheControlServersToolsOnTheGateway() {
    assertEquals(AskAct.CoachTools, Asks.act(asked("$gateway/v1/connections/batch", controlBatch), kiff, tafs, gateway))
    val never = mapOf(
      "a connection not the control server's" to asked("$gateway/v1/connections/batch", """{"connections":[{"name":"kiff_control","control":true},{"name":"stripe"}]}"""),
      "control false" to asked("$gateway/v1/connections/batch", """{"connections":[{"name":"x","control":false}]}"""),
      "control as a string" to asked("$gateway/v1/connections/batch", """{"connections":[{"name":"x","control":"true"}]}"""),
      "no connections" to asked("$gateway/v1/connections/batch", """{"connections":[]}"""),
      "a key named twice" to asked("$gateway/v1/connections/batch", """{"connections":[{"name":"kiff_control","control":true,"control":true}]}"""),
      "a key named twice, escaped" to asked("$gateway/v1/connections/batch", """{"connections":[{"name":"a","control":true}],"conn\u0065ctions":[]}"""),
      "anything after the value" to asked("$gateway/v1/connections/batch", "$controlBatch {}"),
      "the batch on KIFF's host" to asked("$kiff/v1/connections/batch", controlBatch),
      "the batch on tafs cloud's host" to asked("$tafs/v1/connections/batch", controlBatch),
      "a draft's submit, on KIFF's host" to asked("$kiff/v1/me/agent-drafts", """{"agent_id":"setup-acme","cards":[]}"""),
      "a draft's submit, on the gateway's host" to asked("$gateway/v1/me/agent-drafts", "{}"),
      "one connection" to asked("$gateway/v1/connections", """{"name":"kiff_control","control":true}"""),
    )
    for ((why, ask) in never) assertNull(why, Asks.act(ask, kiff, tafs, gateway))
    // A caller that names no gateway draws neither of its acts.
    assertNull(Asks.act(asked("$gateway/v1/connections/batch", controlBatch), kiff, tafs))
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
