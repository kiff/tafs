package bot.tafs.app

import bot.tafs.app.kiff.DataExportStatus
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.PlanqueClient
import bot.tafs.app.kiff.TafsCloud
import bot.tafs.app.model.ExportWords
import bot.tafs.app.model.Words
import bot.tafs.app.views.freshZip
import bot.tafs.app.views.zipMissingWords
import java.io.File
import java.time.Instant
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Download my data on Android (docs/data.md): tafs cloud's status read as it says it, its absence keeping Export my chats, and
 * the tap carrying planque's export read proofs: the person's own part always, the account's only for an admin
 * (`account.export`), each a device-key signature over planque's own request message.
 */
class DataExportTest {
  private val transport = FakeTransport()
  private val route = "/v1/me/data-export"

  /**
   * Save after the download's 24 hours: tafs cloud answers and it's no longer kept, so the person is told so and can start a new
   * one. Only a read that failed is on our side; a ready one downloads.
   */
  @Test fun anExpiredDownloadSaysItsGoneNotThatItsOnOurSide() {
    for (gone in listOf(DataExportStatus("none"), DataExportStatus("expired"))) {
      assertNull(freshZip(gone))
      assertEquals(gone.status, Words.Export.downloadGone, zipMissingWords(gone))
    }
    // Preparing or failed (a ready one with no link reads as failed): the fresh read is on the row, which says it; nothing more here.
    for (onRow in listOf(DataExportStatus("preparing"), DataExportStatus("failed"), DataExportStatus("ready", url = null))) {
      assertNull(freshZip(onRow))
      assertNull(onRow.status, zipMissingWords(onRow))
    }
    assertNull(freshZip(null))
    assertEquals(Words.Error.onOurSide, zipMissingWords(null))
    val ready = DataExportStatus("ready", url = "https://example.test/z.zip")
    assertEquals(ready, freshZip(ready))
  }

  @Test fun theStatusIsReadAsTafsCloudSaysIt() {
    val ready = DataExportStatus.read("""{"status":"ready","at":"2026-12-08T17:00:00.000Z","size":1048576,"url":"https://files.example/x.zip?sig=1","expires":"2026-12-08T17:01:00Z"}""".toByteArray())!!
    assertTrue(ready.ready)
    assertEquals(1048576L, ready.size)
    assertEquals("https://files.example/x.zip?sig=1", ready.url)
    assertTrue(DataExportStatus.read("""{"status":"preparing","at":"2026-12-08T17:00:00.000Z"}""".toByteArray())!!.preparing)
    assertTrue(DataExportStatus.read("""{"status":"failed"}""".toByteArray())!!.failed)
    // A link that isn't https is no link, and a ready with no link can't be downloaded: said as failed, to start again.
    val plain = DataExportStatus.read("""{"status":"ready","url":"http://files.example/x.zip"}""".toByteArray())!!
    assertNull(plain.url)
    assertFalse(plain.ready)
    assertTrue(plain.failed)
    // A user or a password in the link reads failed too, as tafs cloud, Linux and Windows refuse it; so does a link with no host.
    for (url in listOf("https://u@files.example/z.zip", "https://u:p@files.example/z.zip", "https://:p@files.example/z.zip", "https://@files.example/z.zip", "https:///z.zip")) {
      val withUser = DataExportStatus.read("""{"status":"ready","url":"$url"}""".toByteArray())!!
      assertNull(url, withUser.url)
      assertTrue(url, withUser.failed)
    }
    // A status this app doesn't know offers the tap again; an answer without one isn't read.
    assertEquals(DataExportStatus.NONE, DataExportStatus.read("""{"status":"archived"}""".toByteArray())!!.status)
    assertNull(DataExportStatus.read("""{"at":"x"}""".toByteArray()))
    assertNull(DataExportStatus.read("not json".toByteArray()))
    assertNull("a negative size isn't a size", DataExportStatus.read("""{"status":"ready","size":-1,"url":"https://a.example/z"}""".toByteArray())!!.size)
  }

  @Test fun aTafsCloudThatOffersNoDownloadKeepsExportMyChats() = runTest {
    val cloud = TafsCloud(transport, token = "at_1")
    transport.answer("GET $route", 404, """{"error":"data_export_off"}""")
    assertNull(cloud.dataExport())
    transport.answer("POST $route", 404, """{"error":"data_export_off"}""")
    assertNull(cloud.startDataExport("t=1,v1=a,d=dev_1", null))
  }

  @Test fun theTapCarriesOnlyTheProofsGiven() = runTest {
    val cloud = TafsCloud(transport, token = "at_1")
    transport.answer("POST $route", 200, """{"status":"preparing","at":"2026-12-08T17:00:00.000Z"}""")
    assertTrue(cloud.startDataExport("t=1,v1=mine,d=dev_1", "t=1,v1=acct,d=dev_1")!!.preparing)
    cloud.startDataExport("t=1,v1=mine,d=dev_1", null)
    cloud.startDataExport(null, null)
    val bodies = transport.requestsTo("POST $route").map { KiffClient.json.parseToJsonElement(String(it.body!!)).jsonObject }
    assertEquals(mapOf("mine" to "t=1,v1=mine,d=dev_1", "account" to "t=1,v1=acct,d=dev_1"), sigs(bodies[0]))
    assertEquals(mapOf("mine" to "t=1,v1=mine,d=dev_1"), sigs(bodies[1]))
    assertEquals("no proof, no field", JsonObject(emptyMap()), bodies[2])
  }

  private fun sigs(body: JsonObject): Map<String, String> =
    body.getValue("planque_signatures").jsonObject.mapValues { it.value.jsonPrimitive.content }

  /** Each proof is planque's own request message for its export read, signed by the device key, as planque checks it. */
  @Test fun aProofIsTheDeviceSignatureOverPlanquesExportRead() = runTest {
    val planque = PlanqueClient(transport, "https://planque.example").also { it.tenant = "t_01"; it.deviceId = "dev_1" }
    val signed = mutableListOf<String>()
    val mine = planque.exportReadProof(account = false) { signed += String(it); "SIG" }
    val account = planque.exportReadProof(account = true) { signed += String(it); "SIG" }
    val at = Regex("""^t=([^,]+),v1=SIG,d=dev_1$""")
    val t1 = at.find(mine)!!.groupValues[1]
    val t2 = at.find(account)!!.groupValues[1]
    assertEquals(String(PlanqueClient.message("https://planque.example", "t_01", "GET", "/v1/accounts/t_01/export/mine", ByteArray(0), t1)), signed[0])
    assertEquals(String(PlanqueClient.message("https://planque.example", "t_01", "GET", "/v1/accounts/t_01/export", ByteArray(0), t2)), signed[1])
    assertEquals("nothing is sent to planque: tafs cloud reads it", 0, transport.requests.size)
  }

  @Test fun theZipIsNamedForTheTapsDayInThePhonesZone() {
    val paris = java.time.ZoneId.of("Europe/Paris")
    val la = java.time.ZoneId.of("America/Los_Angeles")
    assertEquals("tafs-data-2026-12-08.zip", ExportWords.zipName("2026-12-08T17:00:00.000Z", paris))
    // Past midnight in Paris, still the 8th in UTC: the person's own day names it.
    assertEquals("tafs-data-2026-12-09.zip", ExportWords.zipName("2026-12-08T23:30:00.000Z", paris))
    // Early in UTC, still the day before in California.
    assertEquals("tafs-data-2026-12-07.zip", ExportWords.zipName("2026-12-08T03:00:00Z", la))
    assertEquals("tafs-data.zip", ExportWords.zipName(null, paris))
    assertEquals("a day alone isn't a time", "tafs-data.zip", ExportWords.zipName("2026-12-08", paris))
    assertEquals("never a path", "tafs-data.zip", ExportWords.zipName("../../etc/x", paris))
  }

  /** Before each download, and after one that stopped, every earlier download goes, whole or partial; the chats' files stay. */
  @Test fun onlyOneDownloadStaysOnThePhone() {
    val dir = java.nio.file.Files.createTempDirectory("exports").toFile()
    listOf("tafs-data-2026-12-07.zip", "tafs-data-2026-12-08.zip.part", "tafs-data.zip", ExportWords.JSON_FILE, ExportWords.TEXT_FILE)
      .forEach { File(dir, it).writeText("x") }
    bot.tafs.app.views.clearDownloads(dir)
    assertEquals(setOf(ExportWords.JSON_FILE, ExportWords.TEXT_FILE), dir.list()!!.toSet())
  }

  @Suppress("unused")
  private val now = Instant.parse("2026-12-08T17:00:00Z")
}
