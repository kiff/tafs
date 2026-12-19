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

  @Test fun signInAgainWithAnEntryStartsThatAppsSignInOnConnectApps() = runTest {
    val m = model(backgroundScope)
    val before = sends()
    m.signInAgainOnConnectApps("outlook@1", "taf_1", "g_out")
    assertEquals("Connect apps opens at once", AppRoute.AccountApps, m.state.value.requestedRoute?.route)
    assertNull("nothing starts before Connect apps lists it", m.state.value.listApproval)
    // Connect apps reads its list as it opens.
    transport.answer(apps, 200, listing())
    m.loadConnectApps()
    runCurrent()
    assertEquals("that app's own sign-in, on the grant it has", "g_out", m.state.value.listApproval)
    assertEquals("no new connection is started", before, sends())
  }

  // Two tafs on one app: the row may carry the other taf's grant. Only the grant tafs cloud names for this taf opens a sheet,
  // and with none named nothing does: the person picks the row.
  @Test fun signInAgainOpensOnlyTheGrantTafsCloudNamesForTheTaf() = runTest {
    val m = model(backgroundScope)
    val before = sends()
    m.signInAgainOnConnectApps("outlook@1", "taf_1", null)
    transport.answer(apps, 200, listing())
    m.loadConnectApps()
    advanceTimeBy(AppModel.SIGN_IN_AGAIN_WAIT_MS + 1)
    runCurrent()
    assertEquals(AppRoute.AccountApps, m.state.value.requestedRoute?.route)
    assertNull("no grant named: no sheet, whatever the row carries", m.state.value.listApproval)
    m.signInAgainOnConnectApps("outlook@1", "taf_1", "g_mine")
    m.loadConnectApps()
    advanceTimeBy(AppModel.SIGN_IN_AGAIN_WAIT_MS + 1)
    runCurrent()
    assertNull("the row's grant is another taf's: never opened", m.state.value.listApproval)
    assertEquals("nothing is sent", before, sends())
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
    assertEquals(before, sends())
  }

  @Test fun anEntryConnectAppsDoesntListLeavesConnectAppsAsItIs() = runTest {
    val m = model(backgroundScope)
    transport.answer(apps, 200, listing(entry = "gmail@1"))
    m.signInAgainOnConnectApps("outlook@1", "taf_1", "g_out")
    m.loadConnectApps()
    advanceTimeBy(AppModel.SIGN_IN_AGAIN_WAIT_MS + 1)
    runCurrent()
    assertNull(m.state.value.listApproval)
    // Listed only after the wait: nothing opens by surprise.
    transport.answer(apps, 200, listing())
    m.loadConnectApps()
    runCurrent()
    assertNull("the wait is over: nothing opens later on its own", m.state.value.listApproval)
  }

  // Signed in again elsewhere, with Home not read again yet: the row is connected now, so Sign in again starts nothing, and
  // never a new connection.
  @Test fun aRowThatNoLongerNeedsSigningInAgainNeverStartsANewConnection() = runTest {
    val m = model(backgroundScope)
    m.signInAgainOnConnectApps("outlook@1", "taf_1", "g_out")
    transport.answer(apps, 200, """{"apps":[{"entry":"outlook@1","vendor":"Outlook","title":"Outlook","state":"connected","grant":"g_out"}]}""")
    m.loadConnectApps()
    advanceTimeBy(AppModel.SIGN_IN_AGAIN_WAIT_MS + 1)
    runCurrent()
    assertNull(m.state.value.listApproval)
    assertTrue("no connection is started", transport.requests.none { it.method == "POST" && it.url.contains("/connect/apps") })
  }

  // A list read earlier still says it needs signing in again, but it was signed in again since: only a fresh read counts.
  @Test fun aListReadEarlierNeverStartsTheSignInOnlyAFreshReadDoes() = runTest {
    val m = model(backgroundScope)
    transport.answer(apps, 200, listing())
    m.loadConnectApps()
    assertEquals("the earlier read says it needs signing in again", "needs_reconnect", m.state.value.connectApps?.apps?.first()?.state)
    transport.answer(apps, 200, """{"apps":[{"entry":"outlook@1","vendor":"Outlook","title":"Outlook","state":"connected","grant":"g_out"}]}""")
    m.signInAgainOnConnectApps("outlook@1", "taf_1", "g_out")
    runCurrent()
    advanceTimeBy(AppModel.SIGN_IN_AGAIN_WAIT_MS + 1)
    runCurrent()
    assertNull("the fresh read says connected: nothing starts", m.state.value.listApproval)
    assertTrue(transport.requests.none { it.method == "POST" && it.url.contains("/connect/apps") })
  }

  @Test fun closingConnectAppsEndsTheWaitSoNothingOpensLater() = runTest {
    val m = model(backgroundScope)
    m.signInAgainOnConnectApps("outlook@1", "taf_1", "g_out")
    m.endConnectAppsSignIn()
    transport.answer(apps, 200, listing())
    m.loadConnectApps()
    runCurrent()
    assertNull("closed before the list came: nothing opens over another screen", m.state.value.listApproval)
  }

  @Test fun yourBriefsSignInAgainStartsTheSignInByItsEntry() = runTest {
    val m = model(backgroundScope)
    val decision = Brief.Decision(id = "connection:taf_1:Outlook", question = "Outlook needs you to sign in again.",
      answers = listOf(Brief.Answer(words = "Sign in again", answer = "sign_in")), ref = Brief.Ref("connection", "Outlook", "taf_1", "outlook@1", "g_out"))
    m.answerBrief(decision, decision.answers[0])
    assertEquals(AppRoute.AccountApps, m.state.value.requestedRoute?.route)
    assertNull("never drawn over the brief", m.state.value.briefOpen)
    transport.answer(apps, 200, listing())
    m.loadConnectApps()
    runCurrent()
    assertEquals("the grant the brief names", "g_out", m.state.value.listApproval)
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
