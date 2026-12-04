package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.CreditsFileResult
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.csvName
import bot.tafs.app.push.Alert
import bot.tafs.app.push.AlertPayload
import java.net.URI
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Billing in the product (tafs#2793), the phone's side: a credits warning's one button, in tafs cloud's words, opens Plan & usage
 * at its packs or its spend limit and buys or raises nothing; and Plan & usage's export, drawn only as tafs cloud offers it, asks
 * for the period's file and hands it to the share sheet. A fake tafs cloud stands in.
 */
class CreditsActionExportTest {
  private val t0 = Instant.parse("2026-11-07T09:00:00Z")

  private fun warning(extra: Map<String, String> = emptyMap()) = mapOf(
    "kind" to "alert", "open" to "usage", "level" to "quiet", "title" to "Credits",
    "body" to "Your tafs have used 80% of what this period has. Open Plan & usage to see more.",
  ) + extra

  @Test fun aSoloWarningsButtonOpensThePacksInTafsCloudsWords() {
    val shown = AlertPayload.parse(warning(mapOf("action_open" to "packs", "action_label" to "Add a pack")), t0) as Alert.Show
    assertEquals(Alert.Action(AlertPayload.usage("packs"), "Add a pack"), shown.action)
    assertEquals("packs", AlertPayload.usageAt(shown.action!!.open))
    assertEquals("the alert's own tap still opens Plan & usage at its top", AlertPayload.USAGE, shown.open)
  }

  @Test fun aCompanyWarningsButtonOpensTheLimit() {
    val shown = AlertPayload.parse(warning(mapOf("action_open" to "limit", "action_label" to "Raise the limit")), t0) as Alert.Show
    assertEquals(Alert.Action("usage:limit", "Raise the limit"), shown.action)
    assertTrue(AlertPayload.opensUsage(shown.action!!.open))
  }

  /** No words, a place the app doesn't know, or an alert that doesn't open Plan & usage: no button, the tap as today. */
  @Test fun noButtonWithoutTafsCloudsWordsOrAPlaceTheAppKnows() {
    assertNull("no label", (AlertPayload.parse(warning(mapOf("action_open" to "packs")), t0) as Alert.Show).action)
    assertNull("blank label", (AlertPayload.parse(warning(mapOf("action_open" to "packs", "action_label" to " ")), t0) as Alert.Show).action)
    assertNull("no place", (AlertPayload.parse(warning(mapOf("action_label" to "Add a pack")), t0) as Alert.Show).action)
    for (at in listOf("buy", "packs/../x", "__proto__", "")) {
      assertNull(at, (AlertPayload.parse(warning(mapOf("action_open" to at, "action_label" to "Add a pack")), t0) as Alert.Show).action)
    }
    val held = warning(mapOf("open" to "needs-you", "action_open" to "packs", "action_label" to "Add a pack"))
    assertNull("not a usage alert", (AlertPayload.parse(held, t0) as Alert.Show).action)
    assertNull(AlertPayload.usageAt("usage"))
    assertNull(AlertPayload.usageAt("usage:buy"))
    assertNull(AlertPayload.usageAt("taf:packs"))
  }

  @Test fun theButtonsWordsCarryNoDirectionCharacters() {
    val shown = AlertPayload.parse(warning(mapOf("action_open" to "packs", "action_label" to "Add\u202E a pack")), t0) as Alert.Show
    assertEquals("Add a pack", shown.action!!.label)
  }

  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()

  private val credits =
    """{"period":{"start":"2026-11-01T00:00:00Z","end":"2026-12-01T00:00:00Z","current":true},"credits":1240,"runs":61,
       "words":"This period: 1,240 credits used","tafs":[],"coach":null,
       "not_counted":{"runs":0,"words":"Not counted: no runs","lines":[]}"""

  private suspend fun model(export: String?): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/usage", 200, """{"plan":"solo","period":{"start":"2026-11-01T00:00:00Z","end":"2026-12-01T00:00:00Z"},"tasks":{"counted":1,"included":20,"packs":0,"left":19}}""")
    transport.answer("GET /v1/me/usage/tasks", 200, """{"items":[]}""")
    transport.answer("GET /v1/usage/ai", 200, """{"used_pct":10,"asks_at_pct":100,"paused":false}""")
    transport.answer("GET /v1/usage/credits", 200, credits + (export?.let { ""","export":$it""" } ?: "") + "}")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { t0 }, start = false).also {
      it.restore()
      it.refresh()
      it.refreshUsage()
    }
  }

  private val offered = """{"label":"Export","periods":[{"period":"current","label":"This period"},{"period":"previous","label":"Last period"}]}"""

  @Test fun theExportIsReadAsTafsCloudOffersIt() = runTest {
    val export = model(offered).state.value.credits?.export
    assertNotNull(export)
    assertEquals("Export", export!!.label)
    assertEquals(listOf("current" to "This period", "previous" to "Last period"), export.periods.map { it.period to it.label })
  }

  /** Absent for anyone tafs cloud wouldn't answer; a period it doesn't export, or no words, is no row; a shape it can't read, no export. */
  @Test fun onlyWhatCanBeDrawnAndAskedForIsKept() = runTest {
    assertNull("absent", model(null).state.value.credits?.export)
    val odd = """{"label":"Export","periods":[{"period":"all","label":"Everything"},{"period":"current","label":" "},{"period":"previous","label":"Last period"},{"period":"previous","label":"Again"}]}"""
    assertEquals(listOf("previous" to "Last period"), model(odd).state.value.credits?.export?.periods?.map { it.period to it.label })
    assertNull("no label", model("""{"periods":[{"period":"current","label":"This period"}]}""").state.value.credits?.export)
    val m = model("\"export\"")
    assertNull("a shape it can't read is no export", m.state.value.credits?.export)
    assertEquals("the credits still read", "This period: 1,240 credits used", m.state.value.credits?.words)
  }

  @Test fun theFileComesWithTheNameTafsCloudGivesIt() = runTest {
    val m = model(offered)
    val csv = "date,taf,taf_id,credits,runs\r\n2026-11-02,Refunds,taf-0123,6,1\r\n"
    transport.answer("GET /v1/usage/credits.csv", 200, csv, mapOf("content-type" to "text/csv; charset=utf-8", "content-disposition" to "attachment; filename=\"tafs-credits-2026-11-01.csv\""))
    val got = m.exportCredits("current") as CreditsFileResult.File
    assertEquals("tafs-credits-2026-11-01.csv", got.name)
    assertEquals(csv, String(got.bytes))
    assertEquals("period=current", URI.create(transport.requestsTo("GET /v1/usage/credits.csv").last().url).rawQuery)
  }

  @Test fun theLastPeriodIsAskedForByName() = runTest {
    val m = model(offered)
    transport.answer("GET /v1/usage/credits.csv", 200, "date,taf,taf_id,credits,runs\r\n", mapOf("content-type" to "text/csv"))
    assertTrue(m.exportCredits("previous") is CreditsFileResult.File)
    assertEquals("period=previous", URI.create(transport.requestsTo("GET /v1/usage/credits.csv").last().url).rawQuery)
  }

  /** A period tafs cloud doesn't export is never asked for. */
  @Test fun anyOtherPeriodAsksNothing() = runTest {
    val m = model(offered)
    assertTrue(m.exportCredits("all") is CreditsFileResult.Refused)
    assertTrue(transport.requestsTo("GET /v1/usage/credits.csv").isEmpty())
  }

  @Test fun aRefusalIsSaidInTafsCloudsWords() = runTest {
    val m = model(offered)
    transport.answer("GET /v1/usage/credits.csv", 503, """{"error":"KIFF couldn't be read","words":"Your credits couldn't be read just now. Try again in a minute."}""")
    assertEquals(CreditsFileResult.Refused("Your credits couldn't be read just now. Try again in a minute."), m.exportCredits("current"))
  }

  /** Anything but a CSV (an HTML error page from a proxy, say) is never shared. */
  @Test fun aBodyThatIsntACsvIsNeverShared() = runTest {
    val m = model(offered)
    transport.answer("GET /v1/usage/credits.csv", 200, "<html>gateway</html>", mapOf("content-type" to "text/html"))
    assertTrue(m.exportCredits("current") is CreditsFileResult.Refused)
  }

  /** The file's name is tafs cloud's only when it reads as one; never a path. */
  @Test fun theFilesNameIsNeverAPath() {
    assertEquals("tafs-credits-2026-11-01.csv", csvName("attachment; filename=\"tafs-credits-2026-11-01.csv\""))
    assertEquals("tafs-credits-2026-11-01.csv", csvName("attachment; filename=tafs-credits-2026-11-01.csv"))
    for (bad in listOf(null, "", "attachment", "attachment; filename=\"../../shared_prefs/tafs_secrets.xml\"", "attachment; filename=\"tafs-credits-2026-11-01.csv/../x\"", "attachment; filename=\"x-tafs-credits-2026-11-01.csv\"")) {
      assertEquals(bad.toString(), "tafs-credits.csv", csvName(bad))
    }
  }
}
