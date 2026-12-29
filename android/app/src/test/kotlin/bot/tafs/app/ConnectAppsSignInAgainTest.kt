package bot.tafs.app

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.ConnectApps
import bot.tafs.app.kiff.Grant
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.views.ConnectAppsSheet
import bot.tafs.app.views.ConnectAppsWords
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Connect apps with two tafs signed out of one app (Stripe, 28 Dec): the row is the one thing to tap, and it opens
 * the app's connections, the signed-out ones first, each with its own Sign in again; nothing starts from the row itself. And a
 * Sign in again that names the app alone opens those connections as soon as Connect apps lists the app.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class ConnectAppsSignInAgainTest {
  @get:Rule val compose = createComposeRule()

  private val stripe = "connector:composio:stripe"

  private fun grant(id: String, agent: String, status: String) = KiffClient.json.decodeFromString<Grant>(
    """{"id":"$id","status":"$status","entry":"$stripe","request":{"server":"https://backend.composio.dev/api/v3.1","agent":"$agent","tools":[]}}""",
  )

  private fun taf(id: String, name: String) = bot.tafs.app.model.Taf(
    id = id, name = name, job = "", tools = emptyList(), colorIndex = 1,
    card = bot.tafs.app.model.Card(rules = emptyList(), issuedBy = "You"), now = "", cloudId = "cloud_$id",
  )

  private fun state(): AppState {
    val tafs = listOf(taf("monday-list", "Monday Stripe payments list"), taf("unpaid", "Monday unpaid invoices"), taf("refunds", "Refunds"))
    // tafs cloud's row names one of the two signed-out connections, as kiff/tafs#4214 has it.
    val app = ConnectApps.App(stripe, "Stripe", "Stripe", state = "needs_reconnect", grant = "g_list")
    return AppState(
      mode = Mode.kiff, ready = true, connectApps = ConnectApps(listOf(app)), tafs = tafs,
      access = tafs.associate { it.id to bot.tafs.app.kiff.Access(use = true, manage = true) },
      grants = listOf(grant("g_refunds", "refunds", "connected"), grant("g_list", "monday-list", "needs_reconnect"), grant("g_unpaid", "unpaid", "needs_reconnect")),
    )
  }

  @Test fun theRowIsTheOneThingToTapAndItOpensEachSignedOutConnection() {
    var started = 0
    val signedInAgain = mutableListOf<String>()
    compose.setContent {
      TafsTheme {
        ConnectAppsSheet(state(), load = {}, onConnect = { _, _, _ -> started++ }, onAskCoach = {}, onClose = {}, onSignInAgain = { signedInAgain += it.id })
      }
    }
    // The row's "Sign in again" says what it needs and is no button of its own: only the row takes a tap.
    val label = compose.onAllNodesWithText(ConnectAppsWords.SIGN_IN_AGAIN, useUnmergedTree = true).fetchSemanticsNodes().single()
    assertTrue("no tap of its own", label.config.getOrNull(SemanticsActions.OnClick) == null)
    compose.onNodeWithText("Stripe").performClick()
    compose.onNodeWithText(ConnectAppsWords.yourConnections("Stripe")).assertIsDisplayed()
    // Each taf under its own name, the two signed out above the one that works, and each connection with its own Sign in again
    // (a working one may be signed in again too, as ever).
    fun top(name: String) = compose.onNodeWithText(name, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot.top
    assertTrue("signed out first", maxOf(top("Monday Stripe payments list"), top("Monday unpaid invoices")) < top("Refunds"))
    val buttons = compose.onAllNodesWithText(bot.tafs.app.model.ConnectionWords.SIGN_IN_AGAIN, useUnmergedTree = true).fetchSemanticsNodes()
      .filter { it.config.getOrNull(SemanticsActions.OnClick) != null }.sortedBy { it.boundsInRoot.top }
    assertEquals("one for each connection", 3, buttons.size)
    buttons.first().config[SemanticsActions.OnClick].action?.invoke()
    compose.waitForIdle()
    assertEquals("the one tapped, and that one alone", 1, signedInAgain.size)
    assertTrue(signedInAgain.single() in setOf("g_list", "g_unpaid"))
    assertEquals("nothing started from the row", 0, started)
  }

  @Test fun aSignInAgainNamingTheAppAloneOpensItsConnections() {
    var opened = 0
    compose.setContent {
      TafsTheme {
        ConnectAppsSheet(state(), load = {}, onConnect = { _, _, _ -> }, onAskCoach = {}, onClose = {}, onSignInAgain = {},
          connectionsToOpen = stripe, onConnectionsOpened = { opened++ })
      }
    }
    compose.onNodeWithText(ConnectAppsWords.yourConnections("Stripe")).assertIsDisplayed()
    assertEquals("opened once, and told so", 1, opened)
  }

  /** A connection planque describes (its title, health and actions), signed out or working, for [stripe]. */
  private fun described(id: String, agent: String, status: String, words: String) = KiffClient.json.decodeFromString<Grant>(
    """{"id":"$id","status":"$status","entry":"$stripe","title":"Stripe · acct_1","health":{"state":"${if (status == "connected") "ok" else "signed_out"}","ok":${status == "connected"},"words":"$words"},""" +
      """"actions":[{"id":"sign_in_again","words":"Sign in again","how":"approve"},{"id":"remove","words":"Remove access","how":"delete"}],""" +
      """"request":{"server":"https://backend.composio.dev/api/v3.1","agent":"$agent","tools":[]}}""",
  )

  @Test fun aDescribedConnectionSignedOutHasItsOwnSignInAgainOnTheSheet() {
    val tafs = listOf(taf("refunds", "Refunds on my word"), taf("unpaid", "Monday unpaid invoices"))
    val out = described("g_out", "refunds", "needs_reconnect", "Stripe was signed out on 29 Dec")
    val working = described("g_ok", "unpaid", "connected", "Working · last used 27 Dec")
    assertTrue("both are planque's rows", out.rowFromPlanque && working.rowFromPlanque)
    val app = ConnectApps.App(stripe, "Stripe", "Stripe", state = "needs_reconnect", grant = "g_out")
    val state = AppState(
      mode = Mode.kiff, ready = true, connectApps = ConnectApps(listOf(app)), tafs = tafs,
      access = tafs.associate { it.id to bot.tafs.app.kiff.Access(use = true, manage = true) }, grants = listOf(out, working),
    )
    val signedInAgain = mutableListOf<String>()
    compose.setContent {
      TafsTheme {
        ConnectAppsSheet(state, load = {}, onConnect = { _, _, _ -> }, onAskCoach = {}, onClose = {}, onSignInAgain = { signedInAgain += it.id })
      }
    }
    compose.onNodeWithText("Stripe").performClick()
    compose.onNodeWithText("Stripe was signed out on 29 Dec", useUnmergedTree = true).assertIsDisplayed()
    // One button, on the signed-out row alone, and it signs in again that very connection: never the one that works.
    val fixes = compose.onAllNodesWithTag(bot.tafs.app.views.DESCRIBED_FIX, useUnmergedTree = true).fetchSemanticsNodes()
    assertEquals("on the signed-out row alone", 1, fixes.size)
    fixes.single().config[SemanticsActions.OnClick].action?.invoke()
    compose.waitForIdle()
    assertEquals(listOf("g_out"), signedInAgain)
  }
}
