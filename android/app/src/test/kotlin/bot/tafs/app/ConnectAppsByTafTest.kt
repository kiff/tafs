package bot.tafs.app

import bot.tafs.app.model.Words
import bot.tafs.app.app.AppModel
import bot.tafs.app.app.AppState
import bot.tafs.app.kiff.ConnectApps
import bot.tafs.app.kiff.Grant
import bot.tafs.app.kiff.InMemorySecretStore
import bot.tafs.app.kiff.KiffClient
import bot.tafs.app.model.ConnectionWords
import bot.tafs.app.model.Taf
import bot.tafs.app.views.ConnectAppsWords
import bot.tafs.app.views.byTaf
import bot.tafs.app.views.connectionsOf
import java.time.Instant
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Connect apps by taf (the owner's ask, the same on iPhone): an app's connections in one section per taf, those needing the person
 * first, then by name; then the connections of tafs tafs cloud names as removed (`removed_tafs`), cleared at once with one
 * fingerprint; then the rest, which the app claims nothing about. A fake KIFF and planque stand in.
 */
class ConnectAppsByTafTest {
  private val stripeEntry = "connector:composio:stripe"
  private val stripe = ConnectApps.App(entry = stripeEntry, vendor = "Stripe", title = "Stripe")

  private fun g(id: String, agent: String, status: String = "connected", account: String? = null, signedIn: Boolean? = null, agentName: String? = null) =
    KiffClient.json.decodeFromString<Grant>(
      """{"id":"$id","status":"$status","entry":"$stripeEntry"${account?.let { ",\"account\":\"$it\"" } ?: ""}${signedIn?.let { ",\"signed_in\":$it" } ?: ""}${agentName?.let { ",\"agent_name\":\"$it\"" } ?: ""},
         "request":{"server":"https://mcp.stripe.com","agent":"$agent","tools":[]}}""",
    )

  /** tafs cloud's Connect apps page, naming [removed] as removed tafs' agents. */
  private fun page(vararg removed: String) =
    KiffClient.json.decodeFromString<ConnectApps>("""{"apps":[],"removed_tafs":[${removed.joinToString(",") { "{\"agent\":\"$it\",\"removed_at\":\"2026-11-08T08:00:00Z\"}" }}]}""")

  private fun taf(id: String, name: String) =
    Taf(id = id, name = name, job = "custom", tools = emptyList(), colorIndex = 0, card = bot.tafs.app.model.Card(rules = emptyList(), issuedBy = "you"))

  private val tafs = listOf(
    taf("refunds-1", "Refunds"),
    taf("chargebacks-1", "Chargebacks"),
    taf("save-1", "Save Cancels"),
  )

  @Test fun eachTafIsASectionTheOnesNeedingThePersonFirstThenByNameThenRemovedThenOthers() {
    val state = AppState(
      tafs = tafs,
      // tafs cloud names gone-1 and gone-2 as removed; setup-1 it doesn't, though no taf here is it.
      connectApps = page("gone-1", "gone-2"),
      grants = listOf(
        g("g1", "save-1"),
        g("g2", "gone-1"),
        g("g3", "refunds-1", account = "acct_1Rk…"),
        g("g4", "chargebacks-1"),
        // Approved, and its sign-in never came back: it needs the person.
        g("g5", "save-1", status = "approved"),
        g("g6", "gone-2", status = "approved"),
        g("g7", "refunds-1"),
        g("g8", "setup-1"),
      ),
    )
    val (sections, removed, others) = byTaf(state, connectionsOf(state, stripe))
    assertEquals(listOf("Save Cancels", "Chargebacks", "Refunds"), sections.map { it.taf })
    assertEquals("a taf's connections stay together, in planque's order", listOf("g3", "g7"), sections.last().grants.map { it.id })
    assertEquals("only what tafs cloud names as removed", listOf("g2", "g6"), removed.map { it.id })
    assertEquals("a taf missing from the list isn't proof it was removed", listOf("g8"), others.map { it.id })
  }

  /** tafs cloud's `connections` for [stripe]: each `grant to taf id to taf name`, with a holder's words on the first. */
  private fun placedBy(vararg placed: Triple<String, String, String>) = KiffClient.json.decodeFromString<ConnectApps.App>(
    """{"entry":"$stripeEntry","vendor":"Stripe","title":"Stripe","connections":[""" + placed.mapIndexed { i, (grant, id, name) ->
      """{"grant":"$grant","taf":{"id":"$id","name":"$name"},"route":{"entry":"$stripeEntry","how":"oauth"${if (i == 0) ",\"holder\":\"Composio\",\"holder_words\":\"Composio holds it\"" else ""}},"health":{"status":"connected"},"since":"2026-12-03"}"""
    }.joinToString(",") + "]}",
  )

  /**
   * With the signed read, tafs cloud places the connections (tafs#2843's `connections`): its tafs in its order, named as it names
   * them. It sends only live connections, so one it leaves out that the phone can place (a sign-in still waiting, under a taf this
   * person sees) stays under that taf, and a taf only the phone places gets its own section after tafs cloud's. The tafs with one
   * that needs the person come first. Only what neither can place is under Other connections. Removed tafs' stay as
   * `removed_tafs` says. Each row is still the phone's own read of that connection, so its actions are on what the phone read.
   */
  @Test fun withTafsCloudsConnectionsItsTafsAreTheSectionsInItsOrder() {
    val state = AppState(
      tafs = tafs,
      connectApps = page("gone-1"),
      grants = listOf(g("g1", "save-1"), g("g2", "gone-1"), g("g3", "refunds-1"), g("g4", "chargebacks-1"),
        // Approved, its sign-in never came back, and it needs the person. tafs cloud didn't place it here, as for a pending,
        // listed or ending one, which it never sends: the phone places it under its taf.
        g("g5", "save-1", status = "approved"), g("g7", "refunds-1"), g("g8", "setup-1")),
    )
    // tafs cloud sorts by name, and its order is kept, not the phone's own. Its taf ids are its own (taf_…), never the agent ids
    // the phone's grants carry, so a taf is matched through the agents of the grants it placed.
    val app = placedBy(Triple("g3", "taf_refunds", "Refunds"), Triple("g7", "taf_refunds", "Refunds"), Triple("g1", "taf_save", "Save Cancels"),
      Triple("g9", "taf_other", "Payouts"))
    val (sections, removed, others) = bot.tafs.app.views.byTafFromCloud(state, app, connectionsOf(state, app))!!
    assertEquals("needs you first, then tafs cloud's order, then a taf only the phone places",
      listOf("Save Cancels", "Refunds", "Chargebacks"), sections.map { it.taf })
    assertEquals("a waiting sign-in stays under its taf", listOf("g1", "g5"), sections.first().grants.map { it.id })
    assertEquals(listOf("g3", "g7"), sections[1].grants.map { it.id })
    assertEquals(listOf("g4"), sections[2].grants.map { it.id })
    assertFalse("a connection the phone didn't read is never drawn on tafs cloud's word alone", sections.any { it.taf == "Payouts" })
    assertEquals(listOf("g2"), removed.map { it.id })
    assertEquals("only what neither can place", listOf("g8"), others.map { it.id })
    assertEquals("Composio holds it", bot.tafs.app.views.holderLine(app, "g3"))
    assertNull("no holder words sent: no line", bot.tafs.app.views.holderLine(app, "g7"))

    // None sent (no proof, or its tafs unread): the phone's own list decides, as before.
    assertNull(bot.tafs.app.views.byTafFromCloud(state, stripe, connectionsOf(state, stripe)))
    assertNull(bot.tafs.app.views.holderLine(stripe, "g3"))
  }

  /**
   * A connection tafs cloud didn't send joins the taf it placed the same agent's other connections under, named as tafs cloud
   * names it: even for an agent this phone can't name (its list of tafs doesn't have it), and even when the phone knows the taf
   * by an older name. So a taf is never split, and the two apps place them alike.
   */
  @Test fun anUnplacedConnectionJoinsTheTafTafsCloudPlacedItsAgentUnder() {
    val state = AppState(
      tafs = tafs,
      connectApps = page(),
      // hidden-1 isn't in this phone's list; refunds-1 is, as "Refunds".
      grants = listOf(g("g1", "hidden-1"), g("g2", "hidden-1", status = "pending"), g("g3", "refunds-1", status = "pending"), g("g4", "refunds-1")),
    )
    val app = placedBy(Triple("g1", "taf_payouts", "Payouts"), Triple("g4", "taf_refunds", "Refunds and returns"))
    val (sections, _, others) = bot.tafs.app.views.byTafFromCloud(state, app, connectionsOf(state, app))!!
    assertEquals(listOf("Payouts", "Refunds and returns"), sections.map { it.taf })
    assertEquals("the agent the phone can't name still keeps its taf", listOf("g1", "g2"), sections[0].grants.map { it.id })
    assertEquals("tafs cloud's name heads the taf, not the phone's older one", listOf("g4", "g3"), sections[1].grants.map { it.id })
    assertTrue(others.isEmpty())
  }

  /** One connection tafs cloud sends that can't be read is left out, never the app nor the others; an empty list stays empty. */
  @Test fun anUnreadableConnectionIsLeftOutNotTheApp() {
    val app = KiffClient.json.decodeFromString<ConnectApps.App>(
      """{"entry":"$stripeEntry","vendor":"Stripe","title":"Stripe","connections":[{"grant":"g1"},
         {"grant":"g3","taf":{"id":"refunds-1","name":"Refunds"},"route":{"entry":"$stripeEntry"},"health":{"status":"connected"},"account":"Acme"}]}""",
    )
    assertEquals(listOf("g3"), app.connections?.map { it.grant })
    assertEquals("Acme", app.connections?.single()?.account)
    assertEquals(emptyList<ConnectApps.Connection>(),
      KiffClient.json.decodeFromString<ConnectApps.App>("""{"entry":"$stripeEntry","vendor":"Stripe","title":"Stripe","connections":[]}""").connections)
  }

  @Test fun fromATafsCloudThatNamesNoneNothingIsCalledRemoved() {
    // A tafs cloud from before `removed_tafs`, or someone who doesn't manage Cards: the field is empty or absent.
    val state = AppState(tafs = tafs, connectApps = KiffClient.json.decodeFromString<ConnectApps>("""{"apps":[]}"""), grants = listOf(g("g1", "gone-1"), g("g2", "refunds-1")))
    val (sections, removed, others) = byTaf(state, connectionsOf(state, stripe))
    assertEquals(listOf("Refunds"), sections.map { it.taf })
    assertTrue(removed.isEmpty())
    assertEquals(listOf("g1"), others.map { it.id })
  }

  /**
   * tafs cloud couldn't read the removed tafs (`removed_tafs_unread`): it names none, and says why in `removed_tafs_note`, in the
   * person's language. The sheet draws that line as sent where From removed tafs would be (as iPhone and iPad, tafs#2440).
   */
  @Test fun anUnreadListOfRemovedTafsIsSaidInTafsCloudsWordsWhereTheRemovedWouldBe() {
    val note = "Removed tafs couldn't be read just now, so none are offered to clear. Try again later."
    val unread = KiffClient.json.decodeFromString<ConnectApps>("""{"apps":[],"removed_tafs":[],"removed_tafs_unread":true,"removed_tafs_note":"$note"}""")
    assertEquals(note, unread.removedTafsNote)
    val state = AppState(tafs = tafs, connectApps = unread, grants = listOf(g("g1", "gone-1"), g("g2", "refunds-1")))
    val (_, removed, others) = byTaf(state, connectionsOf(state, stripe))
    assertTrue("nothing is called removed on a guess", removed.isEmpty())
    assertEquals(listOf("g1"), others.map { it.id })
    assertEquals(note, bot.tafs.app.views.removedUnreadNote(state, removed))
    // A blank note is none, and one that isn't text is none too, never the page. A read that worked carries no note, and a
    // tafs cloud from before it neither.
    assertNull(KiffClient.json.decodeFromString<ConnectApps>("""{"apps":[],"removed_tafs_note":"  "}""").removedTafsNote)
    assertNull(KiffClient.json.decodeFromString<ConnectApps>("""{"apps":[],"removed_tafs_note":7}""").removedTafsNote)
    assertNull(KiffClient.json.decodeFromString<ConnectApps>("""{"apps":[],"removed_tafs_note":{"en":"x"}}""").removedTafsNote)
    assertNull(KiffClient.json.decodeFromString<ConnectApps>("""{"apps":[],"removed_tafs":[]}""").removedTafsNote)
    assertNull(bot.tafs.app.views.removedUnreadNote(state.copy(connectApps = page()), removed))
  }

  @Test fun aRemovedTafsConnectionIsNamedByThePlanqueKeeps() {
    assertEquals("Old refunds", g("g1", "gone-1", agentName = "Old refunds").agentName)
    assertNull(g("g1", "gone-1").agentName)
  }

  @Test fun aRowIsTheVendorsAccountElseTheAppsName() {
    assertEquals("acct_1Rk…", ConnectAppsWords.rowTitle("Stripe", g("g1", "refunds-1", account = "acct_1Rk…")))
    assertEquals("Stripe", ConnectAppsWords.rowTitle("Stripe", g("g1", "refunds-1")))
    assertEquals("Stripe", ConnectAppsWords.rowTitle("Stripe", g("g1", "refunds-1", account = " ")))
  }

  @Test fun clearingSaysWhatWasClearedKeptAndLeft() {
    assertEquals("Clear 3 connections from removed tafs?", ConnectionWords.clearTitle(3))
    assertEquals("Clear 1 connection from removed tafs?", ConnectionWords.clearTitle(1))
    assertEquals("Cleared 2.", ConnectionWords.cleared(2, 0, emptyList(), 0))
    assertEquals("Cleared 2. Kept 1 for Chargebacks, whose Card uses it.", ConnectionWords.cleared(2, 1, listOf("Chargebacks"), 0))
    assertEquals("Cleared 1. 1 couldn't be cleared. Try again.", ConnectionWords.cleared(1, 0, emptyList(), 1))
    assertEquals("Kept 2 for Chargebacks and Refunds, whose Cards use them.", ConnectionWords.cleared(0, 2, listOf("Chargebacks", "Refunds"), 0))
    assertEquals("Kept: Chargebacks' Card uses it", ConnectionWords.usedBy(listOf("Chargebacks")))
    assertNull(ConnectionWords.usedBy(emptyList()))
  }

  // MARK: Clearing, against a fake planque

  private val transport = FakeTransport()
  private val secrets = InMemorySecretStore()
  private val auth = FakeAuthenticator()
  private val signer = softwareSigner(auth)
  private val grants = "GET /v1/accounts/t_01/grants"

  private fun planqueGrant(id: String, agent: String) =
    """{"id":"$id","status":"connected","entry":"$stripeEntry","request":{"server":"https://mcp.stripe.com","agent":"$agent","tools":[]},"events":[]}"""

  private suspend fun model(
    removed: String = """[{"agent":"gone-1","grants":[{"grant":"g1","used_by":[]}]},{"agent":"gone-2","grants":[{"grant":"g2","used_by":[]}]}]""",
  ): AppModel {
    transport.answer("GET /v1/connect/apps", 200, """{"apps":[],"removed_tafs":$removed}""")
    transport.answer("GET /v1/me", 200, """{"tenant_id":"t_01","tenant_slug":"acme"}""")
    transport.answer("GET /v1/home", 200, """{"tafs":[],"others":[],"removing":[]}""")
    transport.answer("GET /v1/me/card-exceptions", 200, """{"exceptions":[]}""")
    transport.answer("GET /v1/me/activity", 200, """{"calls":[]}""")
    transport.answer("GET /v1/me/access", 200, """{"agents":{}}""")
    transport.answer("GET /v1/me/devices", 200, """{"devices":[{"id":"dev_1","name":"tafs on Android phone","this_device":true}]}""")
    transport.answer(grants, 200, """{"grants":[${planqueGrant("g1", "gone-1")},${planqueGrant("g2", "gone-2")}]}""")
    secrets.save("at_1", AppModel.TOKEN)
    secrets.save("t_01", AppModel.TENANT)
    secrets.save("1", AppModel.KEYED)
    secrets.save(KiffClient.fingerprint(signer.approvalPublicKeyDER), AppModel.APPROVAL_KEYED)
    return testModel(auth = auth, transport = transport, secrets = secrets, signer = signer, clock = { Instant.parse("2026-11-07T09:00:00Z") }, start = false)
      .also { it.restore(); it.refreshConnections(); it.loadConnectApps() }
  }

  // Android 85: a connected row opened nothing once the read of planque's connections had failed, silently.
  @Test fun aFailedConnectionsReadIsSaidAndAReadThatWorksClearsIt() = runTest {
    val m = model()
    assertNull(m.state.value.connectionsError)
    transport.answer(grants, 500, """{"error":"down"}""")
    m.refreshConnections()
    assertNotNull("the failure is kept in words, for the sheet to say", m.state.value.connectionsError)
    assertEquals("the connections already read stay", 2, m.state.value.grants.size)
    transport.answer(grants, 200, """{"grants":[${planqueGrant("g1", "gone-1")}]}""")
    m.refreshConnections()
    assertNull(m.state.value.connectionsError)
    assertEquals(1, m.state.value.grants.size)
  }

  @Test fun clearingAsksOneFingerprintThenDisconnectsEachSigned() = runTest {
    val m = model()
    assertTrue(m.state.value.planqueReady)
    transport.answer("DELETE /v1/accounts/t_01/grants/g1", 200, planqueGrant("g1", "gone-1").replace("connected", "disconnected"))
    transport.answer("DELETE /v1/accounts/t_01/grants/g2", 200, planqueGrant("g2", "gone-2").replace("connected", "disconnected"))
    assertTrue(m.clearRemovedConnections(listOf("g1", "g2")))
    assertEquals("one fingerprint for all of them", listOf("Clear 2 connections from removed tafs?"), auth.asked)
    for (id in listOf("g1", "g2")) {
      val sent = transport.requestsTo("DELETE /v1/accounts/t_01/grants/$id").single()
      assertTrue("signed by this phone, as planque takes it", sent.headers.containsKey("Planque-Device-Signature"))
    }
    assertEquals("Cleared 2.", m.state.value.clearNote)
    assertFalse(m.state.value.clearingRemoved)
  }

  @Test fun removingAccessReadsConnectAppsAgainSoItNoLongerSaysConnected() = runTest {
    val m = model()
    val before = transport.requestsTo("GET /v1/connect/apps").size
    transport.answer("DELETE /v1/accounts/t_01/grants/g1", 200, planqueGrant("g1", "gone-1").replace("connected", "disconnected"))
    assertTrue(m.disconnect("g1"))
    assertEquals("Connect apps is read again at once, not when it's next opened", before + 1, transport.requestsTo("GET /v1/connect/apps").size)
  }

  @Test fun oneThatFailsIsSaidAndTheRestAreCleared() = runTest {
    val m = model()
    transport.answer("DELETE /v1/accounts/t_01/grants/g1", 200, planqueGrant("g1", "gone-1").replace("connected", "disconnected"))
    transport.answer("DELETE /v1/accounts/t_01/grants/g2", 502, """{"error":"the vendor didn't answer"}""")
    assertFalse(m.clearRemovedConnections(listOf("g1", "g2")))
    assertEquals("Cleared 1. 1 couldn't be cleared. Try again.", m.state.value.clearNote)
  }

  @Test fun clearingNobodyConfirmedSendsNothing() = runTest {
    val m = model()
    auth.confirms = false
    assertFalse(m.clearRemovedConnections(listOf("g1", "g2")))
    assertTrue(transport.requestsTo("DELETE /v1/accounts/t_01/grants/g1").isEmpty())
    assertEquals("Not done: it wasn't confirmed.", m.state.value.clearNote)
  }

  @Test fun aConnectionTafsCloudDoesntListIsNeverCleared() = runTest {
    // Only gone-1's connection is listed: g2's taf may be one this person doesn't see, so Clear leaves it, whatever the screen sent.
    val m = model(removed = """[{"agent":"gone-1","grants":[{"grant":"g1","used_by":[]}]}]""")
    transport.answer("DELETE /v1/accounts/t_01/grants/g1", 200, planqueGrant("g1", "gone-1").replace("connected", "disconnected"))
    assertTrue(m.clearRemovedConnections(listOf("g1", "g2")))
    assertTrue(transport.requestsTo("DELETE /v1/accounts/t_01/grants/g2").isEmpty())
    assertEquals(listOf("Clear 1 connection from removed tafs?"), auth.asked)
  }

  @Test fun aConnectionALiveTafsCardUsesIsKeptAndTheLineNamesIt() = runTest {
    // tafs cloud says Chargebacks' Card in force still uses g2: it's kept, by tafs cloud's word, not the phone's.
    val m = model(removed = """[{"agent":"gone-1","grants":[{"grant":"g1","used_by":[]}]},{"agent":"gone-2","grants":[{"grant":"g2","used_by":[{"taf":"taf-c","name":"Chargebacks"}]}]}]""")
    transport.answer("DELETE /v1/accounts/t_01/grants/g1", 200, planqueGrant("g1", "gone-1").replace("connected", "disconnected"))
    assertTrue(m.clearRemovedConnections(listOf("g1", "g2")))
    assertTrue(transport.requestsTo("DELETE /v1/accounts/t_01/grants/g2").isEmpty())
    assertEquals(listOf("Clear 1 connection from removed tafs?"), auth.asked)
    assertEquals("Cleared 1. Kept 1 for Chargebacks, whose Card uses it.", m.state.value.clearNote)
  }

  @Test fun withoutTafsCloudsListNothingIsCleared() = runTest {
    // No signed read, or tafs cloud couldn't read planque or KIFF's Cards: no `grants`, so no Clear, and nothing sent.
    val m = model(removed = """[{"agent":"gone-1"},{"agent":"gone-2"}]""")
    assertFalse(m.clearRemovedConnections(listOf("g1", "g2")))
    assertTrue(auth.asked.isEmpty())
    assertTrue(transport.requestsTo("DELETE /v1/accounts/t_01/grants/g1").isEmpty())
  }

  @Test fun theReadCarriesThisPhonesSignedGrantsRead() = runTest {
    model()
    val sent = transport.requestsTo("GET /v1/connect/apps").first()
    assertTrue("the signed grants read tafs cloud forwards to planque", sent.headers.containsKey("Planque-Device-Signature"))
  }

  @Test fun nothingToClearSendsNothing() = runTest {
    val m = model()
    assertFalse(m.clearRemovedConnections(emptyList()))
    assertTrue(auth.asked.isEmpty())
    assertNull(m.state.value.clearNote)
  }
}
