package bot.tafs.app

import bot.tafs.app.kiff.ConnectApps
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.views.connectRoutes
import bot.tafs.app.views.connectWays
import bot.tafs.app.views.wayTitle
import bot.tafs.app.views.forRoute
import bot.tafs.app.views.routeLine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Connect's ways (the Connect screen): tafs cloud's routes in its order, the chosen one first, a sign-in before a key;
 * each says how it connects and who keeps it in tafs cloud's words, or nothing of who keeps it; each starts on its own route.
 */
class ConnectRoutesTest {
  private fun app(json: String) = KiffClient.json.decodeFromString<ConnectApps.App>(json)

  private val github = app(
    """{"entry":"connector:composio:github","vendor":"github","title":"GitHub","name":"GitHub","how":"oauth","routes":[
      {"entry":"connector:composio:github","kind":"managed","how":"oauth","state":"available","name":"GitHub","holder":"Composio","holder_words":"Composio holds it"},
      {"entry":"github@1","kind":"own","how":"oauth","state":"available","name":"GitHub's server","holder":"tafs","holder_words":"tafs keeps it encrypted"},
      {"entry":"github-key@1","kind":"own","how":"key","state":"available","name":"With a key","login":true,"holder_words":"tafs keeps it encrypted"},
      {"entry":"github-x@1","kind":"own","how":"oauth","state":"needs_setup","name":"Not ready"}]}""",
  )

  @Test fun theWaysAreTafsCloudsRoutesInItsOrderWithoutOnesStillToBeSetUp() {
    assertEquals(listOf("connector:composio:github", "github@1", "github-key@1"), connectRoutes(github).map { it.entry })
    // A tafs cloud that sent no routes: the row's own entry is the one way.
    val bare = app("""{"entry":"notion@1","vendor":"notion","title":"Notion","how":"key","login":true}""")
    assertEquals(listOf("notion@1"), connectRoutes(bare).map { it.entry })
    assertEquals("key", connectRoutes(bare).single().how)
    assertTrue(connectRoutes(bare).single().login)
  }

  @Test fun eachLineSaysHowAndWhoKeepsItInTafsCloudsWordsOrHowAlone() {
    val (managed, own, key) = connectRoutes(github)
    assertEquals("Sign-in · Composio holds it", routeLine(managed))
    assertEquals("Sign-in · tafs keeps it encrypted", routeLine(own))
    assertEquals("Key · tafs keeps it encrypted", routeLine(key))
    // No holder words: how alone, nothing of who keeps it, never the app's own guess.
    assertEquals("Sign-in", routeLine(ConnectApps.Route(entry = "x@1", how = "oauth", holder = "Composio")))
    assertEquals("Key", routeLine(ConnectApps.Route(entry = "x@1", how = "key", holderWords = "  ")))
  }

  /** As the iPhone's ConnectWays: tafs cloud's first route leads, a key too when it ranks one first; the rest keep its order. */
  @Test fun tafsCloudsFirstRouteLeadsAndTheOtherWaysAreNamedInTheSharedWords() {
    val ways = connectWays(github)
    assertEquals("connector:composio:github", ways.lead?.entry)
    assertEquals(listOf("github@1", "github-key@1"), ways.others.map { it.entry })
    assertEquals(listOf("GitHub's server", "GitHub key"), ways.others.map { wayTitle(it, "GitHub") })
    assertEquals("Sign in to GitHub", wayTitle(ConnectApps.Route(entry = "connector:x:github", kind = "managed", how = "oauth"), "GitHub"))
    // A key tafs cloud ranked first (one the account already holds) leads: the app reorders nothing.
    val keyFirst = app(
      """{"entry":"github-key@1","vendor":"github","title":"GitHub","name":"GitHub","how":"key","routes":[
        {"entry":"github-key@1","kind":"own","how":"key","state":"connected"},
        {"entry":"connector:composio:github","kind":"managed","how":"oauth","state":"available"}]}""",
    )
    assertEquals("github-key@1", connectWays(keyFirst).lead?.entry)
    assertEquals(listOf("connector:composio:github"), connectWays(keyFirst).others.map { it.entry })
    // Not set up by an operator yet: no way at all.
    val jira = connectWays(app("""{"entry":"jira@1","vendor":"jira","title":"Jira","state":"needs_setup"}"""))
    assertNull(jira.lead)
    assertTrue(jira.others.isEmpty())
  }

  /**
   * The lines the shared words hold for what isn't built yet stay undrawn on Android, as on iPhone and iPad: A new taf (until
   * Coach can be opened with the app), an approval on another device, Full site access and its pay sites, a list waiting for the
   * phone, and every tool. A source check, so a later change can't draw one before what it promises exists.
   */
  @Test fun noLineRunsAheadOfWhatTheCodeBacks() {
    val source = java.io.File("src/main/kotlin/bot/tafs/app/views/ConnectAppsViews.kt").readText()
    listOf("V2.newTaf", "approveOnPhone", "V2.full", "paySites", "sitesPending", "everyTool").forEach {
      assertFalse("$it is drawn before what it says exists", source.contains(it))
    }
  }
}
