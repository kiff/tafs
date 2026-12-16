package bot.tafs.app

import kotlinx.coroutines.launch
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Handling
import bot.tafs.app.model.HandlingPage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The running list's full page: tafs cloud's groups in its order, each title as
 * served, each row with what it opens, and the next page's cursor. Read leniently, as the chat's line is: a row or a group this
 * build can't read is left out and the rest still draw; a page that isn't one is none.
 */
class HandlingPageTest {
  private fun page(json: String) = HandlingPage.read(KiffClient.json.parseToJsonElement(json))

  private val one = """{"groups":[
    {"group":"need_you","title":"Needs you","items":[
      {"item":"c_1042","kind":"case","state":"waiting_on_you","line":"Needs you","since":"2026-12-15T08:05:00Z","door":"Email",
       "open":{"screen":"case","taf":"taf_1","case":"c_1042"}}]},
    {"group":"today","title":"Today","items":[
      {"item":"r_7","kind":"run","state":"working","line":"Working on it","since":"2026-12-15T07:00:00Z",
       "open":{"screen":"activity","taf":"taf_1","run":"r_7"}}]},
    {"group":"earlier","title":"Earlier","items":[
      {"item":"c_1012","kind":"case","state":"waiting_on_them","line":"Waiting for them","since":"2026-12-02T10:00:00Z","door":"Email",
       "open":{"screen":"case","taf":"taf_1","case":"c_1012"}}]}],
    "next":"cur_2"}"""

  @Test fun theGroupsComeInTafsCloudsOrderWithTheirTitlesAsServed() {
    val p = page(one)!!
    assertEquals(listOf("need_you", "today", "earlier"), p.groups.map { it.group })
    assertEquals(listOf("Needs you", "Today", "Earlier"), p.groups.map { it.title })
    assertEquals("cur_2", p.next)
  }

  @Test fun eachRowOpensWhatTafsCloudNames() {
    val p = page(one)!!
    assertEquals(HandlingPage.Open.Case("taf_1", "c_1042"), p.groups[0].items.single().open)
    assertEquals(HandlingPage.Open.Activity("taf_1", "r_7"), p.groups[1].items.single().open)
    // A run waiting on the person opens Needs you, at its held call when tafs cloud names one.
    val needs = HandlingPage.read(KiffClient.json.parseToJsonElement("""{"groups":[{"group":"need_you","title":"Needs you","items":[
      {"item":"r_8","kind":"run","state":"waiting_on_you","line":"Waiting for your approval","open":{"screen":"needs_you","taf":"taf_1","run":"r_8","hold":"h_8"}},
      {"item":"r_9","kind":"run","state":"waiting_on_you","line":"Waiting for your answer","open":{"screen":"needs_you","taf":"taf_1","run":"r_9"}}]}]}"""))!!
    assertEquals(HandlingPage.Open.NeedsYou("taf_1", "r_8", "h_8"), needs.groups[0].items[0].open)
    assertEquals(HandlingPage.Open.NeedsYou("taf_1", "r_9", null), needs.groups[0].items[1].open)
    assertEquals(Handling.Kind.run, p.groups[1].items.single().row.kind)
    assertEquals("Email", p.groups[0].items.single().row.door)
  }

  @Test fun aRowOrGroupThisBuildCantReadIsLeftOutAndTheRestDraw() {
    val p = page("""{"groups":[
      {"group":"today","title":"Today","items":[
        {"kind":"case","line":"Needs you"},
        {"item":"c_1","kind":"case","line":"Needs you","open":{"screen":"elsewhere","taf":"t"}},
        {"item":"c_2","kind":"case","line":"Needs you","open":{"screen":"case","taf":"taf_1"}},
        {"item":"c_3","kind":"case","line":"Needs you","open":{"screen":"case","taf":"taf_1","case":"c_3"}}]},
      {"group":"today","items":[{"item":"c_4","kind":"case","line":"x"}]},
      {"title":"No id"},
      "a string",
      {"group":"this_week","title":"This week","items":"none"}],
      "next":7}""")!!
    // The row with no id goes; rows with no open target this build knows still draw, opening nothing.
    assertEquals(listOf("c_1", "c_2", "c_3"), p.groups[0].items.map { it.row.item })
    assertEquals(listOf(null, null, HandlingPage.Open.Case("taf_1", "c_3")), p.groups[0].items.map { it.open })
    // A group with no title, no id, or that isn't one, goes; one whose items aren't a list is empty, and an empty group isn't drawn.
    assertEquals(listOf("today"), p.groups.map { it.group })
    assertNull("a cursor that isn't words is none", p.next)
  }

  @Test fun aPageThatIsntOneIsNone() {
    assertNull(page("[]"))
    assertNull(page("""{"groups":"x"}"""))
    assertTrue(page("""{"groups":[]}""")!!.groups.isEmpty())
  }

  @Test fun pagesJoinUnderTheirGroupsAndAnItemThatMovedShowsOnceWhereItsNewest() {
    val first = page(one)!!
    val second = page("""{"groups":[
      {"group":"earlier","title":"Earlier","items":[
        {"item":"c_1001","kind":"case","state":"working","line":"Working on it","since":"2026-11-30T09:00:00Z","open":{"screen":"case","taf":"taf_1","case":"c_1001"}},
        {"item":"c_1042","kind":"case","state":"working","line":"Working on it","since":"2026-12-15T09:30:00Z","open":{"screen":"case","taf":"taf_1","case":"c_1042"}}]}]}""")!!
    val joined = HandlingPage.join(listOf(first, second))
    // c_1042 moved (09:30 is newer than 08:05): it's drawn once, under the page that has it newest, and Needs you, left empty, goes.
    assertEquals(listOf("today", "earlier"), joined.groups.map { it.group })
    assertEquals(listOf("c_1012", "c_1001", "c_1042"), joined.groups[1].items.map { it.row.item })
    assertNull("the last page's cursor", joined.next)
  }

  @Test fun theChatsLineCountIsReadLeniently() {
    fun count(json: String) = HandlingPage.Count.read(KiffClient.json.parseToJsonElement(json))
    assertEquals(HandlingPage.Count(11, 2, "Handling 11 · 2 need you"), count("""{"open":11,"need_you":2,"line":"Handling 11 · 2 need you"}"""))
    assertEquals(HandlingPage.Count(3, 0, null), count("""{"open":3,"need_you":0}"""))
    assertNull("nothing open: no line", count("""{"open":0,"need_you":0}"""))
    assertNull(count(""""eleven""""))
    assertEquals(HandlingPage.Count(4, 0, null), count("""{"open":4,"need_you":-2}"""))
  }
}

/**
 * The model's part of the running list: the chat's line as the thread serves it (`handling_count`), and the full page
 * read from tafs cloud a page at a time, joined, and dropped with everything else on an account change.
 */
class HandlingPageModelTest {
  private val transport = FakeTransport()
  private val secrets = bot.tafs.app.kiff.InMemorySecretStore()
  private val t0 = java.time.Instant.parse("2026-12-15T18:00:00Z")
  private val pageRoute = "GET /v1/tafs/taf_1/handling"

  private fun reads(thread: String) {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["cards.manage","holds.answer"]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/tafs/taf_1/conversation", 200, thread)
  }

  private suspend fun kotlinx.coroutines.test.TestScope.model(): bot.tafs.app.app.AppModel {
    secrets.save("at_1", bot.tafs.app.app.AppModel.TOKEN)
    secrets.save("t_01", bot.tafs.app.app.AppModel.TENANT)
    secrets.save("1", bot.tafs.app.app.AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { t0 }, start = false, scope = backgroundScope).also { it.restore() }
  }

  @Test fun theChatsLineIsTheThreadsCountAndNoneWhenNothingIsOpen() = kotlinx.coroutines.test.runTest {
    reads("""{"messages":[],"handling_count":{"open":11,"need_you":2,"line":"Handling 11 · 2 need you"}}""")
    transport.answer("GET /v1/tafs/taf_1/conversation", 200, """{"messages":[]}""")
    val m = model()
    m.loadChat("refunds-1")
    assertEquals("Handling 11 · 2 need you", m.handlingCounts.value["refunds-1"]?.line)
    m.loadChat("refunds-1")
    assertNull(m.handlingCounts.value["refunds-1"])
  }

  @Test fun thePageIsReadAPageAtATimeAndJoined() = kotlinx.coroutines.test.runTest {
    reads("""{"messages":[]}""")
    transport.answer(pageRoute, 200, """{"groups":[{"group":"need_you","title":"Needs you","items":[{"item":"c1","kind":"case","state":"waiting_on_you","line":"Needs you","since":"2026-12-15T08:00:00Z","open":{"screen":"case","taf":"taf_1","case":"c1"}}]}],"next":"cur 2"}""")
    transport.answer(pageRoute, 200, """{"groups":[{"group":"earlier","title":"Earlier","items":[{"item":"r1","kind":"run","state":"working","line":"Working on it","since":"2026-12-01T08:00:00Z","open":{"screen":"activity","taf":"taf_1","run":"r1"}}]}]}""")
    val m = model()
    m.refresh()
    m.openHandlingPage("refunds-1")
    assertEquals(listOf("need_you"), m.handlingPages.value["refunds-1"]?.page?.groups?.map { it.group })
    assertTrue("the first read has no cursor", transport.requestsTo(pageRoute).single().url.contains("limit=20") && !transport.requestsTo(pageRoute).single().url.contains("cursor="))
    m.moreHandling("refunds-1")
    assertTrue("the next read names the cursor, escaped", transport.requestsTo(pageRoute)[1].url.contains("cursor=cur%202"))
    assertEquals(listOf("need_you", "earlier"), m.handlingPages.value["refunds-1"]?.page?.groups?.map { it.group })
    // The last page has no cursor: nothing more is read.
    m.moreHandling("refunds-1")
    assertEquals(2, transport.requestsTo(pageRoute).size)
    // Opened again, it starts from the head.
    m.openHandlingPage("refunds-1")
    assertEquals(3, transport.requestsTo(pageRoute).size)
  }

  // A next page that answers after the page was closed and opened again belongs to the old opening: it's dropped, never joined
  // into the new one.
  // The count is read leniently, as the iPhone's and the Mac's: only whole numbers, never more needing the person than are open;
  // anything else is no line.
  @Test fun aCountThatIsntWholeOrDoesntAddUpIsNoLine() {
    fun count(json: String) = HandlingPage.Count.read(KiffClient.json.parseToJsonElement(json))
    assertEquals(HandlingPage.Count(11, 2, "Handling 11 · 2 need you"), count("""{"open":11,"need_you":2,"line":"Handling 11 · 2 need you"}"""))
    assertNull(count("""{"open":true,"need_you":0}"""))
    assertNull(count("""{"open":2.5,"need_you":0}"""))
    assertNull(count("""{"open":"3","need_you":0}"""))
    assertNull(count("""{"open":1,"need_you":2}"""))
    assertNull(count("""{"open":-1,"need_you":0}"""))
    assertEquals(HandlingPage.Count(3, 0, null), count("""{"open":3,"need_you":true}"""))
  }

  @Test fun aNextPageThatAnswersIntoAReopenedPageIsDropped() = kotlinx.coroutines.test.runTest {
    reads("""{"messages":[]}""")
    transport.answer(pageRoute, 200, """{"groups":[{"group":"need_you","title":"Needs you","items":[{"item":"c1","kind":"case","state":"waiting_on_you","line":"Needs you","since":"2026-12-15T08:00:00Z","open":{"screen":"case","taf":"taf_1","case":"c1"}}]}],"next":"cur 2"}""")
    transport.answer(pageRoute, 200, """{"groups":[{"group":"need_you","title":"Needs you","items":[{"item":"c5","kind":"case","state":"waiting_on_you","line":"Needs you","since":"2026-12-15T09:00:00Z","open":{"screen":"case","taf":"taf_1","case":"c5"}}]}]}""")
    transport.answer(pageRoute, 200, """{"groups":[{"group":"earlier","title":"Earlier","items":[{"item":"r1","kind":"run","state":"working","line":"Working on it","since":"2026-12-01T08:00:00Z","open":{"screen":"activity","taf":"taf_1","run":"r1"}}]}]}""")
    val m = model()
    m.refresh()
    m.openHandlingPage("refunds-1")
    val late = transport.holdNext(pageRoute)
    val more = launch(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) { m.moreHandling("refunds-1") }
    // The next page's read is under way and held before the page closes and opens again.
    val until = System.currentTimeMillis() + 10_000
    while (transport.holding.get() == 0 && System.currentTimeMillis() < until) { testScheduler.runCurrent(); Thread.sleep(5) }
    assertEquals(1, transport.holding.get())
    m.closeHandlingPage("refunds-1")
    m.openHandlingPage("refunds-1")
    late.complete(Unit)
    more.join()
    assertEquals(listOf("c5"), m.handlingPages.value["refunds-1"]?.page?.groups?.flatMap { g -> g.items.map { it.row.item } })
  }

  @Test fun aPageThatWontLoadSaysSoAndKeepsWhatWasRead() = kotlinx.coroutines.test.runTest {
    reads("""{"messages":[]}""")
    transport.answer(pageRoute, 503, """{"error":"try again"}""")
    val m = model()
    m.refresh()
    m.openHandlingPage("refunds-1")
    assertTrue(m.handlingPages.value["refunds-1"]?.error != null)
    assertTrue(m.handlingPages.value["refunds-1"]?.page?.groups.orEmpty().isEmpty())
  }
}
