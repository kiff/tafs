package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import java.net.URI
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Activity's record reads tafs cloud's sections (`GET /v1/tafs/{id}/activity/sections/{cases | unknown}`) by the taf's
 * cloud id, with the section's own cursor. Where tafs cloud serves none yet (404), the read is empty, so Activity keeps
 * drawing its case list; any other failure comes back in the person's words, never as an empty record.
 */
class ActivitySectionReadTest {
  private val t0 = Instant.parse("2026-12-16T09:00:00Z")
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val cases = "GET /v1/tafs/taf_1/activity/sections/cases"

  private val page = """{"kind":"cases","title":"Cases","entries":[
    {"id":"c12","kind":"case","title":"Case 12","subject":"My order never came","line":"Needs you","source_line":"By email",
     "time":"09:10","day_title":"Today","at":"2026-12-16T08:10:00Z","open":{"screen":"case","taf":"taf_1","case":"c12"},
     "link":"Answer in Support's chat"}],"next":"cur-2"}"""

  private fun reads() {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["members.manage","cards.manage","holds.answer"]}""")
    transport.answer("GET /v1/home", 200,
      """{"tafs":[{"id":"taf_1","name":"Support","kiff_agent":"support-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"support-1":{"use":true,"oversee":true,"manage":true}}}""")
  }

  private suspend fun model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    reads()
    return testModel(transport = transport, secrets = secrets, clock = { t0 }, start = false).also { it.restore() }
  }

  @Test fun aServedSectionIsReadByTheTafsCloudIdAndKeepsItsRowsAsServed() = runTest {
    val m = model()
    transport.answer(cases, 200, page)
    val read = m.loadActivitySection("support-1", "cases", null)
    assertNull(read.error)
    assertNotNull(read.section)
    val section = read.section!!
    assertEquals("Cases", section.title)
    assertEquals("cur-2", section.next)
    val row = section.entries.single()
    assertEquals("Case 12", row.title)
    assertEquals("My order never came", row.subject)
    assertEquals("Today", row.dayTitle)
    assertEquals("09:10", row.time)
    assertEquals("case", row.open?.screen)
    assertEquals("Answer in Support's chat", row.link)
    assertEquals(1, transport.requestsTo(cases).size)
  }

  @Test fun theNextPageSendsTheSectionsOwnCursor() = runTest {
    val m = model()
    transport.answer(cases, 200, """{"kind":"cases","title":"Cases","entries":[]}""")
    m.loadActivitySection("support-1", "cases", "cur-2")
    val query = URI.create(transport.requestsTo(cases).single().url).rawQuery
    assertEquals("cursor=cur-2", query)
  }

  @Test fun aTafsCloudThatServesNoSectionsYetLeavesTheCaseListAsTheRecord() = runTest {
    val m = model()
    transport.answer(cases, 404, """{"error":"not_found"}""")
    val read = m.loadActivitySection("support-1", "cases", null)
    assertNull("404 is no section, so Activity draws its case list", read.section)
    assertNull("404 isn't an error to show", read.error)
  }

  @Test fun anyOtherFailureComesBackInThePersonsWordsNotAsAnEmptyRecord() = runTest {
    val m = model()
    transport.answer(cases, 500, """{"error":"boom"}""")
    val read = m.loadActivitySection("support-1", "cases", null)
    assertNull(read.section)
    assertTrue("a failed read says why", !read.error.isNullOrBlank())
  }

  @Test fun aTafNotOnTafsCloudReadsNothing() = runTest {
    val m = model()
    val read = m.loadActivitySection("no-such-taf", "cases", null)
    assertNull(read.section)
    assertNull(read.error)
    assertTrue(transport.requests.none { it.url.contains("/activity/sections/") })
  }
}
