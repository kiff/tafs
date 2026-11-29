@file:OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)

package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.TafSetup
import bot.tafs.app.signing.ApprovalSigning
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A connection no version of the taf uses (docs/api.md, "A connection no version uses"): tafs cloud says so on the setup row, with
 * its Disconnect and the confirmation's words, and checks again at the tap before planque disconnects it. The app works out
 * nothing: not whether it's used, not what waits on it. A fake KIFF and tafs cloud stand in.
 */
class UnusedConnectionTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val t0 = Instant.parse("2026-11-28T17:00:00Z")
  private val signer: ApprovalSigning = softwareSigner(auth) { t0 }
  private val check = "POST /v1/tafs/taf_1/connections/g_old/disconnect-check"

  private val unused = """{"words":"No version of Unpaid Qonto invoices uses this connection.","remove":"Disconnect",
    "confirm":{"title":"Disconnect Qonto from Unpaid Qonto invoices?","body":"Its sign-in ends here. Nothing else changes."}}"""

  private fun row(id: String, extra: String = "") =
    """{"id":"$id","name":"Qonto","status":"connected","status_words":"Connected"$extra}"""

  @Test fun aRowCarriesUnusedOnlyWithEveryWordTafsCloudSendsForIt() {
    val setup = KiffClient.json.decodeFromString<TafSetup>("""{"connections":[
      ${row("g_old", ""","unused":$unused""")},
      ${row("g_new")},
      ${row("g_half", ""","unused":{"words":"No version uses it.","remove":"Disconnect"}""")},
      ${row("g_odd", ""","unused":"yes"""")}]}""")
    val byId = setup.connections.associateBy { it.id }
    assertEquals("Disconnect", byId.getValue("g_old").unused?.remove)
    assertEquals("Disconnect Qonto from Unpaid Qonto invoices?", byId.getValue("g_old").unused?.confirm?.title)
    // None sent, one missing its confirmation, or another shape: no unused, and the row reads as before.
    assertNull(byId.getValue("g_new").unused)
    assertNull(byId.getValue("g_half").unused)
    assertNull(byId.getValue("g_odd").unused)
    assertEquals(4, setup.connections.size)
  }

  private suspend fun model(): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme"}""")
    // The phone knows the taf as its KIFF agent ("qonto-1"); tafs cloud as its own id ("taf_1"), the one the check is asked with.
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"taf_1","name":"Unpaid Qonto invoices","kiff_agent":"qonto-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { t0 }, start = false).also {
      it.restore()
      it.refresh()
    }
  }

  @Test fun inUseAtTheTapDisconnectsNothingAndSaysWhyInTafsCloudsWords() = runTest {
    val m = model()
    transport.answer(check, 409, """{"code":"in_use","words":"Version 2 of Unpaid Qonto invoices uses this connection now.","error":"in use"}""")
    assertFalse(m.disconnectUnused("qonto-1", "g_old"))
    assertEquals(1, transport.requestsTo(check).size)
    // Nothing was ended at planque: no disconnect left the phone.
    assertTrue(transport.requests.none { it.method == "DELETE" || it.url.contains("/end") })
    assertEquals("Version 2 of Unpaid Qonto invoices uses this connection now.", m.state.value.coachNotes["g_old"])
  }

  @Test fun stillUnusedAtTheTapHandsOverToTheUsualDisconnect() = runTest {
    val m = model()
    transport.answer(check, 200, """{"unused":true,"grant":"g_old"}""")
    // The check came first and said it's still unused: no refusal noted, and the usual Disconnect takes over (its own path, behind
    // the fingerprint and planque's signed end, is tested where it lives; with no grant loaded here, it ends nothing).
    assertFalse(m.disconnectUnused("qonto-1", "g_old"))
    assertEquals(1, transport.requestsTo(check).size)
    assertNull(m.state.value.coachNotes["g_old"])
  }

  // 154 sent the phone's id for the taf (its KIFF agent), which tafs cloud answers 404 "no such taf": the check could never pass.
  // It's asked with tafs cloud's own id, as the setup read is; and the phone's id is never sent.
  @Test fun theCheckIsAskedWithTafsCloudsIdForTheTafNeverThePhones() = runTest {
    val m = model()
    transport.answer(check, 200, """{"unused":true,"grant":"g_old"}""")
    m.disconnectUnused("qonto-1", "g_old")
    assertEquals(1, transport.requestsTo(check).size)
    assertTrue(transport.requestsTo("POST /v1/tafs/qonto-1/connections/g_old/disconnect-check").isEmpty())
  }

  @Test fun aTafTafsCloudDoesntListAsksNothing() = runTest {
    val m = model()
    assertFalse(m.disconnectUnused("unknown-agent", "g_old"))
    assertTrue(transport.requests.none { it.url.contains("disconnect-check") })
  }
}
