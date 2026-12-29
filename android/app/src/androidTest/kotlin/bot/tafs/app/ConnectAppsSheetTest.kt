package bot.tafs.app

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsEnabled
import bot.tafs.app.app.AppState
import bot.tafs.app.app.Mode
import bot.tafs.app.design.TafsTheme
import bot.tafs.app.kiff.ConnectApps
import bot.tafs.app.views.ConnectAppsSheet
import bot.tafs.app.views.ConnectAppsWords
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import bot.tafs.app.model.Words
import org.junit.Rule
import org.junit.Test

/** Connect apps (A1): the catalog as tafs cloud lists it, what's connected, and Coach for an app nobody listed. */
class ConnectAppsSheetTest {
  @get:Rule(order = 0) val awake = AwakeDevice()

  @get:Rule(order = 1) val rule = createStableComposeRule()

  private val list = ConnectApps(
    listOf(
      ConnectApps.App("stripe@1", "Stripe", "Stripe", state = "connected", grant = "g1"),
      ConnectApps.App("notion@1", "Notion", "Notion"),
      ConnectApps.App("google", "Google", "Google Sheets", state = "needs_reconnect", grant = "g2"),
      ConnectApps.App("connector:composio:gmail", "Gmail", "Gmail", state = "signed_in", grant = "g7"),
      ConnectApps.App("connector:composio:jira", "Jira", "Jira", state = "needs_setup", words = "Needs setting up first. Ask tafs to enable it."),
    ),
    byKey = true,
  )
  private val started = mutableListOf<String>()
  private var askedCoach = 0

  private fun taf(id: String, name: String) =
    bot.tafs.app.model.Taf(id = id, name = name, job = "", tools = emptyList(), colorIndex = 1, card = bot.tafs.app.model.Card(rules = emptyList(), issuedBy = "You"), now = "", cloudId = "cloud_$id")

  private val chose = mutableListOf<String>()

  private fun show(connect: Boolean, tafs: List<bot.tafs.app.model.Taf> = listOf(taf("refunds-1", "Refunds")), connectedNow: bot.tafs.app.kiff.Grant? = null) = rule.setShown {
    TafsTheme {
      ConnectAppsSheet(
        AppState(mode = Mode.kiff, ready = true, connectApps = list, tafs = tafs, access = tafs.associate { it.id to bot.tafs.app.kiff.Access(use = true, manage = true) }, connectedNow = connectedNow),
        load = {},
        onConnect = if (connect) ({ app, taf, login -> started += "${app.entry}>$taf" + (login?.let { ":$it" } ?: "") }) else null,
        onAskCoach = { askedCoach += 1 },
        onClose = {},
        onChooseActions = { chose += "row ${it.grant}" },
        onConnectedNow = { chose += "now ${it.id}" },
      )
    }
  }

  private fun count(text: String) = rule.onAllNodes(hasText(text)).fetchSemanticsNodes().size

  /** A detail's Sign in again, planque's action, apart from a signed-out row's own under its words. */
  private val detailSignInAgain = hasText("Sign in again") and !hasTestTag(bot.tafs.app.views.DESCRIBED_FIX)

  /** Stripe connected for Refunds, and Disconnect wired: what reached it. */
  private val disconnected = mutableListOf<String>()

  private fun showConnected() = rule.setShown {
    val refunds = taf("refunds-1", "Refunds")
    val grant = bot.tafs.app.kiff.Grant(id = "g1", status = "connected", request = bot.tafs.app.kiff.GrantRequest(server = "https://mcp.stripe.com", agent = "refunds-1"),
      vendorName = "Stripe", entry = "stripe@1")
    TafsTheme {
      ConnectAppsSheet(
        AppState(mode = Mode.kiff, ready = true, connectApps = list, tafs = listOf(refunds), grants = listOf(grant),
          access = mapOf(refunds.id to bot.tafs.app.kiff.Access(use = true, manage = true))),
        load = {}, onConnect = null, onAskCoach = {}, onClose = {},
        onDisconnect = { disconnected += it },
      )
    }
  }

  /** The owner's rule: Disconnect asks first, naming the one taf it ends, and Cancel sends nothing. */
  @Test fun disconnectAsksFirstNamingTheOneTafAndCancelSendsNothing() {
    showConnected()
    rule.onNodeWithText(ConnectAppsWords.CONNECTED).performClick()
    rule.onNodeWithText(ConnectAppsWords.DISCONNECT_WHY).assertIsDisplayed()
    rule.onNodeWithText(ConnectAppsWords.DISCONNECT).performClick()
    rule.onNodeWithText("Remove access to Stripe for Refunds?").assertIsDisplayed()
    rule.onNodeWithText("Other tafs that use Stripe keep their access", substring = true).assertIsDisplayed()
    rule.onNodeWithText("Cancel").performClick()
    rule.waitForIdle()
    assertEquals("Cancel sends nothing", emptyList<String>(), disconnected)
    assertEquals(0, count("Remove access to Stripe for Refunds?"))
    // Asked again and confirmed: that one connection, by its id.
    rule.onNodeWithText(ConnectAppsWords.DISCONNECT).performClick()
    rule.onAllNodes(hasText(ConnectAppsWords.DISCONNECT)).fetchSemanticsNodes().size.let { assertEquals("the row's and the dialog's", 2, it) }
    rule.onAllNodes(hasText(ConnectAppsWords.DISCONNECT))[1].performClick()
    rule.waitForIdle()
    assertEquals(listOf("g1"), disconnected)
  }

  /**
   * The owner removed an app's last connection and the sheet said "The apps couldn't be read." over a list that was simply
   * empty now. Emptied by a removal, it closes; opened with none, it still says why.
   */
  @Test fun anAppsLastConnectionRemovedClosesTheSheetNeverAnError() {
    val refunds = taf("refunds-1", "Refunds")
    val grant = bot.tafs.app.kiff.Grant(id = "g1", status = "connected", request = bot.tafs.app.kiff.GrantRequest(server = "https://mcp.stripe.com", agent = "refunds-1"),
      vendorName = "Stripe", entry = "stripe@1")
    val grants = androidx.compose.runtime.mutableStateOf(listOf(grant))
    rule.setShown {
      TafsTheme {
        ConnectAppsSheet(
          AppState(mode = Mode.kiff, ready = true, connectApps = list, tafs = listOf(refunds), grants = grants.value, planqueReady = true,
            access = mapOf(refunds.id to bot.tafs.app.kiff.Access(use = true, manage = true))),
          load = {}, onConnect = null, onAskCoach = {}, onClose = {},
          onDisconnect = { disconnected += it },
        )
      }
    }
    rule.onNodeWithText(ConnectAppsWords.CONNECTED).performClick()
    rule.onNodeWithText(ConnectAppsWords.yourConnections("Stripe")).assertIsDisplayed()
    // Removed: planque's list no longer has it.
    grants.value = emptyList()
    rule.waitForIdle()
    assertEquals("the sheet closed", 0, count(ConnectAppsWords.yourConnections("Stripe")))
    assertEquals("no error over an empty list", 0, rule.onAllNodes(hasText("couldn't be read", substring = true)).fetchSemanticsNodes().size)
  }

  /** Gmail as planque describes it (title, used_by, health, actions): two connections, one signed out and one left over. */
  private val signedIn = mutableListOf<String>()

  private fun showDescribed() = rule.setShown {
    val refunds = taf("refunds-1", "Unanswered customer emails")
    fun described(id: String, json: String) = bot.tafs.app.kiff.KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>(json)
    val out = described("g1", """{"id":"g1","status":"needs_reconnect","vendor":"Gmail","entry":"connector:composio:gmail",
      "request":{"server":"mcp.composio.dev","agent":"refunds-1","connector":{"provider":"composio","toolkit":"gmail"}},
      "title":"Gmail · name@example.com","used_by":["Unanswered customer emails"],
      "health":{"state":"signed_out","ok":false,"words":"Gmail's sign-in expired on 14 Nov"},
      "actions":[{"id":"sign_in_again","words":"Sign in again","how":"approve"},
                 {"id":"remove","words":"Remove access","how":"delete","stops":"Unanswered customer emails will stop using Gmail."}]}""")
    val left = described("g7", """{"id":"g7","status":"listed","vendor":"Gmail","entry":"connector:composio:gmail",
      "request":{"server":"mcp.composio.dev","agent":"","connector":{"provider":"composio","toolkit":"gmail"}},
      "title":"Gmail · name@example.com","used_by":[],
      "health":{"state":"unfinished","ok":false,"words":"Unfinished · signed in on 13 Nov, no tools chosen, no taf uses it"},
      "actions":[{"id":"remove_unfinished","words":"Remove unfinished connection","how":"delete","stops":"No taf uses it, so nothing stops."},
                 {"id":"later","words":"Something newer","how":"teleport"}]}""")
    val apps = ConnectApps(listOf(ConnectApps.App("connector:composio:gmail", "Gmail", "Gmail", state = "connected", grant = "g1")), byKey = true)
    TafsTheme {
      ConnectAppsSheet(
        AppState(mode = Mode.kiff, ready = true, connectApps = apps, tafs = listOf(refunds), grants = listOf(out, left),
          access = mapOf(refunds.id to bot.tafs.app.kiff.Access(use = true, manage = true))),
        load = {}, onConnect = null, onAskCoach = {}, onClose = {},
        onDisconnect = { disconnected += it },
        onSignInAgain = { signedIn += it.id },
      )
    }
  }

  /**
   * Each row is planque's title, who uses it and its health; no id, and Remove never beside it. One that's signed out has its own
   * Sign in again under its words, as an app's page is drawn (those that need their person first, each with its own button).
   */
  @Test fun aDescribedConnectionShowsPlanquesWordsAndNoButtonBesideIt() {
    showDescribed()
    rule.onNodeWithText(ConnectAppsWords.CONNECTED).performClick()
    assertEquals(2, count("Gmail · name@example.com"))
    rule.onNodeWithText("Gmail's sign-in expired on 14 Nov").assertIsDisplayed()
    rule.onNodeWithText("Unfinished · signed in on 13 Nov, no tools chosen, no taf uses it").assertIsDisplayed()
    assertEquals("no id", 0, count("g7"))
    assertEquals("Remove is never beside the row", 0, count("Remove access"))
    assertEquals(0, count(ConnectAppsWords.DISCONNECT))
    assertEquals("the signed-out one's own, and no other", 1, count("Sign in again"))
    rule.onNodeWithTag(bot.tafs.app.views.DESCRIBED_FIX).assertIsDisplayed()
  }

  /** Tapping opens the detail first: health, who depends on it, then planque's actions alone; Remove asks again with what stops. */
  @Test fun aRowOpensItsDetailWithPlanquesActionsAndRemoveAsksAgain() {
    showDescribed()
    rule.onNodeWithText(ConnectAppsWords.CONNECTED).performClick()
    rule.onNodeWithText("Gmail's sign-in expired on 14 Nov").performClick()
    rule.onNode(detailSignInAgain).assertIsDisplayed()
    rule.onNodeWithText("Remove access").performClick()
    rule.onNodeWithText("Unanswered customer emails will stop using Gmail.").assertIsDisplayed()
    rule.onNodeWithText("Cancel").performClick()
    rule.waitForIdle()
    assertEquals("Cancel sends nothing", emptyList<String>(), disconnected)
    rule.onNode(detailSignInAgain).performClick()
    rule.waitForIdle()
    assertEquals(listOf("g1"), signedIn)
  }

  /** A leftover gets only what planque sent for it: Remove unfinished connection, never Sign in again; an unknown action isn't drawn. */
  @Test fun aLeftoverOffersOnlyRemoveUnfinished() {
    showDescribed()
    rule.onNodeWithText(ConnectAppsWords.CONNECTED).performClick()
    rule.onNodeWithText("Unfinished · signed in on 13 Nov, no tools chosen, no taf uses it").performClick()
    assertEquals(0, rule.onAllNodes(detailSignInAgain).fetchSemanticsNodes().size)
    assertEquals(0, count("Something newer"))
    rule.onNodeWithText("Remove unfinished connection").performClick()
    rule.onNodeWithText("No taf uses it, so nothing stops.").assertIsDisplayed()
    // The detail's action, then the ask's title and its button: the button is the last.
    rule.onAllNodes(hasText("Remove unfinished connection")).onLast().performClick()
    rule.waitForIdle()
    assertEquals(listOf("g7"), disconnected)
  }

  @Test fun anAppNotSetUpSaysSoInTafsCloudsWordsAndOffersNoConnect() {
    show(connect = true)
    rule.onNodeWithText("Jira").assertIsDisplayed()
    rule.onNodeWithText("Needs setting up first. Ask tafs to enable it.").assertIsDisplayed()
    // Connect is offered once, on the one app that can be connected, never on Jira's row.
    assertEquals(1, count(ConnectAppsWords.CONNECT))
    rule.onNodeWithText("Jira").performClick()
    assertEquals(emptyList<String>(), started)
  }

  @Test fun eachAppSaysWhetherItsConnectedAndConnectStartsOne() {
    show(connect = true)
    rule.onNodeWithText("Stripe").assertIsDisplayed()
    rule.onNodeWithText(ConnectAppsWords.CONNECTED).assertIsDisplayed()
    rule.onNodeWithText(ConnectAppsWords.CONNECT).performClick()
    rule.waitForIdle()
    // One taf is still asked, never taken: the Connect screen opens with nothing picked, and its way waits for the tap.
    assertEquals(emptyList<String>(), started)
    rule.onNodeWithText(Words.Connect.V2.pickTaf).assertIsDisplayed()
    rule.onNodeWithTag(bot.tafs.app.views.CONNECT_ROUTE_FIRST).performClick()
    rule.waitForIdle()
    assertEquals("nothing starts before a taf is tapped", emptyList<String>(), started)
    rule.onNodeWithText("Refunds").performClick()
    rule.onNodeWithTag(bot.tafs.app.views.CONNECT_ROUTE_FIRST).performClick()
    rule.waitForIdle()
    assertEquals("the picked taf", listOf("notion@1>refunds-1"), started)
    // An app to sign in again starts nothing from its row: the row opens its connections, each with its own Sign in again.
    rule.onNodeWithText(ConnectAppsWords.SIGN_IN_AGAIN).performClick()
    rule.waitForIdle()
    assertEquals("nothing more started", listOf("notion@1>refunds-1"), started)
    rule.onNodeWithText(ConnectAppsWords.yourConnections("Google Sheets")).assertIsDisplayed()
  }

  @Test fun theAccountsOwnAppsComeFirstUnderYoursThenDiscover() {
    show(connect = true)
    val yours = rule.onNodeWithText(Words.Connect.Apps.yours.uppercase()).fetchSemanticsNode().boundsInRoot.top
    val discover = rule.onNodeWithText(Words.Connect.Apps.discover.uppercase()).fetchSemanticsNode().boundsInRoot.top
    val stripe = rule.onNodeWithText("Stripe").fetchSemanticsNode().boundsInRoot.top
    val notion = rule.onNodeWithText("Notion").fetchSemanticsNode().boundsInRoot.top
    // Stripe is connected: under Yours. Notion isn't: under Discover.
    assertTrue(yours < stripe && stripe < discover && discover < notion)
    // Each row says how it connects.
    assertTrue(count(Words.Connect.How.signIn) >= 2)
  }

  @Test fun aRowIsTheAppsTitleAloneNotTheProvidersIdForIt() {
    show(connect = true)
    rule.onNodeWithText("Google Sheets").assertIsDisplayed()
    assertEquals("the vendor's id isn't shown under it", 0, count("Google"))
  }

  @Test fun withSeveralTafsConnectAsksWhichFirst() {
    show(connect = true, tafs = listOf(taf("refunds-1", "Refunds"), taf("billing-1", "Billing")))
    rule.onNodeWithText(ConnectAppsWords.CONNECT).performClick()
    rule.waitForIdle()
    rule.onNodeWithText(Words.Connect.V2.pickTaf).assertIsDisplayed()
    assertEquals(0, started.size)
    rule.onNodeWithText("Billing").performClick()
    rule.onNodeWithTag(bot.tafs.app.views.CONNECT_ROUTE_FIRST).performClick()
    rule.waitForIdle()
    assertEquals(listOf("notion@1>billing-1"), started)
  }

  @Test fun whichTafIsAskedOverTheListAndCancelStartsNothing() {
    show(connect = true, tafs = listOf(taf("refunds-1", "Refunds"), taf("billing-1", "Billing")))
    rule.onNodeWithText(ConnectAppsWords.CONNECT).performClick()
    rule.waitForIdle()
    // The Connect screen over the list: its title, For and its taf choices show where Connect was tapped.
    rule.onNodeWithText(Words.Connect.Prompt.connectApp("Notion")).assertIsDisplayed()
    rule.onNodeWithText(Words.Connect.V2.`for`).assertIsDisplayed()
    assertEquals("over the sheet, its own window", 2, rule.onAllNodes(androidx.compose.ui.test.isDialog()).fetchSemanticsNodes().size)
    rule.onNodeWithText("Billing").performClick()
    rule.onNodeWithText("Cancel").performClick()
    rule.waitForIdle()
    assertEquals(0, count(Words.Connect.V2.pickTaf))
    assertEquals(0, started.size)
  }

  @Test fun withNoTafThereIsNothingToConnectFor() {
    show(connect = true, tafs = emptyList())
    rule.onNodeWithText(bot.tafs.app.model.ConnectWords.NO_TAF).assertIsDisplayed()
    assertEquals(0, count(ConnectAppsWords.CONNECT))
    // An app that can't be connected yet isn't a dead row: it offers Coach, where a taf is made (an audit, 14 Nov).
    assertTrue(count(bot.tafs.app.model.Words.Coach.ask) > 0)
  }

  @Test fun withNoWayToConnectNoAppOffersConnect() {
    show(connect = false)
    assertEquals(0, count(ConnectAppsWords.CONNECT))
    rule.onNodeWithText(ConnectAppsWords.SIGN_IN_AGAIN).assertIsDisplayed()
  }

  @Test fun anAppNobodyListedGoesToCoach() {
    show(connect = false)
    rule.onNodeWithText(ConnectAppsWords.NOT_LISTED).performScrollTo().performClick()
    rule.waitForIdle()
    assertEquals(1, askedCoach)
  }

  @Test fun anAppSignedInSaysItsNextStepAndOpensItsCoach() {
    show(connect = true)
    rule.onNodeWithText(bot.tafs.app.model.ConnectWords.SIGNED_IN_ROW).performClick()
    rule.waitForIdle()
    assertEquals(listOf("row g7"), chose)
    assertEquals("one Connect: Notion's, not Gmail's", 1, count(ConnectAppsWords.CONNECT))
  }

  @Test fun aSignInThatJustCameBackIsSaidAtOnceWithItsNextStep() {
    val grant = bot.tafs.app.kiff.KiffClient.json.decodeFromString<bot.tafs.app.kiff.Grant>(
      """{"id":"g7","status":"listed","vendor":"Notion","request":{"server":"","agent":"refunds-1","tools":[]}}""",
    )
    show(connect = true, connectedNow = grant)
    rule.onNodeWithText(bot.tafs.app.model.ConnectWords.signedInFor("Notion", "Refunds")).assertIsDisplayed()
    rule.onNodeWithText(bot.tafs.app.model.ConnectWords.CHOOSE_ACTIONS).performClick()
    rule.waitForIdle()
    assertEquals(listOf("now g7"), chose)
  }

  // The owner on Android 97: the first time it opened, Connect apps was a small sheet with only its title and search, which grew
  // once the list came. It opens at full height, saying it's loading, before the list is read.
  @Test fun beforeTheListIsReadTheSheetOpensAtFullHeightAndSaysItsLoading() {
    rule.setShown {
      TafsTheme {
        ConnectAppsSheet(AppState(mode = Mode.kiff, ready = true, connectApps = null), load = {}, onConnect = null, onAskCoach = {}, onClose = {})
      }
    }
    rule.waitForIdle()
    rule.onNodeWithText(Words.Common.loading).assertIsDisplayed()
    val sheet = rule.onNodeWithTag(bot.tafs.app.views.CONNECT_APPS_SHEET).fetchSemanticsNode().boundsInWindow
    val screen = androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().targetContext.resources.displayMetrics.heightPixels
    assertTrue("the sheet is ${sheet.height} of $screen px tall", sheet.height > screen * 0.7f)
  }

  /**
   * An app whose key goes with the owner's own login at the vendor (tafs cloud's `login: true`, Zendesk's): once the taf is chosen,
   * the email is asked, in the app's words, and only Continue starts the connection, with it as typed (trimmed). tafs cloud checks it.
   */
  @Test fun anAppWithALoginAsksForTheEmailBeforeAnythingStarts() {
    val refunds = taf("refunds-1", "Refunds")
    rule.setShown {
      TafsTheme {
        ConnectAppsSheet(
          AppState(mode = Mode.kiff, ready = true, connectApps = ConnectApps(listOf(ConnectApps.App("zendesk@1", "Zendesk", "Zendesk", how = "key", login = true))),
            tafs = listOf(refunds), access = mapOf(refunds.id to bot.tafs.app.kiff.Access(use = true, manage = true))),
          load = {},
          onConnect = { app, taf, login -> started += "${app.entry}>$taf:$login" },
          onAskCoach = {},
          onClose = {},
        )
      }
    }
    rule.onNodeWithText(ConnectAppsWords.CONNECT).performClick()
    rule.onNodeWithText("Refunds").performClick()
    rule.onNodeWithTag(bot.tafs.app.views.CONNECT_ROUTE_FIRST).performClick()
    rule.waitForIdle()
    // The taf and its way are chosen, and nothing has started: the email comes first.
    assertEquals(emptyList<String>(), started)
    rule.onNodeWithText(Words.Connect.loginTitle("Zendesk")).assertIsDisplayed()
    rule.onNodeWithText(Words.Connect.loginWhat("Zendesk")).assertIsDisplayed()
    rule.onNode(hasText(Words.Common.`continue`) and androidx.compose.ui.test.hasClickAction()).assertIsNotEnabled()
    rule.onNodeWithTag("connect-login-field").performTextInput(" ana@acme.com ")
    rule.onNode(hasText(Words.Common.`continue`) and androidx.compose.ui.test.hasClickAction()).assertIsEnabled().performClick()
    rule.waitForIdle()
    assertEquals(listOf("zendesk@1>refunds-1:ana@acme.com"), started)
  }
}
