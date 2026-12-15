package bot.tafs.app

import bot.tafs.app.kiff.Grant
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.PlanqueClient
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

/**
 * An app that reaches only the files the owner picks (Google Sheets with `drive.file`): planque's `picked` and `picking` on a
 * grant, the files signed with a new sign-in's confirm, and a change of a connected grant's files. As iOS's PlanqueClient
 * (`PickedFile`, `pickedForSignIn`, `askPicking`, `setPicked`), in planque's terms (docs/connect-apps.md › Picked files).
 */
class PickedFilesTest {
  private val transport = FakeTransport()

  private fun grant(extra: String): Grant =
    KiffClient.json.decodeFromString(Grant.serializer(), """{"id":"g1","status":"connected","request":{"server":"https://sheets.googleapis.com"}$extra}""")

  private fun planque(): PlanqueClient = PlanqueClient(transport).also {
    it.tenant = "t_01"
    it.signer = { "device" }
    it.deviceId = "dev_1"
  }

  @Test fun theFilesPickedAreReadAndEachShowsItsTitle() {
    val g = grant(""","picked":[{"id":"f1","title":"Budget 2027"},{"id":"f2","title":"Leads"}]""")
    assertEquals(listOf("f1", "f2"), g.picked.map { it.id })
    assertTrue(g.picksFiles)
    assertEquals("Budget 2027, Leads", Grant.shownTitles(g.picked))
  }

  @Test fun pickedIsReadLenientlyAndAFileWithNoIdIsNone() {
    assertTrue(grant(""","picked":"all"""").picked.isEmpty())
    assertTrue(grant(""","picked":{"id":"f1"}""").picked.isEmpty())
    assertEquals(listOf("f2"), grant(""","picked":[{"title":"no id"},{"id":"","title":"blank"},{"id":"f2"},7]""").picked.map { it.id })
    assertFalse(grant("").picksFiles)
  }

  @Test fun aTitleDrawsWithNoDirectionCharacterAndTheIdStandsInForNone() {
    val g = grant(""","picked":[{"id":"f1","title":"\u202EstegduB\u202C"},{"id":"f2","title":"  "},{"id":"f3"}]""")
    assertEquals(listOf("stegduB", "f2", "f3"), g.picked.map { it.shownTitle })
  }

  @Test fun aPickForASignInAndAPickForAChangeAreTold() {
    val signIn = grant(""","picking":{"files":[{"id":"f1","title":"Budget"}],"by":"2026-12-15T17:00:00Z"}""")
    assertEquals(listOf("f1"), signIn.pickedForSignIn?.map { it.id })
    assertNull(signIn.pickedForChange)
    val change = grant(""","picking":{"files":[{"id":"f2","title":"Leads"}],"by":"2026-12-15T17:00:00Z","change":true}""")
    assertNull(change.pickedForSignIn)
    assertEquals(listOf("f2"), change.pickedForChange?.map { it.id })
    // Nothing picked yet, or a pick of another shape: nothing to sign.
    assertNull(grant(""","picking":{"files":[],"by":"2026-12-15T17:00:00Z"}""").pickedForSignIn)
    assertNull(grant(""","picking":{"files":[],"change":true}""").pickedForChange)
    assertNull(grant(""","picking":"soon"""").pickedForSignIn)
  }

  @Test fun theConfirmCarriesExactlyThePickedIdsAndNoneForAnyOtherApp() = runTest {
    transport.answer("POST /v1/accounts/t_01/grants/g1/confirm", 200, """{"id":"g1","status":"connected","request":{"server":"x"}}""")
    planque().confirm("g1", "c0de", picked = listOf("f1", "f2"))
    val withFiles = KiffClient.json.parseToJsonElement(String(transport.requestsTo("POST /v1/accounts/t_01/grants/g1/confirm").last().body!!)).jsonObject
    assertEquals("c0de", withFiles.getValue("confirm").jsonPrimitive.content)
    assertEquals(listOf("f1", "f2"), withFiles.getValue("picked").jsonArray.map { it.jsonPrimitive.content })

    planque().confirm("g1", "c0de")
    val plain = KiffClient.json.parseToJsonElement(String(transport.requestsTo("POST /v1/accounts/t_01/grants/g1/confirm").last().body!!)).jsonObject
    assertEquals(setOf("confirm"), plain.keys)
    planque().confirm("g1", "c0de", picked = emptyList())
    val empty = KiffClient.json.parseToJsonElement(String(transport.requestsTo("POST /v1/accounts/t_01/grants/g1/confirm").last().body!!)).jsonObject
    assertEquals(setOf("confirm"), empty.keys)
  }

  @Test fun theApprovalKeysConfirmSignsThePickedIds() = runTest {
    transport.answer("POST /v1/accounts/t_01/grants/g1/confirm", 200, """{"id":"g1","status":"connected","request":{"server":"x"}}""")
    var signed = ""
    planque().confirmWithApprovalKey("g1", "c0de", picked = listOf("f1")) { build -> signed = String(build()); "approval" }
    val sent = transport.requestsTo("POST /v1/accounts/t_01/grants/g1/confirm").single()
    val body = KiffClient.json.parseToJsonElement(String(sent.body!!)).jsonObject
    assertEquals(listOf("f1"), body.getValue("picked").jsonArray.map { it.jsonPrimitive.content })
    // What the fingerprint signed is this body's digest: the ids can't change after the person confirmed.
    val digest = java.security.MessageDigest.getInstance("SHA-256").digest(sent.body!!).joinToString("") { "%02x".format(it) }
    assertEquals(digest, signed.split("\n")[5])
    assertTrue(sent.headers.getValue("Planque-Device-Signature").contains("v1=approval"))
  }

  @Test fun onlyPlanquesOwnPickerPageIsOpened() {
    val p = PlanqueClient(transport, "https://planque.kiff.dev")
    assertTrue(p.ownsPickLink("https://planque.kiff.dev/oauth/pick#k=one-use"))
    assertTrue(p.ownsPickLink("https://planque.kiff.dev/oauth/pick"))
    assertFalse(p.ownsPickLink("http://planque.kiff.dev/oauth/pick#k=1"))
    assertFalse(p.ownsPickLink("https://planque.kiff.dev.evil.example/oauth/pick#k=1"))
    assertFalse(p.ownsPickLink("https://planque.kiff.dev:8443/oauth/pick#k=1"))
    assertFalse(p.ownsPickLink("https://planque.kiff.dev/oauth/pick?k=1"))
    assertFalse(p.ownsPickLink("https://planque.kiff.dev/oauth/pick/../watch#k=1"))
    assertFalse(p.ownsPickLink("https://user@planque.kiff.dev/oauth/pick#k=1"))
    assertFalse(p.ownsPickLink("https://planque.kiff.dev/oauth/picker#k=1"))
    assertFalse(p.ownsPickLink("not a link"))
  }

  @Test fun askingToPickAnswersPlanquesOwnLinkAndRefusesAnyOther() = runTest {
    transport.answer("POST /v1/accounts/t_01/grants/g1/picking", 200, """{"pick_url":"https://planque.kiff.dev/oauth/pick#k=abc","pick_by":"2026-12-15T17:00:00Z"}""")
    assertEquals("https://planque.kiff.dev/oauth/pick#k=abc", planque().askPicking("g1") { "approval" })
    assertEquals("{}", String(transport.requestsTo("POST /v1/accounts/t_01/grants/g1/picking").single().body!!))

    transport.reset()
    transport.answer("POST /v1/accounts/t_01/grants/g1/picking", 200, """{"pick_url":"https://elsewhere.example/oauth/pick#k=abc"}""")
    try {
      planque().askPicking("g1") { "approval" }
      fail("a link anywhere else is never opened")
    } catch (_: bot.tafs.app.kiff.PlanqueError.Server) {}
  }

  @Test fun aChangeSignsExactlyTheFilesPicked() = runTest {
    transport.answer("POST /v1/accounts/t_01/grants/g1/picked", 200, """{"id":"g1","status":"connected","request":{"server":"x"},"picked":[{"id":"f2","title":"Leads"}]}""")
    var signed = ""
    val g = planque().setPicked("g1", listOf("f2", "f3")) { build -> signed = String(build()); "approval" }
    val sent = transport.requestsTo("POST /v1/accounts/t_01/grants/g1/picked").single()
    val body = KiffClient.json.parseToJsonElement(String(sent.body!!)).jsonObject
    assertEquals(listOf("f2", "f3"), (body.getValue("picked") as JsonArray).map { it.jsonPrimitive.content })
    assertEquals("/v1/accounts/t_01/grants/g1/picked", signed.split("\n")[4])
    assertEquals(listOf("f2"), g.picked.map { it.id })
  }
}
