package bot.tafs.app

import bot.tafs.app.app.AppModel
import bot.tafs.app.kiff.InMemorySecretStore
import java.time.Instant
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Connect apps: tafs cloud's list (the knob API), read for a search, and said in words when it can't be read. */
class ConnectAppsTest {
  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val apps = "GET /v1/connect/apps"

  private suspend fun model(): AppModel {
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme","tenant_display_name":"Acme Pay"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[{"id":"taf_1","name":"Refunds","kiff_agent":"refunds-1","color":1,"state":"idle","card":{"ids":["c1"],"active":true}}],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{"refunds-1":{"use":true,"oversee":true,"manage":true}}}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    return testModel(transport = transport, secrets = secrets, clock = { Instant.parse("2026-11-02T21:00:00Z") }, start = false).also { it.restore(); it.refresh() }
  }

  @Test fun theListIsTafsCloudsInItsOrderAndASearchIsSentAsTyped() = runTest {
    val m = model()
    transport.answer(apps, 200, """{"apps":[{"entry":"notion@1","vendor":"Notion","title":"Notion","state":"available"},{"entry":"stripe@1","vendor":"Stripe","title":"Stripe","state":"connected","grant":"g1"}],"by_key":true}""")
    m.loadConnectApps()
    assertEquals("https://cloud.tafs.kiff.dev/v1/connect/apps", transport.requestsTo(apps).single().url)
    assertEquals(listOf("Notion", "Stripe"), m.state.value.connectApps!!.apps.map { it.title })
    assertTrue(m.state.value.connectApps!!.byKey)
    transport.answer(apps, 200, """{"apps":[{"entry":"google","vendor":"Google","title":"Google Sheets","state":"available"}],"by_key":true}""")
    m.loadConnectApps("google sheets")
    assertEquals("https://cloud.tafs.kiff.dev/v1/connect/apps?q=google%20sheets", transport.requestsTo(apps).last().url)
    assertEquals(listOf("Google Sheets"), m.state.value.connectApps!!.apps.map { it.title })
    assertNull(m.state.value.connectAppsError)
  }

  @Test fun connectStartsTheGrantAndOpensItsApprovalOverTheList() = runTest {
    val m = model()
    // planque's grant comes back as its view, an object.
    transport.answer("POST /v1/connect/apps/notion@1", 200, """{"grant":{"id":"g7","status":"pending"}}""")
    m.startConnectApp(bot.tafs.app.kiff.ConnectApps.App("notion@1", "Notion", "Notion"), m.state.value.connectableTafs.single().id)
    val sent = transport.requestsTo("POST /v1/connect/apps/notion@1").single()
    assertEquals("Bearer at_1", sent.headers["Authorization"])
    assertEquals("for the taf the person picked, by its tafs cloud id", """{"taf":"taf_1"}""", String(sent.body!!))
    assertEquals("g7", m.state.value.listApproval)
    assertNull(m.state.value.startingApp)
    m.closeListApproval()
    assertNull(m.state.value.listApproval)
  }

  /** The model on the test's clock, so the sheet's reads of planque can be stepped through. */
  private suspend fun timedModel(scope: kotlinx.coroutines.CoroutineScope): AppModel {
    model()
    // planque reads with this device's key: KIFF names this device.
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    return testModel(transport = transport, secrets = secrets, clock = { Instant.parse("2026-11-02T21:00:00Z") }, start = false, scope = scope)
      .also { it.restore(); it.refresh() }
  }

  // The Coach card's P0 on this sheet: Connect from the list read planque once, and a grant not listed yet left the sheet on
  // "Reading what it asks for…" for good. planque is read again until it lists the grant, and the sheet then draws it.
  @Test fun theSheetReadsPlanqueAgainUntilItListsTheGrant() = kotlinx.coroutines.test.runTest {
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[]}""")
    val m = timedModel(backgroundScope)
    transport.answer("POST /v1/connect/apps/notion@1", 200, """{"grant":{"id":"g7","status":"pending"}}""")
    m.startConnectApp(bot.tafs.app.kiff.ConnectApps.App("notion@1", "Notion", "Notion"), m.state.value.connectableTafs.single().id)
    assertEquals("g7", m.state.value.listApproval)
    assertTrue(m.state.value.grants.none { it.id == "g7" })
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[{"id":"g7","status":"pending","text":"Connect Notion."}]}""")
    advanceTimeBy(3_000 + 1)
    runCurrent()
    assertTrue("the sheet has its grant without being opened again", m.state.value.grants.any { it.id == "g7" })
    assertFalse(m.state.value.listApprovalNotRead)
  }

  // Never "Reading…" for ever: a minute in, the sheet says its connection couldn't be read, with Try again; Try again reads
  // planque at once and starts a new minute; closing the sheet ends the reads.
  @Test fun theSheetSaysAfterAMinuteThatItCouldntBeRead() = kotlinx.coroutines.test.runTest {
    transport.answer("GET /v1/accounts/t_01/grants", 200, """{"grants":[]}""")
    val m = timedModel(backgroundScope)
    transport.answer("POST /v1/connect/apps/notion@1", 200, """{"grant":{"id":"g7","status":"pending"}}""")
    m.startConnectApp(bot.tafs.app.kiff.ConnectApps.App("notion@1", "Notion", "Notion"), m.state.value.connectableTafs.single().id)
    advanceTimeBy(AppModel.CARD_NOT_READ_MS - 3_000)
    runCurrent()
    assertFalse("not before the minute", m.state.value.listApprovalNotRead)
    advanceTimeBy(3_000 + 1)
    runCurrent()
    assertTrue(m.state.value.listApprovalNotRead)
    assertTrue("planque was read again through the minute", transport.requestsTo("GET /v1/accounts/t_01/grants").size >= 20)
    m.retryListApproval()
    runCurrent()
    assertFalse(m.state.value.listApprovalNotRead)
    advanceTimeBy(10_000 + 1)
    runCurrent()
    assertFalse("a new minute, not the next tick", m.state.value.listApprovalNotRead)
    m.closeListApproval()
    val read = transport.requestsTo("GET /v1/accounts/t_01/grants").size
    advanceTimeBy(AppModel.CARD_GRANT_READ_DELAYS.sum())
    runCurrent()
    assertEquals("closed: no more reads", read, transport.requestsTo("GET /v1/accounts/t_01/grants").size)
  }

  @Test fun aVendorThatTakesAKeyOpensItsApprovalToTakeTheKeyThere() = runTest {
    val m = model()
    transport.answer("POST /v1/connect/apps/holded", 200, """{"grant":"g8","needs_key":true}""")
    m.startConnectApp(bot.tafs.app.kiff.ConnectApps.App("holded", "Holded", "Holded", how = "key"), m.state.value.connectableTafs.single().id)
    assertEquals("g8", m.state.value.listApproval)
    assertTrue("the key is typed on the sheet", m.state.value.listApprovalNeedsKey)
    assertNull(m.state.value.connectAppsError)
    m.closeListApproval()
    assertFalse(m.state.value.listApprovalNeedsKey)
  }

  @Test fun aConnectForNoNamedTafStartsNothingEvenWithOneTaf() = runTest {
    val m = model()
    assertEquals(1, m.state.value.connectableTafs.size)
    m.startConnectApp(bot.tafs.app.kiff.ConnectApps.App("notion@1", "Notion", "Notion"))
    assertTrue("never the only taf, guessed", transport.requests.none { it.method == "POST" && it.url.contains("/connect/apps") })
    assertNull(m.state.value.listApproval)
  }

  @Test fun connectAsksWhichTafEvenWithOne() {
    assertEquals("one taf is still asked, never taken", bot.tafs.app.views.ConnectFor.Ask, bot.tafs.app.views.connectFor(null, listOf("a")))
    assertEquals(bot.tafs.app.views.ConnectFor.Ask, bot.tafs.app.views.connectFor(null, listOf("a", "b")))
    assertEquals("opened from a taf: that one", bot.tafs.app.views.ConnectFor.Taf("b"), bot.tafs.app.views.connectFor("b", listOf("a", "b")))
    assertEquals(bot.tafs.app.views.ConnectFor.NoTaf, bot.tafs.app.views.connectFor(null, emptyList()))
  }

  /** tafs cloud's `needed_by` and `misplaced` are read as sent; a tafs cloud before them sends neither. */
  @Test fun neededByAndMisplacedAreReadAsSent() {
    val page = bot.tafs.app.kiff.KiffClient.json.decodeFromString<bot.tafs.app.kiff.ConnectApps>(
      """{"apps":[{"entry":"stripe@3","vendor":"Stripe","title":"Stripe","state":"connected","needed_by":[{"taf":"taf_2","name":"Refunds"}],""" +
        """"misplaced":[{"grant":"g9","taf":"taf_1","name":"Unanswered emails"}]},{"entry":"notion@1","vendor":"Notion","title":"Notion"}],"by_key":true}""",
    )
    val (stripe, notion) = page.apps
    assertEquals(listOf("taf_2"), stripe.neededBy?.map { it.taf })
    assertEquals(bot.tafs.app.kiff.ConnectApps.Misplaced("g9", "taf_1", "Unanswered emails"), stripe.misplaced.single())
    assertNull("no needed_by: every taf the person manages is asked", notion.neededBy)
    assertTrue(notion.misplaced.isEmpty())
  }

  /** "Which taf?" lists only the tafs tafs cloud says need the app, matched by tafs cloud id; none is Ask Coach; still asked with one. */
  @Test fun whichTafListsOnlyTheTafsThatNeedTheApp() {
    fun taf(id: String, cloud: String?) = bot.tafs.app.model.Taf(id = id, name = id, job = "custom", tools = emptyList(), colorIndex = 0,
      card = bot.tafs.app.model.Card(rules = emptyList(), issuedBy = "you"), cloudId = cloud)
    val mine = listOf(taf("emails", "taf_1"), taf("refunds", "taf_2"))
    fun app(needed: List<String>?) = bot.tafs.app.kiff.ConnectApps.App("stripe@3", "Stripe", "Stripe",
      neededBy = needed?.map { bot.tafs.app.kiff.ConnectApps.UsedBy(it, it) })
    assertEquals(listOf("refunds"), bot.tafs.app.views.tafsFor(app(listOf("taf_2")), mine).map { it.id })
    assertEquals("one taf is still asked, never taken", bot.tafs.app.views.ConnectFor.Ask,
      bot.tafs.app.views.connectFor(null, bot.tafs.app.views.tafsFor(app(listOf("taf_2")), mine).map { it.id }))
    assertEquals("none needs it: Ask Coach", bot.tafs.app.views.ConnectFor.NoTaf,
      bot.tafs.app.views.connectFor(null, bot.tafs.app.views.tafsFor(app(emptyList()), mine).map { it.id }))
    assertEquals("a tafs cloud before needed_by: all of them", mine, bot.tafs.app.views.tafsFor(app(null), mine))
    assertTrue("a taf another person manages isn't offered", bot.tafs.app.views.tafsFor(app(listOf("taf_9")), mine).isEmpty())
  }

  /** The POST sends this phone's signed grants read, so tafs cloud decides `needed_by` as the list did; not_needed says tafs cloud's words. */
  @Test fun connectSendsTheProofAndNotNeededSaysTafsCloudsWords() = runTest {
    val m = model()
    transport.answer("POST /v1/connect/apps/stripe@3", 409, """{"error":"Refunds doesn't use this app: ask Coach to set it up","code":"not_needed"}""")
    m.startConnectApp(bot.tafs.app.kiff.ConnectApps.App("stripe@3", "Stripe", "Stripe"), m.state.value.connectableTafs.single().id)
    val sent = transport.requestsTo("POST /v1/connect/apps/stripe@3").single()
    assertEquals("""{"taf":"taf_1"}""", String(sent.body!!))
    assertEquals("the same proof as the list's read", transport.requestsTo(apps).lastOrNull()?.headers?.get("Planque-Device-Signature")?.substringAfter("d="),
      sent.headers["Planque-Device-Signature"]?.substringAfter("d="))
    assertNull(m.state.value.listApproval)
    assertTrue(m.state.value.connectAppsError!!.contains("Refunds doesn't use this app: ask Coach to set it up"))
  }

  // The row names one connection however many of the app's are signed out: it opens them, each with its own Sign in again, and
  // starts none by itself (Stripe, 28 Dec).
  @Test fun signingInAgainOpensTheAppsConnectionsWithNoNewOne() = runTest {
    val m = model()
    m.startConnectApp(bot.tafs.app.kiff.ConnectApps.App("google", "Google", "Google Sheets", state = "needs_reconnect", grant = "g2"))
    assertTrue(transport.requests.none { it.method == "POST" && it.url.contains("/connect/apps") })
    assertNull("nothing starts from the row", m.state.value.listApproval)
    assertEquals("its connections open", "google", m.connectionsToOpen.value)
  }

  @Test fun aTafsDialIsReadFromTafsCloudByItsCloudId() = runTest {
    // Kept with Connect apps: the same signed-in account with one taf it manages.
    val m = model()
    transport.answer("GET /v1/tafs/taf_1/knob", 200, """{"does":{"label":"Refund","line":""},"wakes":[{"id":"trg_1","kind":"run_now","label":"Run now"}],"rim":{"done":2}}""")
    m.loadKnob("refunds-1")
    assertEquals("Refund", m.state.value.knobs.getValue("refunds-1").does.label)
    // A dial that can't be read leaves the doors' own dial: nothing is kept.
    transport.answer("GET /v1/tafs/taf_1/knob", 503, """{"error":"down"}""")
    m.loadKnob("refunds-1")
    assertEquals("the last one read stays", "Refund", m.state.value.knobs.getValue("refunds-1").does.label)
  }

  @Test fun lowerOrRaiseSendsTheChoicesSettingThenReadsThatVersionToBuildOn() = runTest {
    val m = model()
    transport.answer("GET /v1/tafs/taf_1/knob", 200, """{"version":7,"why":"Refund double charges","wakes":[{"id":"t","kind":"schedule","label":"Weekdays",
      "size":{"label":"Time","index":0,"choices":[{"label":"09:00","setting":{"at":"09:00"}},{"label":"12:00","setting":{"at":"12:00"}}]}}],"rim":{}}""")
    m.loadKnob("refunds-1")
    val raise = m.state.value.knobs.getValue("refunds-1").item("t")!!.size!!.step(1)!!
    transport.answer("PUT /v1/tafs/taf_1/knob", 200, """{"version":8,"words":["Weekdays at 12:00."]}""")
    transport.answer("GET /v1/tafs/taf_1/knob", 200, """{"version":7,"shown":8,"why":"Refund double charges","wakes":[{"id":"t","kind":"schedule","label":"Weekdays",
      "size":{"label":"Time","index":1,"choices":[{"label":"09:00","setting":{"at":"09:00"}},{"label":"12:00","setting":{"at":"12:00"}}]}}],"rim":{}}""")
    assertTrue(m.changeKnobSize("refunds-1", raise.setting))
    val body = kotlinx.serialization.json.Json.parseToJsonElement(String(transport.requestsTo("PUT /v1/tafs/taf_1/knob").single().body!!))
    assertEquals("the choice's setting, as it is", kotlinx.serialization.json.Json.parseToJsonElement("""{"at":"12:00"}"""), body)
    assertEquals("that version is read, so the next change builds on it", "https://cloud.tafs.kiff.dev/v1/tafs/taf_1/knob?version=8", transport.requestsTo("GET /v1/tafs/taf_1/knob").last().url)
    assertEquals(8, m.state.value.knobs.getValue("refunds-1").shown)
  }

  @Test fun aChangeThatCantBeReadBackKeepsItsVersionUntilTheDialShowsIt() = runTest {
    val m = model()
    transport.answer("GET /v1/tafs/taf_1/knob", 200, """{"version":7,"why":"Refund double charges","rim":{}}""")
    m.loadKnob("refunds-1")
    transport.answer("PUT /v1/tafs/taf_1/knob", 200, """{"version":8,"words":["Weekdays at 12:00."]}""")
    transport.answer("GET /v1/tafs/taf_1/knob", 503, """{"error":"down"}""")
    assertTrue("the change was made", m.changeKnobSize("refunds-1", kotlinx.serialization.json.JsonObject(emptyMap())))
    assertEquals("− and + wait for version 8", 8, m.state.value.knobBehind["refunds-1"])
    assertFalse("a choice from before isn't sent", m.changeKnobSize("refunds-1", kotlinx.serialization.json.JsonObject(emptyMap())))
    assertEquals("one PUT only", 1, transport.requestsTo("PUT /v1/tafs/taf_1/knob").size)
    // Read again: the live dial says 8 waits, and that one can't be read either.
    transport.answer("GET /v1/tafs/taf_1/knob", 200, """{"version":7,"why":"Refund double charges","pending":{"version":8,"changes":1},"rim":{}}""")
    transport.answer("GET /v1/tafs/taf_1/knob", 503, """{"error":"down"}""")
    m.loadKnob("refunds-1")
    assertEquals("still behind the waiting change", 8, m.state.value.knobBehind["refunds-1"])
    // Then it reads.
    transport.answer("GET /v1/tafs/taf_1/knob", 200, """{"version":7,"why":"Refund double charges","pending":{"version":8,"changes":1},"rim":{}}""")
    transport.answer("GET /v1/tafs/taf_1/knob", 200, """{"version":7,"shown":8,"why":"Refund double charges","pending":{"version":8,"changes":1},"rim":{}}""")
    m.loadKnob("refunds-1")
    assertNull("the dial shows 8: − and + build on it", m.state.value.knobBehind["refunds-1"])
  }

  @Test fun aReloadWhileAChangeWaitsReadsThatVersionNotTheLiveOne() = runTest {
    val m = model()
    // A door opened or the taf paused: the dial is read again, and tafs cloud says a change waits.
    transport.answer("GET /v1/tafs/taf_1/knob", 200, """{"version":7,"why":"Refund double charges","pending":{"version":8,"changes":2},"rim":{}}""")
    transport.answer("GET /v1/tafs/taf_1/knob", 200, """{"version":7,"shown":8,"why":"Refund double charges","pending":{"version":8,"changes":2},"rim":{}}""")
    m.loadKnob("refunds-1")
    assertEquals("the waiting change stays in view", "https://cloud.tafs.kiff.dev/v1/tafs/taf_1/knob?version=8", transport.requestsTo("GET /v1/tafs/taf_1/knob").last().url)
    val knob = m.state.value.knobs.getValue("refunds-1")
    assertEquals(8, knob.shown)
    assertEquals("as tafs cloud counts it", bot.tafs.app.kiff.KnobWire.Pending(8, 2), knob.pending)
  }

  @Test fun nothingWaitingMeansNothingToMakeLive() = runTest {
    val m = model()
    transport.answer("GET /v1/tafs/taf_1/knob", 200, """{"version":7,"why":"Refund double charges","pending":null,"rim":{}}""")
    m.loadKnob("refunds-1")
    assertEquals("the live dial, read once", 1, transport.requestsTo("GET /v1/tafs/taf_1/knob").size)
    assertFalse(m.confirmKnobChange("refunds-1"))
    assertTrue(transport.requestsTo("GET /v1/tafs/taf_1/versions").isEmpty())
  }

  @Test fun aFormTheSchedulerCantKeepIsSaidInTafsCloudsWords() = runTest {
    val m = model()
    transport.answer("PUT /v1/tafs/taf_1/knob", 400, """{"error":"bad","words":"Every 25 minutes can't be kept exactly: the nearest is every 20 minutes."}""")
    assertFalse(m.changeKnobSize("refunds-1", kotlinx.serialization.json.JsonObject(emptyMap())))
    assertTrue(m.state.value.knobErrors.getValue("refunds-1").contains("the nearest is every 20 minutes"))
    assertTrue("nothing read: no version was made", transport.requestsTo("GET /v1/tafs/taf_1/knob").isEmpty())
  }

  @Test fun aLateAnswerToAnEarlierSearchNeverReplacesTheNewestOne() = runTest {
    val m = model()
    // The sheet's first read, unfiltered, is slow; the owner has already typed "gmail".
    val slow = transport.holdNext(apps)
    // Answers go out in the order requests are answered: the search's first, then the slow first read's.
    transport.answer(apps, 200, """{"apps":[{"entry":"connector:composio:gmail","title":"Gmail"}]}""")
    transport.answer(apps, 200, """{"apps":[{"entry":"0codekit","title":"0CodeKit"}]}""")
    val first = launch { m.loadConnectApps() }
    kotlinx.coroutines.yield()
    m.loadConnectApps("gmail")
    // The search's answer is shown; then the first read comes back.
    slow.complete(Unit)
    first.join()
    assertEquals("the newest search stays", listOf("Gmail"), m.state.value.connectApps!!.apps.map { it.title })
  }

  @Test fun showMoreAddsTheNextPageForTheSameSearch() = runTest {
    val m = model()
    transport.answer("GET /v1/connect/apps", 200, """{"apps":[{"entry":"notion@1","title":"Notion"},{"entry":"connector:composio:gmail","title":"Gmail"}],"by_key":true,"provider":"composio","next_cursor":"p2+x"}""")
    m.loadConnectApps("mail")
    transport.answer("GET /v1/connect/apps", 200, """{"apps":[{"entry":"connector:composio:gmail","title":"Gmail"},{"entry":"connector:composio:outlook","title":"Outlook"}],"by_key":true,"provider":"composio"}""")
    m.loadMoreConnectApps()
    val asked = transport.requestsTo("GET /v1/connect/apps").last().url
    assertEquals("the same search, its provider, and the cursor with its + kept", "https://cloud.tafs.kiff.dev/v1/connect/apps?q=mail&provider=composio&cursor=p2%2Bx", asked)
    assertEquals("an app already shown isn't added twice", listOf("Notion", "Gmail", "Outlook"), m.state.value.connectApps!!.apps.map { it.title })
    assertNull("the last page", m.state.value.connectApps!!.nextCursor)
  }

  /** A further page only adds apps: the first page's line for an unread list of removed tafs stays, as on iPhone and iPad. */
  @Test fun aFurtherPageKeepsTheFirstPagesLineForUnreadRemovedTafs() = runTest {
    val m = model()
    val note = "Removed tafs couldn't be read just now, so none are offered to clear. Try again later."
    transport.answer("GET /v1/connect/apps", 200, """{"apps":[{"entry":"notion@1","title":"Notion"}],"removed_tafs":[],"removed_tafs_unread":true,"removed_tafs_note":"$note","next_cursor":"p2"}""")
    m.loadConnectApps()
    transport.answer("GET /v1/connect/apps", 200, """{"apps":[{"entry":"connector:composio:outlook","title":"Outlook"}]}""")
    m.loadMoreConnectApps()
    assertEquals(listOf("Notion", "Outlook"), m.state.value.connectApps!!.apps.map { it.title })
    assertEquals(note, m.state.value.connectApps!!.removedTafsNote)
  }

  @Test fun aListThatCantBeReadIsSaidInWords() = runTest {
    val m = model()
    transport.answer(apps, 503, """{"error":"down"}""")
    m.loadConnectApps()
    assertTrue(m.state.value.connectAppsError!!.startsWith("The apps couldn't be read."))
  }

  @Test fun anAppNotSetUpKeepsTafsCloudsWords() {
    val apps = bot.tafs.app.kiff.KiffClient.json.decodeFromString<bot.tafs.app.kiff.ConnectApps>(
      """{"apps":[{"entry":"connector:composio:jira","vendor":"jira","title":"Jira","how":"oauth","state":"needs_setup","words":"Needs setting up first. Ask tafs to enable it."}]}""",
    )
    val app = apps.apps.single()
    org.junit.Assert.assertTrue(app.needsSetup)
    org.junit.Assert.assertFalse(app.connected)
    org.junit.Assert.assertEquals("Needs setting up first. Ask tafs to enable it.", app.words)
  }

  @Test fun aConnectionCarriesTafsCloudsCustodyLineOrNone() {
    val json = bot.tafs.app.kiff.KiffClient.json
    val kept = json.decodeFromString<bot.tafs.app.kiff.ConnectedApp>(
      """{"id":"g1","name":"Jira","status":"connected","status_words":"Connected","custody_words":"Your sign-in stays with the connection service; the taf never sees it.","on_demand":true}""",
    )
    org.junit.Assert.assertEquals("Your sign-in stays with the connection service; the taf never sees it.", kept.custodyWords)
    val unsaid = json.decodeFromString<bot.tafs.app.kiff.ConnectedApp>("""{"id":"g2","name":"Notion","status":"connected"}""")
    org.junit.Assert.assertNull("nothing when tafs cloud says nothing", unsaid.custodyWords)
  }

  @Test fun aConnectionCarriesTafsCloudsAccountLineOrNone() {
    val json = bot.tafs.app.kiff.KiffClient.json
    val said = json.decodeFromString<bot.tafs.app.kiff.ConnectedApp>(
      """{"id":"g1","name":"Stripe","status":"connected","account_words":"Demo Shop · Mode not known yet: treated as live"}""",
    )
    org.junit.Assert.assertEquals("Demo Shop · Mode not known yet: treated as live", said.accountWords)
    val unsaid = json.decodeFromString<bot.tafs.app.kiff.ConnectedApp>("""{"id":"g2","name":"Notion","status":"connected"}""")
    org.junit.Assert.assertNull("nothing when tafs cloud says nothing", unsaid.accountWords)
  }

  // An app whose key goes with the owner's login at the vendor (tafs cloud's `login: true`, Zendesk's): the email goes with the start.

  @Test fun theCatalogsLoginMarkIsRead() {
    val read = bot.tafs.app.kiff.KiffClient.json.decodeFromString(bot.tafs.app.kiff.ConnectApps.serializer(),
      """{"apps":[{"entry":"zendesk@1","vendor":"Zendesk","title":"Zendesk","how":"key","login":true},{"entry":"notion@1","vendor":"Notion","title":"Notion"}]}""")
    assertEquals(listOf(true, false), read.apps.map { it.login })
  }

  @Test fun anAppWithALoginStartsWithItAsTypedAndItsKeySheetFollows() = runTest {
    val m = model()
    transport.answer("POST /v1/connect/apps/zendesk@1", 200, """{"grant":"g9","needs_key":true}""")
    val zendesk = bot.tafs.app.kiff.ConnectApps.App("zendesk@1", "Zendesk", "Zendesk", how = "key", login = true)
    m.startConnectApp(zendesk, m.state.value.connectableTafs.single().id, " ana@acme.com ")
    assertEquals("""{"taf":"taf_1","login":"ana@acme.com"}""", String(transport.requestsTo("POST /v1/connect/apps/zendesk@1").single().body!!))
    assertEquals("g9", m.state.value.listApproval)
    assertTrue("the key is typed on the sheet, as for any key app", m.state.value.listApprovalNeedsKey)
  }

  @Test fun anAppWithNoLoginNeverSendsOne() = runTest {
    val m = model()
    transport.answer("POST /v1/connect/apps/notion@1", 200, """{"grant":"g7"}""")
    m.startConnectApp(bot.tafs.app.kiff.ConnectApps.App("notion@1", "Notion", "Notion"), m.state.value.connectableTafs.single().id, "ana@acme.com")
    assertEquals("""{"taf":"taf_1"}""", String(transport.requestsTo("POST /v1/connect/apps/notion@1").single().body!!))
  }

  @Test fun aLoginTafsCloudRefusesIsSaidAndNothingStarts() = runTest {
    val m = model()
    transport.answer("POST /v1/connect/apps/zendesk@1", 400, """{"error":"bad login","code":"login_invalid"}""")
    val zendesk = bot.tafs.app.kiff.ConnectApps.App("zendesk@1", "Zendesk", "Zendesk", how = "key", login = true)
    m.startConnectApp(zendesk, m.state.value.connectableTafs.single().id, "ana at acme")
    assertNull(m.state.value.listApproval)
    assertTrue(m.state.value.connectAppsError!!.contains(bot.tafs.app.model.Words.Connect.loginInvalid))
  }
}
