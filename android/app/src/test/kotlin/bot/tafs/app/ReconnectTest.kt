package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import bot.tafs.app.app.AppModel
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.Brief
import bot.tafs.app.kiff.Home
import bot.tafs.app.kiff.HomeReconnect
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.AppRoute
import bot.tafs.app.views.RECONNECT_SIGN_IN
import bot.tafs.app.views.ReconnectPanel
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Sign in again, from Your brief and from Needs you: tafs cloud's reconnect rows (Home's `reconnects`, asked for with
 * `can=reconnect`), drawn only whole and in tafs cloud's words, and the sign-in started by the entry tafs cloud names, on Connect
 * apps' own path. With no entry, or one Connect apps doesn't list, Connect apps opens as it is and nothing starts.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], application = android.app.Application::class)
class ReconnectTest {
  @get:Rule val compose = createComposeRule()

  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val apps = "GET /v1/connect/apps"

  private fun reconnect(id: String = "connection:taf_1:Outlook", taf: String = """{"id":"taf_1","name":"Refunds"}""", entry: String = "outlook@1", signIn: String = "Sign in again") =
    """{"kind":"reconnect","id":"$id","taf":$taf,"vendor":"Outlook","entry":"$entry","words":{"title":"Outlook needs you to sign in again.","line":"Refunds can't read Outlook until then.","sign_in":"$signIn"}}"""

  private suspend fun model(scope: CoroutineScope, reconnects: String = "[${reconnect()}]"): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[],"reconnects":$reconnects}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"refunds-1":{"use":true,"oversee":true,"manage":true}}}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { Instant.parse("2026-11-02T21:00:00Z") }, start = false, scope = scope)
      .also { it.restore(); it.refresh() }
  }

  private fun listing(entry: String = "outlook@1") =
    """{"apps":[{"entry":"$entry","vendor":"Outlook","title":"Outlook","state":"needs_reconnect","grant":"g_out"},{"entry":"notion@1","vendor":"Notion","title":"Notion","state":"available"}]}"""

  private fun sends() = transport.requests.count { it.method != "GET" }

  @Test fun homeIsAskedForReconnectsAndKeepsOnlyWholeOnesOncePerId() = runTest {
    val m = model(backgroundScope, "[${reconnect()},${reconnect()},${reconnect(id = "connection:x:Gmail", taf = "null")},${reconnect(id = "connection:taf_1:Gmail", signIn = "")}]")
    val url = transport.requestsTo("GET /v1/home").last().url
    val can = java.net.URI.create(url).query.split("&").single { it.startsWith("can=") }.removePrefix("can=").split(",")
    assertTrue(url, "reconnect" in can && "phone_line" in can)
    assertEquals("one row per id, and none without its taf or its button", listOf("connection:taf_1:Outlook"), m.reconnects.value.map { it.id })
    assertEquals("outlook@1", m.reconnects.value.single().entry)
  }

  @Test fun aPhoneLineWithoutItsTafIsNotDrawnAndTwoLinesNeverShareARow() {
    val home = KiffClient.json.decodeFromString(Home.serializer(), """{"tafs":[],"others":[],"removing":[],"phone_lines":[
      {"taf":{"id":"taf_1","name":"Refunds"},"last4":"4821","route":"taf/taf_1/setup/starts-when","words":{"title":"t","line":"l","open":"Open"}},
      {"taf":{"id":"taf_2","name":"Orders"},"last4":"4821","route":"taf/taf_2/setup/starts-when","words":{"title":"t","line":"l","open":"Open"}},
      {"last4":"4821","route":"taf/taf_3/setup/starts-when","words":{"title":"t","line":"l","open":"Open"}}]}""")
    val lines = home.phoneLines!!
    assertFalse("no taf, not drawn", lines[2].drawable)
    assertTrue(lines[0].drawable && lines[1].drawable)
    assertTrue("same last four, two rows", lines[0].key != lines[1].key)
  }

  @Test fun theBriefReadsAConnectionsEntryAndABlankOneIsNone() {
    fun ref(entry: String) = Brief.parse("""{"decisions":[{"id":"connection:id_a-1:Outlook","question":"Outlook needs you to sign in again.","meanwhile":"Refunds waits.",
      "answers":[{"words":"Sign in again","answer":"sign_in"}],"urgent":true,"ref":{"kind":"connection","id":"Outlook","taf":"id_a-1"$entry}}],"words":{"title":"Your brief"}}""").decisions.single().ref
    assertEquals("outlook@1", ref(",\"entry\":\"outlook@1\"").entry)
    assertEquals("g_rae", ref(",\"entry\":\"outlook@1\",\"grant\":\"g_rae\"").grant)
    assertNull(ref(",\"grant\":\"\"").grant)
    assertNull(ref("").grant)
    assertNull(ref(",\"entry\":\"\"").entry)
    assertNull(ref("").entry)
  }

  // planque's grants, as the phone reads them: each connection by its id, with its state.
  private fun grants(vararg g: Pair<String, String>, entry: String = "outlook@1") = """{"grants":[${g.joinToString(",") { (id, status) -> """{"id":"$id","status":"$status","entry":"$entry","vendor":"Outlook"}""" }}]}"""
  private val planqueGrants = "GET /v1/accounts/t_01/grants"

  @Test fun signInAgainStartsTheVeryConnectionTheBriefNames() = runTest {
    val m = model(backgroundScope)
    transport.answer(planqueGrants, 200, grants("g_out" to "needs_reconnect"))
    val before = sends()
    m.signInAgainOnConnectApps("outlook@1", "taf_1", "g_out")
    assertEquals("Connect apps opens at once", AppRoute.AccountApps, m.state.value.requestedRoute?.route)
    runCurrent()
    assertEquals("that very connection's sign-in again, its sheet naming its taf", "g_out", m.state.value.listApproval)
    assertTrue("as the app's sheet's own Sign in again", m.state.value.listApprovalAgain)
    assertEquals("no new connection is started", before, sends())
  }

  // Two tafs on one app, both signed out (Stripe, 28 Dec): the app's row names one of them, and the brief's button
  // named the other, so looking for it on the row found nothing and the tap did nothing. It's never looked for on the row.
  @Test fun twoSignedOutOnOneAppTheBriefsConnectionOpensWhicheverTheRowNames() = runTest {
    val m = model(backgroundScope)
    transport.answer(apps, 200, listing())
    m.loadConnectApps()
    transport.answer(planqueGrants, 200, grants("g_out" to "needs_reconnect", "g_mine" to "needs_reconnect"))
    val before = sends()
    m.signInAgainOnConnectApps("outlook@1", "taf_1", "g_mine")
    runCurrent()
    assertEquals("the connection the brief names, not the row's", "g_mine", m.state.value.listApproval)
    assertNull("nothing else is asked to open", m.connectionsToOpen.value)
    assertEquals("nothing is sent", before, sends())
  }

  // No connection named: the app's connections open, each with its own Sign in again, and nothing starts by itself.
  @Test fun noConnectionNamedOpensTheAppsConnectionsAndStartsNothing() = runTest {
    val m = model(backgroundScope)
    transport.answer(planqueGrants, 200, grants("g_out" to "needs_reconnect", "g_mine" to "needs_reconnect"))
    val before = sends()
    m.signInAgainOnConnectApps("outlook@1", "taf_1", null)
    advanceTimeBy(AppModel.SIGN_IN_AGAIN_WAIT_MS + 1)
    runCurrent()
    assertEquals(AppRoute.AccountApps, m.state.value.requestedRoute?.route)
    assertEquals("Outlook's connections open", "outlook@1", m.connectionsToOpen.value)
    assertNull("no sheet starts by itself", m.state.value.listApproval)
    assertEquals(before, sends())
  }

  @Test fun signInAgainWithNoEntryOpensConnectAppsAndStartsNothing() = runTest {
    val m = model(backgroundScope)
    transport.answer(apps, 200, listing())
    m.loadConnectApps()
    val before = sends()
    m.signInAgainOnConnectApps(null, "taf_1", "g_out")
    advanceTimeBy(AppModel.SIGN_IN_AGAIN_WAIT_MS + 1)
    runCurrent()
    assertEquals(AppRoute.AccountApps, m.state.value.requestedRoute?.route)
    assertNull("its row is there to tap: nothing opens over it", m.state.value.listApproval)
    assertNull(m.connectionsToOpen.value)
    assertEquals(before, sends())
  }

  // planque doesn't list the connection (its taf was removed, or planque answered with an error): the app's connections open,
  // where the sheet says why it can't list them, and nothing opens later on its own.
  @Test fun aConnectionPlanqueDoesntListOpensTheAppsConnections() = runTest {
    val m = model(backgroundScope)
    transport.answer(planqueGrants, 200, grants("g_other" to "needs_reconnect"))
    m.signInAgainOnConnectApps("outlook@1", "taf_1", "g_out")
    runCurrent()
    assertNull(m.state.value.listApproval)
    assertEquals("outlook@1", m.connectionsToOpen.value)
    transport.answer(planqueGrants, 500, """{"error":"down"}""")
    m.connectionsOpened()
    m.signInAgainOnConnectApps("outlook@1", "taf_1", "g_other")
    runCurrent()
    assertNull("a read that failed starts nothing", m.state.value.listApproval)
    assertEquals("and the connections open, where the read's failure is said", "outlook@1", m.connectionsToOpen.value)
  }

  // A connection named for another app than the brief's: nothing starts, and the brief's app's connections open.
  @Test fun aConnectionOfAnotherAppStartsNothingAndOpensTheBriefsApp() = runTest {
    val m = model(backgroundScope)
    transport.answer(planqueGrants, 200, grants("g_out" to "needs_reconnect", entry = "gmail@1"))
    m.signInAgainOnConnectApps("outlook@1", "taf_1", "g_out")
    runCurrent()
    assertNull("another app's connection never starts from Outlook's line", m.state.value.listApproval)
    assertEquals("outlook@1", m.connectionsToOpen.value)
  }

  // Signed in again elsewhere, with Home not read again yet: planque says that connection works, so nothing starts, never a new
  // connection, and its row says so where the app's connections open.
  @Test fun aConnectionSignedInAgainAlreadyStartsNothingAndSaysSo() = runTest {
    val m = model(backgroundScope)
    transport.answer(planqueGrants, 200, grants("g_out" to "connected"))
    m.signInAgainOnConnectApps("outlook@1", "taf_1", "g_out")
    runCurrent()
    assertNull(m.state.value.listApproval)
    assertEquals("outlook@1", m.connectionsToOpen.value)
    assertEquals("Outlook is already connected. There's nothing new to approve, so nothing was approved.", m.state.value.coachNotes["g_out"])
    assertTrue("no connection is started", transport.requests.none { it.method == "POST" && it.url.contains("/connect/apps") })
  }

  // A read kept from earlier still says it needs signing in again, but it was signed in again since: only a fresh read counts.
  @Test fun aReadKeptFromEarlierNeverStartsTheSignInOnlyAFreshReadDoes() = runTest {
    val m = model(backgroundScope)
    transport.answer(planqueGrants, 200, grants("g_out" to "needs_reconnect"))
    m.refreshConnections()
    assertEquals("the earlier read says it needs signing in again", "needs_reconnect", m.state.value.grants.single().status)
    transport.answer(planqueGrants, 200, grants("g_out" to "connected"))
    m.signInAgainOnConnectApps("outlook@1", "taf_1", "g_out")
    runCurrent()
    assertNull("the fresh read says connected: nothing starts", m.state.value.listApproval)
  }

  @Test fun closingConnectAppsEndsTheWaitSoNothingOpensLater() = runTest {
    val m = model(backgroundScope)
    transport.answer(planqueGrants, 200, grants("g_out" to "needs_reconnect"))
    m.signInAgainOnConnectApps("outlook@1", "taf_1", "g_out")
    m.endConnectAppsSignIn()
    runCurrent()
    assertNull("closed before planque answered: nothing opens over another screen", m.state.value.listApproval)
    m.signInAgainOnConnectApps("outlook@1", "taf_1", null)
    m.endConnectAppsSignIn()
    assertNull("nor the app's connections", m.connectionsToOpen.value)
  }

  // A Connect apps row to sign in again starts nothing by itself: it opens its connections, each with its own Sign in again.
  @Test fun aRowToSignInAgainOpensItsConnectionsAndStartsNothing() = runTest {
    val m = model(backgroundScope)
    val before = sends()
    m.startConnectApp(bot.tafs.app.kiff.ConnectApps.App("outlook@1", "Outlook", "Outlook", state = "needs_reconnect", grant = "g_out"))
    assertEquals("outlook@1", m.connectionsToOpen.value)
    assertNull(m.state.value.listApproval)
    assertEquals(before, sends())
  }

  @Test fun yourBriefsSignInAgainStartsTheSignInByItsConnection() = runTest {
    val m = model(backgroundScope)
    transport.answer(planqueGrants, 200, grants("g_out" to "needs_reconnect"))
    val decision = Brief.Decision(id = "connection:taf_1:Outlook", question = "Outlook needs you to sign in again.",
      answers = listOf(Brief.Answer(words = "Sign in again", answer = "sign_in")), ref = Brief.Ref("connection", "Outlook", "taf_1", "outlook@1", "g_out"))
    m.answerBrief(decision, decision.answers[0])
    assertEquals(AppRoute.AccountApps, m.state.value.requestedRoute?.route)
    assertNull("never drawn over the brief", m.state.value.briefOpen)
    runCurrent()
    assertEquals("the connection the brief names", "g_out", m.state.value.listApproval)
  }

  @Test fun needsYousRowSaysTafsCloudsWordsAndItsButtonSignsInAgain() {
    val item = KiffClient.json.decodeFromString(HomeReconnect.serializer(), reconnect())
    var tapped: HomeReconnect? = null
    compose.setContent { TafsTheme { ReconnectPanel(item) { tapped = it } } }
    compose.onNodeWithText("Outlook needs you to sign in again.").assertIsDisplayed()
    compose.onNodeWithText("Refunds can't read Outlook until then.").assertIsDisplayed()
    compose.onNodeWithTag(RECONNECT_SIGN_IN).performClick()
    assertEquals(item, tapped)
  }
}
