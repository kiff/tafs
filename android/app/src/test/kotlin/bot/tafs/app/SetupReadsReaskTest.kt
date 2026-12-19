package bot.tafs.app

import bot.tafs.app.kiff.Grant
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.PlanqueClient
import bot.tafs.app.kiff.PlanqueError
import bot.tafs.app.kiff.SetupReadsAsk
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * planque's re-ask of Setup's reads on a connection already signed in (the owner's row 7 B): the approve the phone signs, and only
 * that. With the person's "It only reads", it's the approval key's `planque.request.v1`, never a tap inside an approval window.
 */
class SetupReadsReaskTest {
  private val ask = SetupReadsAsk(tools = listOf("list_accounts", "other_list"), digest = "sha256:" + "ab".repeat(32))
  private val grant = Grant(id = "grt_1", status = "connected", setupReadsAsk = ask)
  private val transport = FakeTransport()
  private fun planque() = PlanqueClient(transport).also {
    it.tenant = "t_01"
    it.deviceId = "dev_1"
    it.signer = { "device" }
  }

  private fun sent(): Pair<JsonObject, String> {
    val r = transport.requests.single { it.method == "POST" && it.url.endsWith("/v1/accounts/t_01/grants/grt_1/approve") }
    return KiffClient.json.parseToJsonElement(String(r.body!!)).jsonObject to r.headers["Planque-Device-Signature"]!!
  }

  @Test fun planquesGrantCarriesItsReask() {
    val read = KiffClient.json.decodeFromString<Grant>(
      """{"id":"grt_1","status":"connected","setup_reads_ask":{"tools":["list_accounts","other_list"],"digest":"${ask.digest}"}}""",
    )
    assertEquals(ask, read.setupReadsAsk)
    assertNull(KiffClient.json.decodeFromString<Grant>("""{"id":"grt_2","status":"connected"}""").setupReadsAsk)
  }

  @Test fun theApproveIsTheDigestAndThePicksAndNothingElse() {
    val plain = KiffClient.json.parseToJsonElement(String(planque().reaskBody(ask, null, null))).jsonObject
    assertEquals(setOf("digest"), plain.keys)
    assertEquals(ask.digest, plain["digest"]!!.jsonPrimitive.content)
    val picked = KiffClient.json.parseToJsonElement(
      String(planque().reaskBody(ask, mapOf("other_list" to "read"), mapOf("setup-reads-grt_1" to "sha256:said"))),
    ).jsonObject
    assertEquals(setOf("digest", "kinds", "kinds_said"), picked.keys)
    assertEquals("read", picked["kinds"]!!.jsonObject["other_list"]!!.jsonPrimitive.content)
    assertEquals("sha256:said", picked["kinds_said"]!!.jsonObject["setup-reads-grt_1"]!!.jsonPrimitive.content)
    // Kinds go with the lines read for them: planque and KIFF refuse one without the other, and the phone sends neither alone.
    try {
      planque().reaskBody(ask, mapOf("other_list" to "read"), null)
      fail("kinds without kinds_said")
    } catch (_: IllegalArgumentException) {
    }
  }

  @Test fun aPickIsSignedByTheApprovalKeyNeverInAWindow() = runBlocking {
    transport.answer("POST /v1/accounts/t_01/grants/grt_1/approve", 200, """{"grant":{"id":"grt_1","status":"connected"}}""")
    val p = planque().also { it.window = "win_abcdefghijklmnopqrstuvwxyz" }
    p.approveReask(grant, mapOf("other_list" to "read"), mapOf("setup-reads-grt_1" to "sha256:said")) { built -> built(); "approvalkey" }
    val (body, header) = sent()
    assertTrue(header, header.contains(",v1=approvalkey,"))
    assertFalse(header, header.contains("v2=") || header.contains("w="))
    assertEquals(ask.digest, body["digest"]!!.jsonPrimitive.content)
  }

  @Test fun aFingerprintThatDidntHappenSendsNothing() = runBlocking {
    try {
      planque().approveReask(grant, mapOf("other_list" to "read"), mapOf("setup-reads-grt_1" to "sha256:said")) { throw IllegalStateException("closed") }
      fail("sent with no signature")
    } catch (_: IllegalStateException) {
    }
    assertTrue(transport.requests.isEmpty())
  }

  @Test fun noReaskIsNoApprove() = runBlocking {
    try {
      planque().approveReask(grant.copy(setupReadsAsk = null), null, null) { "approvalkey" }
      fail("an approve with no re-ask")
    } catch (e: PlanqueError) {
      assertEquals(PlanqueError.DigestMismatch, e)
    }
    assertTrue(transport.requests.isEmpty())
  }

  @Test fun thePreviewAsksForTheReasksToolsAndThePicks() = runBlocking {
    val kiff = KiffClient(transport, token = "tok").also { it.tenant = "t_01" }
    val card = """{"id":"setup-reads-grt_1","grants":[{"action":"other_list","tool_class":"irreversible","kind_floor":"read","kind_unknown":true,"kind_choices":["read","irreversible","delete"]}],"kinds_said":"sha256:said","lines":["May list your records"]}"""
    transport.answer("GET /v1/me/setup-reads/preview", 200, card)
    val read = kiff.setupReadsPreview("grt_1", ask, mapOf("other_list" to "read"))
    val url = transport.requests.single().url
    assertTrue(url, url.contains("grant=grt_1&tool=list_accounts&tool=other_list&kind=other_list%3Aread"))
    // Keyed by the re-ask's digest: a new re-ask is a new key, so a pick never carries over to it.
    assertEquals(KiffClient.REASK + "grt_1@" + ask.digest, bot.tafs.app.model.ToolKinds.pickKey(read))
    assertEquals("sha256:said", read.cards!!.single().kindsSaid)
  }
}
