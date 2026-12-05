package bot.tafs.app

import bot.tafs.app.kiff.ConnectApps
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.views.connectRoutes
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

  @Test fun eachLineSaysHowAndWhoKeepsItInTafsCloudsWordsOrNothingOfWho() {
    val (managed, own, key) = connectRoutes(github)
    assertEquals("Sign-in · Composio holds it", routeLine(managed))
    assertEquals("Sign-in · tafs keeps it encrypted", routeLine(own))
    assertEquals("Key · tafs keeps it encrypted", routeLine(key))
    // No holder words: nothing is said of who keeps it, never the app's own guess.
    assertNull(routeLine(ConnectApps.Route(entry = "x@1", how = "oauth", holder = "Composio")))
    assertNull(routeLine(ConnectApps.Route(entry = "x@1", how = "oauth", holderWords = "  ")))
  }

  @Test fun aWayStartsOnItsOwnRouteWithItsOwnLogin() {
    val key = connectRoutes(github)[2]
    val started = github.forRoute(key)
    assertEquals("github-key@1", started.entry)
    assertTrue("the key route asks for the login", started.login)
    val own = github.forRoute(connectRoutes(github)[1])
    assertEquals("github@1", own.entry)
    assertFalse(own.login)
    assertEquals("the row's name stays", "GitHub", own.name)
  }
}
