package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.PlanqueClient
import bot.tafs.app.kiff.TafsCloud
import java.time.Instant
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The tap on Download my data, from the model: the person's own planque proof always goes, the account's only for an admin
 * (KIFF's `account.export`); nothing is sent to planque from the phone, no fingerprint is asked, and another account never sees
 * the last one's download.
 */
class DataExportTapTest {
  private val t0 = Instant.parse("2026-12-08T17:00:00Z")
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val route = "/v1/me/data-export"

  private suspend fun model(capabilities: String): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":[$capabilities]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return AppModel(
      null, signer, KiffClient(transport), TafsCloud(transport), secrets, clock = { t0 }, sampleReplyDelayMs = 0,
      planque = PlanqueClient(transport), openedFiles = java.nio.file.Files.createTempDirectory("opened").toFile(),
    ).also {
      it.restore()
      it.refresh()
    }
  }

  private fun proofs(): Map<String, String> {
    val body = KiffClient.json.parseToJsonElement(String(transport.requestsTo("POST $route").single().body!!)).jsonObject
    return body["planque_signatures"]?.jsonObject?.mapValues { it.value.jsonPrimitive.content } ?: emptyMap()
  }

  @Test fun anAdminsTapCarriesTheirOwnProofAndTheAccounts() = runTest {
    val m = model(""""account.export","members.manage"""")
    transport.answer("POST $route", 200, """{"status":"preparing","at":"2026-12-08T17:00:00.000Z"}""")
    assertNull(m.startDataExport())
    assertEquals(setOf("mine", "account"), proofs().keys)
    proofs().values.forEach { assertTrue(it, Regex("""^t=[^,]+,v1=[^,]+,d=dev_1$""").matches(it)) }
    assertTrue(m.dataExport.value!!.preparing)
    assertEquals("no fingerprint: a read proof grants nothing", 0, auth.fingerprints.size)
    assertTrue("nothing goes to planque from the phone", transport.requests.none { it.url.contains("/export") && !it.url.endsWith(route) })
  }

  @Test fun aMembersTapCarriesOnlyTheirOwnProof() = runTest {
    val m = model(""""members.manage"""")
    transport.answer("POST $route", 200, """{"status":"preparing","at":"2026-12-08T17:00:00.000Z"}""")
    assertNull(m.startDataExport())
    assertEquals(setOf("mine"), proofs().keys)
  }

  @Test fun aTafsCloudThatOffersNoneLeavesNoStatusAndARefusalIsSaid() = runTest {
    val m = model(""""account.export"""")
    transport.answer("GET $route", 404, """{"error":"data_export_off"}""")
    assertNull(m.readDataExport())
    assertNull(m.dataExport.value)
    transport.answer("POST $route", 500, """{"error":"boom"}""")
    assertTrue("a refusal is said, never silent", m.startDataExport() != null)
  }

  @Test fun anotherAccountNeverSeesTheLastOnesDownload() = runTest {
    val m = model(""""account.export"""")
    transport.answer("GET $route", 200, """{"status":"ready","at":"2026-12-08T17:00:00.000Z","size":10,"url":"https://files.example/z.zip"}""")
    assertTrue(m.readDataExport()!!.ready)
    m.signOut(tellKiff = false)
    assertNull(m.dataExport.value)
  }
}
