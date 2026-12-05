package bot.tafs.app

import bot.tafs.app.app.AppState
import bot.tafs.app.kiff.ConnectApps
import bot.tafs.app.kiff.Grant
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.kiff.mergedConnectApps
import bot.tafs.app.views.connectionsOf
import java.io.File
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Connect apps, one row per app (docs/api.md, "One row per app"): tafs cloud merges an app's routes (our own registered app and
 * the managed sign-in) into one row; the phone keeps one row per app across pages, lists a connection made through any route
 * under it, and draws the ways' `available` and `paired` as tafs cloud sends them.
 */
class ConnectAppsOneRowTest {
  private val answer: ConnectApps = KiffClient.json.decodeFromJsonElement(
    ConnectApps.serializer(),
    KiffClient.json.parseToJsonElement(File("../../contracts/connect-apps.json").readText()).jsonObject.getValue("answer"),
  )

  private fun app(entry: String, app: String? = null, state: String = "available", routes: String = "") =
    KiffClient.json.decodeFromString<ConnectApps.App>(
      """{"entry":"$entry","state":"$state"${app?.let { ",\"app\":\"$it\"" } ?: ""}${if (routes.isEmpty()) "" else ",\"routes\":[$routes]"}}""",
    )

  private fun grant(id: String, entry: String, status: String = "connected") = KiffClient.json.decodeFromString<Grant>(
    """{"id":"$id","status":"$status","entry":"$entry","request":{"server":"https://mcp.example.com","agent":"refunds-1","tools":[]}}""",
  )

  @Test fun theContractsRowsAreOneEachWithTheChosenRouteFirst() {
    assertTrue(answer.apps.isNotEmpty())
    assertEquals(answer.apps.size, answer.apps.map { it.key }.toSet().size)
    for (a in answer.apps) {
      assertEquals(a.entry, a.app, a.key)
      assertEquals(a.entry, a.route)
      assertEquals(a.entry, a.routes.first().entry)
    }
    // Gmail: the managed sign-in chosen (its connection to sign in again), our own registered app beside it.
    val gmail = answer.apps.single { it.key == "gmail" }
    assertEquals(setOf("connector:p:gmail", "gmail@1"), gmail.entries)
    assertEquals(setOf("g-gmail"), gmail.grants)
    assertEquals(listOf("managed", "own"), gmail.routes.map { it.kind })
  }

  @Test fun theContractsWaysSayWhetherTheCloudIsOfferedAndSayNothingOfAnUnreadPairing() {
    val cloud = answer.ways.single { it.way == "cloud" }
    val chrome = answer.ways.single { it.way == "chrome" }
    assertEquals(true, cloud.available)
    assertNull(cloud.notOffered)
    // The contract's read had no grants proof, so tafs cloud leaves `paired` out: the card offers no pairing on a guess.
    assertNull(chrome.paired)
    assertFalse(chrome.unpairedChrome)
  }

  @Test fun anUnpairedChromeLeadsToPairingOne() {
    val chrome = KiffClient.json.decodeFromString<ConnectApps.Way>("""{"way":"chrome","paired":false,"words":{"title":"Chrome extension"}}""")
    assertTrue(chrome.unpairedChrome)
  }

  @Test fun aCloudNotOfferedSaysTafsCloudsReasonAndNothingElseDoes() {
    fun way(json: String) = KiffClient.json.decodeFromString<ConnectApps.Way>(json)
    assertEquals("Not offered on this account yet", way("""{"way":"cloud","available":false,"words":{"title":"Cloud browser","reason":"Not offered on this account yet"}}""").notOffered)
    // Offered, unsaid, or with no reason: nothing in Connect's place.
    assertNull(way("""{"way":"cloud","available":true,"words":{"title":"Cloud browser","reason":"Not offered on this account yet"}}""").notOffered)
    assertNull(way("""{"way":"cloud","words":{"title":"Cloud browser","reason":"Not offered on this account yet"}}""").notOffered)
    assertNull(way("""{"way":"cloud","available":false,"words":{"title":"Cloud browser","reason":"  "}}""").notOffered)
    // Paired, or unsaid (a tafs cloud before it): no link to pair one.
    assertFalse(way("""{"way":"chrome","paired":true,"words":{"title":"Chrome extension"}}""").unpairedChrome)
    assertFalse(way("""{"way":"chrome","words":{"title":"Chrome extension"}}""").unpairedChrome)
  }

  @Test fun aLaterPagesRowForAnAppTakesTheEarlierOnesPlace() {
    val shown = listOf(app("notion@1", "notion"), app("gmail@1", "gmail"), app("qonto@2", "qonto"))
    val page = listOf(app("connector:p:gmail", "gmail", state = "connected"), app("connector:p:slack", "slack"), app("connector:p:slack", "slack"))
    val merged = mergedConnectApps(shown, page)
    assertEquals(listOf("notion", "gmail", "qonto", "slack"), merged.map { it.key })
    assertEquals("connector:p:gmail", merged[1].entry)
    assertTrue(merged[1].connected)
  }

  // The account's connected Sheets on page 1 by the managed sign-in; page 2 brings Sheets again by our reviewed app only, as planque
  // lists reviewed routes on every page. The connection keeps its row, and both routes stay on it.
  @Test fun aLaterPageNeverPushesOutTheRowThatHoldsTheAccountsConnection() {
    val own = app(
      "connector:p:googlesheets", "googlesheets", state = "connected",
      routes = """{"entry":"connector:p:googlesheets","kind":"managed","state":"connected","grant":"g-managed"}""",
    )
    val reviewed = app("googlesheets@1", "googlesheets", routes = """{"entry":"googlesheets@1","kind":"own"}""")
    val kept = mergedConnectApps(listOf(own), listOf(reviewed))
    assertEquals(listOf("connector:p:googlesheets"), kept.map { it.entry })
    assertTrue(kept.single().connected)
    assertEquals(listOf("connector:p:googlesheets", "googlesheets@1"), kept.single().routes.map { it.entry })
    val state = AppState(grants = listOf(grant("g-managed", "connector:p:googlesheets")))
    assertEquals("the connection is still listed under the row", listOf("g-managed"), connectionsOf(state, kept.single()).map { it.id })
    // A later row the person holds too takes the spot, still with both routes and both grants.
    val ownToo = app("googlesheets@1", "googlesheets", state = "connected", routes = """{"entry":"googlesheets@1","kind":"own","state":"connected","grant":"g-own"}""")
    val both = mergedConnectApps(listOf(own), listOf(ownToo)).single()
    assertEquals("googlesheets@1", both.entry)
    assertEquals(setOf("g-own", "g-managed"), both.grants)
    // A row from a tafs cloud that sends no routes keeps its own entry as one.
    val bare = mergedConnectApps(listOf(app("github-key@1", "github", state = "connected")), listOf(app("connector:p:github", "github"))).single()
    assertEquals("github-key@1", bare.entry)
    assertEquals(listOf("github-key@1", "connector:p:github"), bare.routes.map { it.entry })
  }

  @Test fun rowsFromATafsCloudBeforeOneRowAreKeptByEntry() {
    val merged = mergedConnectApps(listOf(app("connector:p:gmail")), listOf(app("connector:p:gmail"), app("gmail@1")))
    assertEquals(listOf("connector:p:gmail", "gmail@1"), merged.map { it.entry })
  }

  @Test fun aConnectionMadeThroughTheRouteNotChosenIsListedUnderTheRow() {
    val row = app(
      "connector:p:gmail", "gmail", state = "needs_reconnect",
      routes = """{"entry":"connector:p:gmail","kind":"managed","grant":"g-managed"},{"entry":"gmail@1","kind":"own","grant":"g-own"}""",
    )
    val state = AppState(grants = listOf(grant("g-managed", "connector:p:gmail"), grant("g-own", "gmail@1"), grant("g-old", "gmail@1", status = "disconnected"), grant("g-other", "slack@1")))
    assertEquals(listOf("g-managed", "g-own"), connectionsOf(state, row).map { it.id })
  }
}
