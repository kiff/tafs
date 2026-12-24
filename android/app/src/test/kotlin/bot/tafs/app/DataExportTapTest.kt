package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.PlanqueClient
import bot.tafs.app.kiff.TafsCloud
import java.time.Instant
import kotlinx.coroutines.launch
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
  /** The app's cache, as the phone has it: `opened/` (openedFiles) beside `exports/`. */
  private val cache = java.nio.file.Files.createTempDirectory("cache").toFile()

  private suspend fun model(capabilities: String, keyed: Boolean = true): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":[$capabilities]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    if (keyed) secrets.save("1", AppModel.KEYED)
    return AppModel(
      null, signer, KiffClient(transport), TafsCloud(transport), secrets, clock = { t0 }, sampleReplyDelayMs = 0,
      planque = PlanqueClient(transport), openedFiles = java.io.File(cache, "opened").apply { mkdirs() },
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

  /** A start whose answer is lost on the way back may have reached tafs cloud: its state, read once, says it's preparing. */
  @Test fun aStartWhoseAnswerIsLostIsPreparingOnceItsStateSaysSo() = runTest {
    val m = model(""""members.manage"""")
    transport.drop("POST $route")
    transport.answer("GET $route", 200, """{"status":"preparing","at":"2026-12-08T17:00:00.000Z"}""")
    assertNull("nothing failed: tafs cloud is preparing it", m.startDataExport())
    assertTrue(m.dataExport.value!!.preparing)
  }

  /** The same, where nothing is preparing: said as offline, and never as started. */
  @Test fun aStartWhoseAnswerIsLostAndNothingPreparesIsSaid() = runTest {
    val m = model(""""members.manage"""")
    transport.drop("POST $route")
    transport.answer("GET $route", 200, """{"status":"none"}""")
    assertEquals(bot.tafs.app.model.ErrorWords.of(java.io.IOException()), m.startDataExport())
  }

  /** A start that never left reads nothing again: it can't have reached tafs cloud. */
  @Test fun aStartThatNeverLeftIsSaidWithNoSecondRead() = runTest {
    val m = model(""""members.manage"""")
    val reads = transport.requestsTo("GET $route").size
    transport.fail("POST $route", java.net.ConnectException("refused"))
    assertEquals(bot.tafs.app.model.ErrorWords.of(java.io.IOException()), m.startDataExport())
    assertEquals(reads, transport.requestsTo("GET $route").size)
  }

  /** A session that holds no device key signs nothing: the tap goes with no proof, and README.txt says planque's part wasn't read. */
  @Test fun aSessionWithNoDeviceKeySendsNoProof() = runTest {
    val m = model(""""account.export"""", keyed = false)
    assertEquals(false, m.state.value.sessionHasKey)
    transport.answer("POST $route", 200, """{"status":"preparing","at":"2026-12-08T17:00:00.000Z"}""")
    assertNull(m.startDataExport())
    assertEquals(emptyMap<String, String>(), proofs())
  }

  /** A tap whose answer comes back after the account changed: the answer is dropped, never shown to the next account. */
  @Test fun aTapsAnswerAfterAnAccountChangeIsDropped() = runTest {
    val m = model(""""account.export"""")
    transport.answer("POST $route", 200, """{"status":"preparing","at":"2026-12-08T17:00:00.000Z"}""")
    transport.hold("POST $route")
    val tap = launch { m.startDataExport() }
    testScheduler.runCurrent()
    m.signOut(tellKiff = false)
    transport.release("POST $route")
    tap.join()
    assertNull(m.dataExport.value)
  }

  /** The same for a read: a status read under the last account is never shown under the next. */
  @Test fun aReadsAnswerAfterAnAccountChangeIsDropped() = runTest {
    val m = model(""""account.export"""")
    transport.answer("GET $route", 200, """{"status":"ready","at":"2026-12-08T17:00:00.000Z","size":10,"url":"https://files.example/z.zip"}""")
    transport.hold("GET $route")
    val read = launch { m.readDataExport() }
    testScheduler.runCurrent()
    m.signOut(tellKiff = false)
    transport.release("GET $route")
    read.join()
    assertNull(m.dataExport.value)
  }

  /**
   * The session refused while the download is preparing (signed out elsewhere, or expired): tafs cloud answers 401, and the row
   * says "You're signed out" and stops reading, keeping what it showed (as Linux and Windows). The next read that goes through
   * clears it; any other refusal says nothing new.
   */
  @Test fun aRefusedSessionWhilePreparingIsSaidAndTheNextReadClearsIt() = runTest {
    val m = model(""""account.export"""")
    transport.answer("GET $route", 200, """{"status":"preparing"}""")
    m.readDataExport()
    assertTrue(m.dataExport.value!!.preparing)
    transport.answer("GET $route", 401, """{"error":"KIFF did not accept this sign-in"}""")
    m.readDataExport()
    assertEquals(bot.tafs.app.model.ErrorWords.SIGNED_OUT, m.dataExportWhy.value)
    assertTrue("what was shown stays", m.dataExport.value!!.preparing)
    transport.answer("GET $route", 503, """{"error":"busy"}""")
    m.readDataExport()
    assertEquals("a 503 says nothing new", bot.tafs.app.model.ErrorWords.SIGNED_OUT, m.dataExportWhy.value)
    transport.answer("GET $route", 200, """{"status":"preparing"}""")
    m.readDataExport()
    assertNull(m.dataExportWhy.value)
    transport.answer("GET $route", 503, """{"error":"busy"}""")
    m.readDataExport()
    assertNull("a refusal that isn't the session's says nothing", m.dataExportWhy.value)
    // Not allowed (a 403): said with its own line, as on the other apps, and the row stops reading too.
    transport.answer("GET $route", 403, """{"error":"forbidden"}""")
    m.readDataExport()
    assertEquals(bot.tafs.app.model.ErrorWords.NOT_ALLOWED, m.dataExportWhy.value)
  }

  @Test fun theRowStopsReadingWhileTheSessionIsRefused() {
    val row = java.io.File("src/main/kotlin/bot/tafs/app/views/ExportViews.kt").readText()
    assertTrue(row.contains("while (current.preparing && refusedNow == null) {"))
    assertTrue(row.contains("val shown = error ?: refused ?: "))
    val main = java.io.File("src/main/kotlin/bot/tafs/app/MainActivity.kt").readText()
    assertTrue(main.contains("bot.tafs.app.views.LocalDataExportWhy provides model.dataExportWhy.collectAsState().value"))
  }

  /**
   * The account changes while the proofs are being made (the device's id is read for them): the check before the POST stops
   * them, so one account's proofs never go out under the next account's session. Nothing is sent at all.
   */
  @Test fun proofsMadeAsTheAccountChangesNeverGoOut() = runTest {
    val m = model(""""account.export"""")
    transport.answer("POST $route", 200, """{"status":"preparing","at":"2026-12-08T17:00:00.000Z"}""")
    transport.hold("GET /v1/me/devices")
    var said: String? = null
    val tap = launch { said = m.startDataExport() }
    testScheduler.runCurrent()
    // Another account's session, not a sign-out: a sign-out alone already stops the POST, so it wouldn't test the check.
    m.useSession("at_2", "t_02")
    transport.release("GET /v1/me/devices")
    tap.join()
    assertEquals(0, transport.requestsTo("POST $route").size)
    assertTrue("the tap says the account changed", said != null)
    assertNull(m.dataExport.value)
  }

  /** A new session on this phone finds no earlier download in the cache, as after a sign-out. */
  @Test fun aNewSessionLeavesNoDownloadInTheCache() = runTest {
    val m = model(""""account.export"""")
    val exports = java.io.File(cache, "exports").apply { mkdirs() }
    java.io.File(exports, "tafs-data-2026-12-08.zip").writeText("zip")
    m.useSession("at_2", "t_02")
    assertTrue(exports.listFiles().isNullOrEmpty())
  }

  @Test fun anotherAccountNeverSeesTheLastOnesDownload() = runTest {
    val m = model(""""account.export"""")
    transport.answer("GET $route", 200, """{"status":"ready","at":"2026-12-08T17:00:00.000Z","size":10,"url":"https://files.example/z.zip"}""")
    assertTrue(m.readDataExport()!!.ready)
    m.signOut(tellKiff = false)
    assertNull(m.dataExport.value)
  }

  private fun kiffSignature(): String? {
    val body = KiffClient.json.parseToJsonElement(String(transport.requestsTo("POST $route").single().body!!)).jsonObject
    return body["kiff_signature"]?.jsonPrimitive?.content
  }

  /** KIFF's whole-account export, from an app's session, takes this device's own signature over exactly GET /v1/me/export. */
  @Test fun anAdminsTapCarriesThisDevicesSignatureOverKiffsExport() = runTest {
    val m = model(""""account.export","members.manage"""")
    transport.answer("POST $route", 200, """{"status":"preparing","at":"2026-12-08T17:00:00.000Z"}""")
    assertNull(m.startDataExport())
    val header = kiffSignature()!!
    val parts = Regex("""^t=([^,]+),v1=([^,]+)$""").matchEntire(header)!!.groupValues
    val message = KiffClient.requestMessage("t_01", "GET", "/v1/me/export", ByteArray(0), parts[1])
    val key = java.security.KeyFactory.getInstance("EC").generatePublic(java.security.spec.X509EncodedKeySpec(signer.publicKeyDER))
    val verified = java.security.Signature.getInstance("SHA256withECDSA").run {
      initVerify(key); update(message); verify(java.util.Base64.getDecoder().decode(parts[2]))
    }
    assertTrue("signed with this device's key over GET /v1/me/export, empty body", verified)
    assertEquals("exporting approves nothing: no fingerprint", 0, auth.fingerprints.size)
    assertTrue("nothing goes to KIFF's export from the phone", transport.requests.none { it.url.endsWith("/v1/me/export") })
  }

  @Test fun aMembersTapCarriesNoKiffSignature() = runTest {
    val m = model(""""members.manage"""")
    transport.answer("POST $route", 200, """{"status":"preparing","at":"2026-12-08T17:00:00.000Z"}""")
    assertNull(m.startDataExport())
    assertNull(kiffSignature())
  }

  @Test fun anAdminWithNoDeviceKeySendsNoKiffSignature() = runTest {
    val m = model(""""account.export"""", keyed = false)
    transport.answer("POST $route", 200, """{"status":"preparing","at":"2026-12-08T17:00:00.000Z"}""")
    assertNull(m.startDataExport())
    assertNull(kiffSignature())
  }
}
