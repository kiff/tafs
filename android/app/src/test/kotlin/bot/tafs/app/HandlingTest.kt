package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.Handling
import bot.tafs.app.model.Words
import java.io.File
import java.time.Instant
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The taf's running list beside its chat (docs/chat.md, "What I'm handling"): read leniently from the conversation read, as the
 * Mac's `Handling`, kept by taf, and drawn only while tafs cloud serves it.
 */
class HandlingTest {
  private val t0 = Instant.parse("2026-12-15T09:00:00Z")
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()

  private fun read(json: String): Handling? {
    val o = KiffClient.json.parseToJsonElement(json).jsonObject
    return Handling.read(o["handling"], o["more"])
  }

  @Test fun theListIsReadLenientlyAndADoorOnlyOnACaseNeverAWritersWords() {
    val list = read(
      """{"more":3,"handling":[
        {"item":"c1","kind":"case","state":"waiting_on_you","line":"Needs you","since":"2026-12-14T21:00:00Z","door":"email","from":"a writer"},
        {"item":"r1","kind":"run","state":"waiting_on_you","line":"Needs you","door":"never on a run"},
        {"item":"r2","kind":"run","state":"working","line":"Working on it"},
        {"item":"c2","kind":"case","state":"something_new","line":"Odd"},
        {"item":"c3","kind":"case","state":"working","line":"Working on it","door":"\u200f\u200e"},
        {"kind":"case","state":"working","line":"No id"},
        {"item":"x","kind":"note","state":"working","line":"Unknown kind"},
        {"item":"c4","kind":"case","state":"working"},
        {"item":"c5","kind":"case","state":"working","line":"\u200f"},
        {"item":"c6","kind":"case","state":"working","line":"\u200fWorking on it","door":"\u2066email\u2069"},
        7
      ]}""",
    )!!
    // A line of only direction marks leaves its row out; marks around a line or a door are dropped.
    assertEquals(listOf("c1", "r1", "r2", "c2", "c3", "c6"), list.rows.map { it.item })
    assertEquals("Working on it", list.rows[5].line)
    assertEquals("email", list.rows[5].door)
    assertEquals(3, list.more)
    assertEquals("email", list.rows[0].door)
    assertEquals("2026-12-14T21:00:00Z", list.rows[0].since)
    assertNull("a run has no door, even when one is served", list.rows[1].door)
    assertEquals(Handling.State.other, list.rows[3].state)
    assertNull("a door of only direction marks is none", list.rows[4].door)
    // What names a row: the case's door in the account's words, a run's plain word, nothing for a case with no door.
    assertEquals(Words.Chat.Handling.caseFrom("email"), Handling.name(list.rows[0]))
    assertEquals(Words.Chat.Handling.run, Handling.name(list.rows[1]))
    assertNull(Handling.name(list.rows[4]))
    // Absent: no list at all; a list that isn't a list is none, never a failed chat; a bad count is none.
    assertNull(read("""{"messages":[]}"""))
    assertNull(read("""{"handling":"no"}"""))
    assertEquals(0, read("""{"handling":[],"more":"3"}""")!!.more)
    assertTrue(read("""{"handling":[]}""")!!.isEmpty)
  }

  private fun reads(thread: String) {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","capabilities":["cards.manage","holds.answer"]}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/tafs/taf_1/conversation", 200, thread)
  }

  private suspend fun TestScope.model(): AppModel {
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { t0 }, start = false, scope = backgroundScope).also { it.restore() }
  }

  /** A thread read keeps the taf's list as served; a read that serves none (the switch off) leaves none drawn. */
  @Test fun eachThreadReadKeepsTheListAsServedAndNoneWhenItStopsBeingServed() = runTest {
    reads("""{"messages":[],"handling":[{"item":"c1","kind":"case","state":"waiting_on_you","line":"Needs you","door":"email"}],"more":0}""")
    transport.answer("GET /v1/tafs/taf_1/conversation", 200, """{"messages":[]}""")
    val m = model()
    m.loadChat("refunds-1")
    assertEquals(listOf("c1"), m.handling.value["refunds-1"]?.rows?.map { it.item })
    m.loadChat("refunds-1")
    assertNull("served none: nothing kept, so nothing is drawn", m.handling.value["refunds-1"])
  }

  /** A run that said nothing: its `ended` is read apart, and a thread read keeps it as served, and none once none is served. */
  @Test fun aRunThatSaidNothingEndsWithTafsCloudsWordsKeptAsServed() = runTest {
    val read = { json: String -> bot.tafs.app.kiff.TafsCloud.RunEnded.read(KiffClient.json.parseToJsonElement(json)) }
    assertEquals(bot.tafs.app.kiff.TafsCloud.RunEnded("run2", "Ended at 11:23 · 1 action's outcome isn't known"),
      read("""{"run":"run2","words":"Ended at 11:23 · 1 action's outcome isn't known"}"""))
    assertNull("no run", read("""{"words":"Ended"}"""))
    assertNull("words of only marks", read("""{"run":"r","words":"\u200f\u200e"}"""))
    assertNull("not an object", read(""""Ended""""))
    reads("""{"messages":[],"ended":{"run":"run2","words":"Ended at 11:23"}}""")
    transport.answer("GET /v1/tafs/taf_1/conversation", 200, """{"messages":[]}""")
    val m = model()
    m.loadChat("refunds-1")
    assertEquals("run2", m.runEnded.value["refunds-1"]?.run)
    m.loadChat("refunds-1")
    assertNull("served none: nothing kept", m.runEnded.value["refunds-1"])
  }

  /** The chat draws the ended line only while no failed run, no live end, and nothing at work says otherwise. */
  @Test fun theEndedLineIsDrawnOnlyWhenNothingElseSaysHowTheRunEnded() {
    val view = File("src/main/kotlin/bot/tafs/app/views/TafChatView.kt").readText()
    assertTrue(view.contains("val runEnded = LocalRunEnded.current[tafId]"))
    assertTrue(view.contains("if (!thinking && state.chatFailed[tafId] == null && state.chatEnded[tafId] == null) runEnded?.let"))
    val main = File("src/main/kotlin/bot/tafs/app/MainActivity.kt").readText()
    assertTrue(main.contains("LocalRunEnded provides model.runEnded.collectAsState().value"))
  }

  /** The chat draws the block above its thread, and only from what's kept: never Coach's chat. */
  @Test fun theChatDrawsTheBlockAboveItsThreadFromTheKeptListOnly() {
    val view = File("src/main/kotlin/bot/tafs/app/views/TafChatView.kt").readText()
    val block = view.indexOf("HandlingBlock(tafId")
    assertTrue("drawn in the chat", block > 0)
    assertTrue("above the thread", block < view.indexOf("testTag(\"chat-thread\")"))
    assertTrue("never in Coach's chat", view.contains("if (tafId != COACH_CHAT) HandlingBlock(tafId"))
    val main = File("src/main/kotlin/bot/tafs/app/MainActivity.kt").readText()
    assertTrue("the kept lines and pages reach the view", main.contains("counts = model.handlingCounts.collectAsState().value") && main.contains("pages = model.handlingPages.collectAsState().value"))
    // The read runs on the app's root scope: the page closes and the chat gives way to Activity before it answers.
    assertTrue("a row's read outlives the page", main.contains("openCase = { t, c -> rootScope.launch { model.openCase(t, c) } }") && main.contains("openRun = { t, r -> rootScope.launch { model.openRequest(t, r) } }"))
    assertTrue("a row opens on the taf's Activity", main.contains("openCase = { t, c -> openOnActivity = t; handling.openCase(t, c) }") && main.contains("openRun = { t, r -> openOnActivity = t; handling.openRun(t, r) }"))
  }
}
